import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { AlignmentType, Document, Packer, PageBreak, Paragraph, TextRun } from 'docx';
import PDFDocument from 'pdfkit';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PROJECT_APPROVED_STATUSES } from '../projects/project-roadmap';
import { AuditService } from '../audit/audit.service';
import { AiService } from '../ai/ai.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import { assertTenantScope, tenantScopeFilter } from '../tenancy/tenant-scope';
import { ContractClauseRetriever } from '../ai/contract-clause-retriever.service';
import { AGREEMENT_TYPES, AgreementPartyActionDto, AgreementReviewDto, AgreementType, AgreementWizardDto, LeaseAgreementDto, SignedCopyDecisionDto } from './agreement.dto';
import { agreementTypeBlocker, availableActions, canSeeAgreement, DRAFTER_ROLES, isAgreementReviewer, partyActions, projectAgreementStep, reviewBlocker, sidesStillToUpload, signedCopyCheckBlocker, signedCopyUploadBlocker } from './agreement-review-rules';
import { NotificationService } from '../notifications/notification.service';
import { UserRole as PrismaUserRole } from '@prisma/client';
import { D8_JURISDICTIONS, getJurisdictionProfile } from './jurisdiction-profiles';
import { agreementTextChecks } from './agreement-text-checks';
import { AgreementFront, AgreementParty, buildAgreement, definedNames, PartnershipDeal, partiesFromWizard } from './agreement-document';
import { datedLine, drawAgreement, drawFooters, ExecutionBlock } from './agreement-pdf-layout';
import { formatLocalDateTime } from '../tenancy/country-time';
import { renderAgreementHistoryPdf } from './agreement-history-pdf';
import { entryHash } from '../asset-partnerships/engagement-record';
import { NOTE_READS_AS_REFUSAL } from '../asset-partnerships/partnership-review-checks';
import { AgreementSigningService } from './signing/agreement-signing.service';
import { detectDocumentType } from '../kyc/kyc.service';

/** A scanned agreement of many pages stays well under this. */
const SIGNED_COPY_MAX_BYTES = 20 * 1024 * 1024;

type Section = { number: string; title: string; paragraphs: string[] };

/** The name of each side of an agreement with party roles, in notices and the signature lines. */
const SIDE_NAMES: Record<string, string> = { OWNER: 'asset owner', PDP: 'delivery partner', TENANT: 'tenant' };
const sideName = (role: string | null | undefined) => SIDE_NAMES[role ?? ''] ?? 'other party';

const labels: Record<AgreementType, string> = { IJARAH: 'Ijarah Agreement', MUSHARAKAH: 'Musharakah Joint Venture Agreement', MUDARABAH: 'Mudarabah Agreement', WAKALAH: 'Wakalah Agreement', SUKUK: 'Sukuk Structure Document' };


@Injectable()
export class AgreementGenerationService {
  private readonly logger = new Logger(AgreementGenerationService.name);
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly retriever: ContractClauseRetriever, private readonly ai: AiService, @Optional() private readonly notifications?: NotificationService, @Optional() private readonly signing?: AgreementSigningService) {}

  async createDraft(actor: AuthenticatedUser, input: AgreementWizardDto) {
    if (!(DRAFTER_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('Only project sponsors, project managers, asset owners and administrators can draft agreements.');
    const typeBlocked = agreementTypeBlocker(actor.role, input.contractType);
    if (typeBlocked) throw new ForbiddenException(typeBlocked);
    if (input.engagementId) return this.draftForPartnership(actor, input, input.engagementId);
    if (input.leaseId) return this.draftForLease(actor, { leaseId: input.leaseId });
    if (input.projectId) return this.draftForProject(actor, input, input.projectId);
    const { content, compliance, sections, clauses, rules, aiSkippedReason } = await this.compose(actor, input);
    const contract = await this.prisma.contract.create({ data: { ...this.scope(actor), contractNumber: this.newContractNumber(), contractType: input.contractType, title: labels[input.contractType], templateId: input.templateId, status: 'DRAFT', wizardData: input.wizardData as object, complianceReport: compliance as object, createdBy: actor.userId, versions: { create: { version: 1, content, status: 'DRAFT', createdBy: actor.userId } }, events: { create: { eventType: 'DRAFT_CREATED', toStatus: 'DRAFT', actorId: actor.userId, metadata: { contractType: input.contractType } } } }, include: { versions: true } });
    await this.auditRecord(actor, 'agreement.draft_created', contract.id, { contractType: input.contractType, complianceStatus: compliance.status, approvedClauseCount: clauses.length, aiSkippedReason });
    return { contract, compliance, sections, variables: this.variables(input.wizardData), approvedClauses: clauses, shariahRules: rules };
  }

  /**
   * A project's agreement of one type is one record. Drafting it again while it is a draft (or sent back for
   * changes) adds a version; while it is in review it waits for the decision; once approved or signed it is
   * changed only by an amendment, a new agreement that points to it.
   */
  private async draftForProject(actor: AuthenticatedUser, input: AgreementWizardDto, projectId: string) {
    const project = await this.prisma.project.findUnique({ where: { projectId }, select: { organisationId: true, countryNodeId: true, projectName: true } });
    if (!project) throw new NotFoundException('Project not found.');
    assertTenantScope(actor, project, 'Project');
    const existing = await this.prisma.contract.findFirst({ where: { projectId, contractType: input.contractType, engagementId: null, leaseId: null }, orderBy: { createdAt: 'desc' }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
    const step = projectAgreementStep(existing?.status);
    if (step === 'WAIT') throw new ConflictException(`The ${labels[input.contractType]} for ${project.projectName} (${existing!.contractNumber}) is in review. Wait for the reviewer's decision before drafting again.`);
    const { content, compliance, sections, clauses, rules, aiSkippedReason } = await this.compose(actor, input);
    let contractId: string;
    let version = 1;
    if (step === 'REVISE') {
      version = (existing!.versions[0]?.version ?? 0) + 1;
      contractId = existing!.id;
      await this.prisma.$transaction(async (tx) => {
        await tx.contractVersion.create({ data: { contractId, version, content, status: 'DRAFT', createdBy: actor.userId } });
        await tx.contractEvent.create({ data: { contractId, eventType: 'REVISED', fromStatus: existing!.status, toStatus: existing!.status, actorId: actor.userId, metadata: { version, role: actor.role, byName: actor.name, note: `Version ${version}` } } });
        await tx.contract.update({ where: { id: contractId }, data: { wizardData: input.wizardData as object, complianceReport: compliance as object, lastGeneratedAt: new Date() } });
      });
    } else {
      const amends = step === 'AMEND' ? existing! : null;
      const created = await this.prisma.contract.create({ data: {
        ...this.scope(actor), projectId, amendsContractId: amends?.id ?? null, contractNumber: this.newContractNumber(), contractType: input.contractType,
        title: amends ? `Amendment to ${labels[input.contractType]} ${amends.contractNumber}` : labels[input.contractType], templateId: input.templateId, status: 'DRAFT',
        wizardData: input.wizardData as object, complianceReport: compliance as object, createdBy: actor.userId,
        versions: { create: { version: 1, content, status: 'DRAFT', createdBy: actor.userId } },
        events: { create: { eventType: 'DRAFT_CREATED', toStatus: 'DRAFT', actorId: actor.userId, metadata: { contractType: input.contractType, projectId, ...(amends ? { amends: amends.contractNumber, note: `Amendment to ${amends.contractNumber}` } : {}) } } },
      } });
      contractId = created.id;
    }
    await this.auditRecord(actor, step === 'REVISE' ? 'agreement.revised' : step === 'AMEND' ? 'agreement.amendment_drafted' : 'agreement.draft_created', contractId, { contractType: input.contractType, projectId, version, amends: step === 'AMEND' ? existing!.contractNumber : undefined, complianceStatus: compliance.status, approvedClauseCount: clauses.length, aiSkippedReason });
    const contract = await this.prisma.contract.findUniqueOrThrow({ where: { id: contractId }, include: { versions: { orderBy: { version: 'desc' } } } });
    return { contract, compliance, sections, variables: this.variables(input.wizardData), approvedClauses: clauses, shariahRules: rules };
  }

  /**
   * An approved asset partnership has one agreement. Either side drafts it; a later draft from either
   * side becomes a new version of the same agreement while it is a draft or sent back for changes.
   * The side that writes a version agrees to it; the other side must agree too before legal review.
   */
  private async draftForPartnership(actor: AuthenticatedUser, input: AgreementWizardDto, engagementId: string) {
    const engagement = await this.prisma.assetEngagement.findUnique({ where: { id: engagementId }, select: { id: true, status: true, akad: true, countryNodeId: true, ownerOrganisationId: true, pdpOrganisationId: true, asset: { select: { name: true } }, project: { select: { projectName: true } } } });
    if (!engagement) throw new NotFoundException('Asset partnership not found.');
    const side = actor.organisationId === engagement.ownerOrganisationId ? 'OWNER' : actor.organisationId === engagement.pdpOrganisationId ? 'PDP' : null;
    if (!side || actor.countryNodeId !== engagement.countryNodeId) throw new ForbiddenException('Only the asset owner or the delivery partner of this partnership can draft its agreement.');
    if (engagement.status !== 'APPROVED') throw new BadRequestException('The partnership must be approved by Legal and Shariah before its agreement is drafted.');
    if (input.contractType !== engagement.akad) throw new BadRequestException(`This partnership was agreed as ${labels[engagement.akad as AgreementType] ?? engagement.akad}; draft that agreement.`);
    const existing = await this.prisma.contract.findUnique({ where: { engagementId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
    if (existing && !['DRAFT', 'CHANGES_REQUESTED'].includes(existing.status)) throw new ConflictException(`The agreement for this partnership (${existing.contractNumber}) is already past drafting and can no longer be revised.`);
    const { content, compliance, sections, clauses, rules, aiSkippedReason } = await this.compose(actor, input);
    const now = new Date();
    const consent = (version: number) => ({ consentedVersion: version, consentedAt: now, consentedBy: actor.userId });
    let contract: { id: string; contractNumber: string };
    let version = 1;
    if (!existing) {
      const organisations = await this.prisma.organisation.findMany({ where: { id: { in: [engagement.ownerOrganisationId, engagement.pdpOrganisationId] } }, select: { id: true, name: true } });
      const nameOf = (id: string) => organisations.find((organisation) => organisation.id === id)?.name ?? id;
      const ijarah = engagement.akad === 'IJARAH';
      contract = await this.prisma.contract.create({ data: {
        organisationId: actor.organisationId, countryNodeId: engagement.countryNodeId, engagementId, contractNumber: this.newContractNumber(), contractType: input.contractType, title: labels[input.contractType], templateId: input.templateId, status: 'DRAFT', wizardData: input.wizardData as object, complianceReport: compliance as object, createdBy: actor.userId,
        versions: { create: { version: 1, content, status: 'DRAFT', createdBy: actor.userId } },
        parties: { create: [
          { partyType: ijarah ? 'LESSOR' : 'PARTNER', role: 'OWNER', displayName: nameOf(engagement.ownerOrganisationId), organisationId: engagement.ownerOrganisationId, ...(side === 'OWNER' ? consent(1) : {}) },
          { partyType: ijarah ? 'LESSEE' : 'PARTNER', role: 'PDP', displayName: nameOf(engagement.pdpOrganisationId), organisationId: engagement.pdpOrganisationId, ...(side === 'PDP' ? consent(1) : {}) },
        ] },
        events: { create: { eventType: 'DRAFT_CREATED', toStatus: 'DRAFT', actorId: actor.userId, metadata: { contractType: input.contractType, engagementId, role: actor.role, byName: actor.name, version: 1, note: `Drafted by the ${side === 'OWNER' ? 'asset owner' : 'delivery partner'}` } } },
      } });
    } else {
      version = (existing.versions[0]?.version ?? 0) + 1;
      contract = await this.prisma.$transaction(async (tx) => {
        await tx.contractVersion.create({ data: { contractId: existing.id, version, content, status: 'DRAFT', createdBy: actor.userId } });
        await tx.contractParty.updateMany({ where: { contractId: existing.id, role: side }, data: consent(version) });
        await tx.contractEvent.create({ data: { contractId: existing.id, eventType: 'REVISED', fromStatus: existing.status, toStatus: existing.status, actorId: actor.userId, metadata: { version, role: actor.role, byName: actor.name, note: `Version ${version} by the ${side === 'OWNER' ? 'asset owner' : 'delivery partner'}` } } });
        return tx.contract.update({ where: { id: existing.id }, data: { wizardData: input.wizardData as object, complianceReport: compliance as object, lastGeneratedAt: now } });
      });
    }
    await this.auditRecord(actor, existing ? 'agreement.revised' : 'agreement.draft_created', contract.id, { contractType: input.contractType, engagementId, version, complianceStatus: compliance.status, approvedClauseCount: clauses.length, aiSkippedReason });
    const otherOrganisation = side === 'OWNER' ? engagement.pdpOrganisationId : engagement.ownerOrganisationId;
    await this.notifyOrganisation(otherOrganisation, engagement.countryNodeId, contract.id, `agreement-v${version}`, `Agreement for ${engagement.asset.name}: please review`, `The ${side === 'OWNER' ? 'asset owner' : 'delivery partner'} ${existing ? `revised the agreement to version ${version}` : 'drafted the agreement'} for ${engagement.asset.name} in ${engagement.project.projectName} (${contract.contractNumber}). Read it and agree, or draft a revision.`);
    const full = await this.prisma.contract.findUniqueOrThrow({ where: { id: contract.id }, include: { versions: { orderBy: { version: 'desc' } } } });
    return { contract: full, compliance, sections, variables: this.variables(input.wizardData), approvedClauses: clauses, shariahRules: rules };
  }

  /**
   * The Ijarah agreement of an approved direct lease. The owner drafts it from the lease's approved terms (no
   * wizard: the rent, deposit, period and permitted use are already agreed and reviewed) and so agrees to it;
   * the tenant agrees too, then it goes through legal and Shariah review of its text and both sign. A later
   * draft, after changes were requested, becomes a new version of the same agreement.
   */
  async draftForLease(actor: AuthenticatedUser, input: LeaseAgreementDto) {
    const lease = await this.prisma.assetLease.findUnique({ where: { id: input.leaseId }, include: { unit: { include: { asset: { select: { name: true, location: true, titleReference: true, organisation: { select: { name: true } } } } } } } });
    if (!lease) throw new NotFoundException('Lease not found.');
    if (!['Asset Owner', 'Asset Manager'].includes(actor.role) || actor.organisationId !== lease.ownerOrganisationId || actor.countryNodeId !== lease.countryNodeId) throw new ForbiddenException('Only the owner of the leased asset drafts its Ijarah agreement.');
    if (lease.status !== 'APPROVED') throw new BadRequestException('The lease must be approved by Legal and Shariah before its agreement is drafted.');
    const existing = await this.prisma.contract.findUnique({ where: { leaseId: lease.id }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } });
    if (existing && !['DRAFT', 'CHANGES_REQUESTED'].includes(existing.status)) throw new ConflictException(`The agreement for this lease (${existing.contractNumber}) is already past drafting and can no longer be revised.`);
    const tenant = await this.prisma.organisation.findUnique({ where: { id: lease.tenantOrganisationId }, select: { name: true, countryNode: { select: { name: true } } } });
    const owner = lease.unit.asset.organisation.name;
    const assetName = `${lease.unit.label}, ${lease.unit.asset.name}`;
    const money = `${lease.currency} ${Number(lease.monthlyRent).toLocaleString('en-MY', { minimumFractionDigits: 2 })}`;
    const day = (date: Date) => date.toISOString().slice(0, 10);
    const wizard: AgreementWizardDto = {
      contractType: 'IJARAH', projectName: assetName, leaseId: lease.id,
      jurisdiction: (tenant?.countryNode?.name && (D8_JURISDICTIONS as readonly string[]).includes(tenant.countryNode.name)) ? tenant.countryNode.name : 'Malaysia',
      wizardData: {
        lessorName: owner, lesseeName: tenant?.name ?? '',
        assetDescription: `${assetName}${lease.unit.floorArea ? `, ${Number(lease.unit.floorArea).toLocaleString('en-MY')} ${lease.unit.floorAreaUnit === 'SQM' ? 'square metres' : 'square feet'}` : ''}${lease.unit.asset.location ? `, at ${lease.unit.asset.location}` : ''}${lease.unit.asset.titleReference ? ` (title ${lease.unit.asset.titleReference})` : ''}`,
        ownershipMaintained: `Yes. ${owner} keeps ownership, major maintenance and takaful of the premises.`,
        rentalAmount: `${money} a month`, rentalFrequency: 'Monthly in advance', leaseTerm: `${day(lease.startDate)} to ${day(lease.endDate)}`,
      },
    };
    const { content, compliance, sections, clauses, rules, aiSkippedReason } = await this.compose(actor, wizard);
    const now = new Date();
    const consent = (version: number) => ({ consentedVersion: version, consentedAt: now, consentedBy: actor.userId });
    let contract: { id: string; contractNumber: string };
    let version = 1;
    if (!existing) {
      contract = await this.prisma.contract.create({ data: {
        organisationId: actor.organisationId, countryNodeId: lease.countryNodeId, leaseId: lease.id, contractNumber: this.newContractNumber(), contractType: 'IJARAH', title: labels.IJARAH, status: 'DRAFT', wizardData: wizard.wizardData as object, complianceReport: compliance as object, createdBy: actor.userId,
        versions: { create: { version: 1, content, status: 'DRAFT', createdBy: actor.userId } },
        parties: { create: [
          { partyType: 'LESSOR', role: 'OWNER', displayName: owner, organisationId: lease.ownerOrganisationId, ...consent(1) },
          { partyType: 'LESSEE', role: 'TENANT', displayName: tenant?.name ?? lease.tenantOrganisationId, organisationId: lease.tenantOrganisationId },
        ] },
        events: { create: { eventType: 'DRAFT_CREATED', toStatus: 'DRAFT', actorId: actor.userId, metadata: { contractType: 'IJARAH', leaseId: lease.id, role: actor.role, byName: actor.name, version: 1, note: 'Drafted by the asset owner from the approved lease' } } },
      } });
    } else {
      version = (existing.versions[0]?.version ?? 0) + 1;
      contract = await this.prisma.$transaction(async (tx) => {
        await tx.contractVersion.create({ data: { contractId: existing.id, version, content, status: 'DRAFT', createdBy: actor.userId } });
        await tx.contractParty.updateMany({ where: { contractId: existing.id, role: 'OWNER' }, data: consent(version) });
        await tx.contractEvent.create({ data: { contractId: existing.id, eventType: 'REVISED', fromStatus: existing.status, toStatus: existing.status, actorId: actor.userId, metadata: { version, role: actor.role, byName: actor.name, note: `Version ${version} by the asset owner` } } });
        return tx.contract.update({ where: { id: existing.id }, data: { wizardData: wizard.wizardData as object, complianceReport: compliance as object, lastGeneratedAt: now } });
      });
    }
    await this.auditRecord(actor, existing ? 'agreement.revised' : 'agreement.draft_created', contract.id, { contractType: 'IJARAH', leaseId: lease.id, version, complianceStatus: compliance.status, approvedClauseCount: clauses.length, aiSkippedReason });
    await this.notifyOrganisation(lease.tenantOrganisationId, lease.countryNodeId, contract.id, `agreement-v${version}`, `Ijarah agreement for ${assetName}: please review`, `The owner ${existing ? `revised the agreement to version ${version}` : 'drafted the Ijarah agreement'} for ${assetName} (${contract.contractNumber}). Read it and agree to it.`);
    const full = await this.prisma.contract.findUniqueOrThrow({ where: { id: contract.id }, include: { versions: { orderBy: { version: 'desc' } } } });
    return { contract: full, compliance, sections, variables: this.variables(wizard.wizardData), approvedClauses: clauses, shariahRules: rules };
  }

  /** The agreement text from the wizard facts, approved clauses and Shariah rules, with an optional AI drafting note. */
  private async compose(actor: AuthenticatedUser, input: AgreementWizardDto) {
    const clauses = await this.retriever.retrieveClauses(actor, { contractType: input.contractType, jurisdiction: input.jurisdiction, industry: this.value(input.wizardData, 'industry') });
    const rules = await this.retriever.retrieveShariahRules(actor, { contractType: input.contractType, jurisdiction: input.jurisdiction });
    const compliance = this.checkCompliance(input.contractType, input.wizardData);
    // The text comes from the negotiated terms, the clause library and the rules only, so drafting takes
    // seconds and costs no AI credits. AI help is a separate step (the gap scan) for those who want it.
    const aiSkippedReason = 'Not used: the agreement text is assembled from the terms and approved clauses.';
    const { parties, deal } = await this.agreementParties(input);
    const { front, sections } = buildAgreement({ contractType: input.contractType, title: labels[input.contractType], projectName: input.projectName, jurisdiction: input.jurisdiction, wizardData: input.wizardData, parties, deal }, clauses.clauses, rules);
    const content = { front, sections, variables: this.variables(input.wizardData), approvedClauseIds: clauses.clauses.map((item) => item.id), shariahRuleIds: rules.map((item) => item.id), aiOutput: null, aiSkippedReason } as unknown as Prisma.InputJsonValue;
    return { content, compliance, sections, clauses: clauses.clauses, rules, aiSkippedReason };
  }

  /** A party agrees to the latest draft. Once approved, the agreement is signed on paper and the copy uploaded (uploadSignedCopy). */
  async partyAction(actor: AuthenticatedUser, id: string, input: AgreementPartyActionDto) {
    const contract = await this.get(actor, id);
    const party = contract.parties.find((item) => item.role && item.organisationId === actor.organisationId);
    if (!party || !contract.partyActions.some((item) => item.action === input.action)) throw new BadRequestException('There is no new version for your side to agree to.');
    const latest = contract.versions[0]?.version ?? 1;
    // Each side agrees to a version identified by its fingerprint.
    const versionHash = contract.versions[0] ? entryHash(contract.versions[0].content) : null;
    const other = contract.parties.find((item) => item.role && item.id !== party.id);
    const side = sideName(party.role);
    await this.prisma.$transaction([
      this.prisma.contractParty.update({ where: { id: party.id }, data: { consentedVersion: latest, consentedAt: new Date(), consentedBy: actor.userId } }),
      this.prisma.contractEvent.create({ data: { contractId: id, eventType: 'PARTY_CONSENTED', actorId: actor.userId, metadata: { version: latest, versionHash, role: actor.role, byName: actor.name, note: `The ${side} agreed to version ${latest}` } } }),
    ]);
    await this.auditRecord(actor, 'agreement.party_consented', id, { version: latest, versionHash, side: party.role, byName: actor.name });
    if (other?.organisationId) {
      const both = other.consentedVersion === latest;
      await this.notifyOrganisation(other.organisationId, contract.countryNodeId, id, `consent-v${latest}-${party.role}`, both ? 'Agreement ready for legal review' : 'Agreement: the other side agreed', both ? `Both sides agreed to version ${latest} of ${contract.contractNumber}. It can now be submitted for legal review.` : `The ${side} agreed to version ${latest} of ${contract.contractNumber}. Read it and agree, or draft a revision.`);
    }
    return this.get(actor, id);
  }

  async get(actor: AuthenticatedUser, id: string) {
    const contract = await this.prisma.contract.findUnique({ where: { id }, include: { versions: { orderBy: { version: 'desc' } }, parties: true, approvals: { orderBy: { decidedAt: 'asc' } }, events: { orderBy: { createdAt: 'desc' } }, signedCopies: { orderBy: { uploadedAt: 'desc' }, omit: { pdf: true } } } });
    if (!contract) throw new NotFoundException('Agreement not found');
    if (!canSeeAgreement(actor, contract)) throw new ForbiddenException('Agreement is outside your scope');
    const { signedCopies, ...rest } = contract;
    const pending = signedCopies.filter((copy) => copy.status === 'PENDING');
    // Each side uploads its own scan of the signed document; Legal checks them once every side has.
    const pendingCopySides = [...new Set(pending.map((copy) => copy.side).filter((side): side is string => Boolean(side)))];
    const shape = { ...rest, latestVersion: contract.versions[0]?.version ?? 1, latestVersionAt: contract.versions[0]?.createdAt, signedCopyPending: pending.length > 0, pendingCopySides };
    const signingBlocked = contract.status === 'APPROVED' ? await this.signingBlocker(contract.engagementId) : null;
    const actions = partyActions(actor, shape).filter((item) => !(signingBlocked && item.action === 'UPLOAD_SIGNED'));
    await this.recordView(actor, contract);
    return {
      ...rest, latestVersion: shape.latestVersion, latestVersionAt: shape.latestVersionAt, availableActions: availableActions(actor, shape), partyActions: actions, signingBlocked, viewedBy: await this.viewers(id),
      // Every copy signed on paper and uploaded, newest first; Legal checks the pending one.
      signedCopies, signedCopyPending: shape.signedCopyPending, pendingCopySides, signedCopySidesToUpload: contract.status === 'APPROVED' ? sidesStillToUpload(shape) : [],
      canCheckSignedCopy: pending.length > 0 && contract.status === 'APPROVED' && signedCopyCheckBlocker(actor, shape, pending.map((copy) => copy.uploadedBy)) === null,
    };
  }

  /**
   * Uploads the scan of the approved agreement as signed on paper by every side. Each side uploads its own copy
   * (for an agreement without parties, the drafting organisation uploads the one copy); once every side has, a Legal
   * Officer checks them against the approved version and each other before the agreement is executed.
   */
  async uploadSignedCopy(actor: AuthenticatedUser, id: string, file: Express.Multer.File | undefined) {
    const contract = await this.get(actor, id);
    if (contract.signingBlocked) throw new ForbiddenException(contract.signingBlocked);
    const blocked = signedCopyUploadBlocker(actor, contract);
    if (blocked) throw new BadRequestException(blocked);
    if (!file?.buffer?.length) throw new BadRequestException('Choose the PDF of the signed agreement.');
    if (file.size > SIGNED_COPY_MAX_BYTES) throw new BadRequestException('The file is larger than 20 MB. Scan in black and white or at a lower resolution.');
    if (detectDocumentType(file.buffer) !== 'application/pdf') throw new BadRequestException('The signed copy must be a PDF: scan every page into one PDF file.');
    const party = contract.parties.find((item) => item.role && item.organisationId === actor.organisationId);
    const version = contract.latestVersion;
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const fileName = (file.originalname || `${contract.contractNumber}-signed.pdf`).replace(/[^\w.\- ]/g, '_').slice(0, 120);
    const copy = await this.prisma.$transaction(async (tx) => {
      // Conditional, so two uploads at once leave one pending copy.
      // Conditional, so two uploads at once leave one pending copy per side.
      if (await tx.agreementSignedCopy.count({ where: { contractId: id, status: 'PENDING', ...(party ? { side: party.role } : {}) } })) throw new ConflictException(party ? 'Your side already uploaded its signed copy.' : 'A signed copy is already waiting for Legal to check it.');
      const created = await tx.agreementSignedCopy.create({ data: { contractId: id, version, fileName, pdf: new Uint8Array(file.buffer), sha256, uploadedBy: actor.userId, uploadedByName: actor.name, side: party?.role ?? null }, omit: { pdf: true } });
      await tx.contractEvent.create({ data: { contractId: id, eventType: 'SIGNED_COPY_UPLOADED', actorId: actor.userId, metadata: { version, sha256, fileName, role: actor.role, byName: actor.name, note: `Signed copy uploaded${party ? ` by the ${sideName(party.role)}` : ''}: ${fileName}` } } });
      return created;
    });
    await this.auditRecord(actor, 'agreement.signed_copy_uploaded', id, { version, sha256, fileName, side: party?.role ?? null });
    const updated = await this.get(actor, id);
    const complete = updated.signedCopySidesToUpload.length === 0;
    if (complete) await this.notifyLegal(contract, `signed-copy-${copy.id}`, 'Signed agreement to check', `${contract.contractNumber} (${contract.title ?? contract.contractType}, version ${version}) was signed on paper and every side uploaded its copy. Check the signed copies against the approved version.`);
    for (const other of contract.parties.filter((item) => item.role && item.organisationId && item.organisationId !== actor.organisationId)) {
      await this.notifyOrganisation(other.organisationId!, contract.countryNodeId, id, `signed-copy-${copy.id}`, complete ? 'Agreement: signed copy uploaded' : 'Agreement: upload your signed copy', complete
        ? `Every side uploaded its signed copy of ${contract.contractNumber}. A Legal Officer checks them; the agreement is then executed.`
        : `The ${sideName(party?.role ?? null)} uploaded its signed copy of ${contract.contractNumber}. Upload your side's scan of the same signed agreement, so Legal can check them.`);
    }
    return updated;
  }

  /** The file of one uploaded signed copy, for whoever can see the agreement. */
  async signedCopyFile(actor: AuthenticatedUser, id: string, copyId: string) {
    await this.get(actor, id);
    const copy = await this.prisma.agreementSignedCopy.findFirst({ where: { id: copyId, contractId: id }, select: { fileName: true, pdf: true } });
    if (!copy) throw new NotFoundException('Signed copy not found');
    await this.auditRecord(actor, 'agreement.signed_copy_opened', id, { copyId });
    return { filename: copy.fileName, buffer: Buffer.from(copy.pdf) };
  }

  /**
   * A Legal Officer's check of the pending signed copies, once every side uploaded its own. The decision covers them
   * all. Accepted: the agreement is executed and the copy checked is kept, as uploaded, as the signed agreement
   * (time-stamped and checked regularly); the others stay with it. Rejected, with the reason: every side uploads again.
   */
  async decideSignedCopy(actor: AuthenticatedUser, id: string, copyId: string, input: SignedCopyDecisionDto) {
    const contract = await this.get(actor, id);
    const copy = contract.signedCopies.find((item) => item.id === copyId);
    if (!copy || copy.status !== 'PENDING' || contract.status !== 'APPROVED') throw new BadRequestException('This signed copy is not waiting for a check.');
    const pendingCopies = contract.signedCopies.filter((item) => item.status === 'PENDING');
    const blocked = signedCopyCheckBlocker(actor, contract, pendingCopies.map((item) => item.uploadedBy));
    if (blocked) throw new ForbiddenException(blocked);
    const note = input.note?.trim() || null;
    const accept = input.decision === 'ACCEPT';
    if (!accept && !note) throw new BadRequestException('Say what is wrong with the copy, so the parties can fix it.');
    if (accept && !input.confirmed) throw new BadRequestException('Confirm the copy is complete, matches the approved version and is signed by every side.');
    const otherVersion = pendingCopies.find((item) => item.version !== contract.latestVersion);
    if (accept && otherVersion) throw new BadRequestException(`A copy is of version ${otherVersion.version}, but version ${contract.latestVersion} was approved.`);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const ids = pendingCopies.map((item) => item.id);
      const decided = await tx.agreementSignedCopy.updateMany({ where: { id: { in: ids }, status: 'PENDING' }, data: { status: accept ? 'ACCEPTED' : 'REJECTED', reviewedBy: actor.userId, reviewedByName: actor.name, reviewedAt: now, reviewNote: note } });
      if (decided.count !== ids.length) throw new ConflictException('These signed copies were already checked. Reload the agreement.');
      await tx.contractEvent.create({ data: { contractId: id, eventType: accept ? 'SIGNED_COPY_ACCEPTED' : 'SIGNED_COPY_REJECTED', actorId: actor.userId, metadata: { version: copy.version, sha256: copy.sha256, role: actor.role, byName: actor.name, note: note ?? (accept ? 'Signed copy checked and accepted' : undefined) } } });
      if (!accept) return;
      const claimed = await tx.contract.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'EXECUTION' } });
      if (!claimed.count) throw new ConflictException('This agreement was changed by someone else. Reload and try again.');
      await tx.contractParty.updateMany({ where: { contractId: id, role: { not: null } }, data: { signedAt: now, signatureMethod: 'PAPER' } });
      await tx.contractEvent.create({ data: { contractId: id, eventType: 'STATUS_CHANGED', fromStatus: 'APPROVED', toStatus: 'EXECUTION', actorId: actor.userId, metadata: { note: 'Signed on paper; the signed copy was checked by Legal', role: actor.role, byName: actor.name } } });
      await tx.contractApproval.create({ data: { contractId: id, versionId: contract.versions[0]?.id || '', approverId: actor.userId, status: 'EXECUTION', decisionNote: note ?? 'Signed copy accepted', decidedAt: now } });
      const file = await tx.agreementSignedCopy.findUniqueOrThrow({ where: { id: copyId }, select: { pdf: true } });
      await tx.signedAgreementDocument.create({ data: { contractId: id, version: copy.version, pdf: file.pdf, sha256: copy.sha256, source: 'PAPER_SCAN', sealedAt: now } });
    });
    await this.auditRecord(actor, accept ? 'agreement.signed_copy_accepted' : 'agreement.signed_copy_rejected', id, { copyId, version: copy.version, sha256: copy.sha256, note });
    // The independent time-stamp of the accepted copy; the integrity sweep retries if the authority does not answer.
    if (accept && this.signing) void this.signing.timestamp(id).catch((error) => this.logger.warn(`Agreement ${id} not time-stamped yet: ${error instanceof Error ? error.message : String(error)}`));
    const organisations = [...new Set([...contract.parties.filter((item) => item.role && item.organisationId).map((item) => item.organisationId!), ...(contract.parties.some((item) => item.role) ? [] : [contract.organisationId])])];
    for (const organisationId of organisations) {
      await this.notifyOrganisation(organisationId, contract.countryNodeId, id, `signed-copy-${copyId}-${input.decision}`, accept ? 'Agreement executed' : 'Signed copy rejected', accept ? `Legal accepted the signed copy of ${contract.contractNumber}; the agreement is executed. Next: pay the stamp duty (LHDN STAMPS) within 30 days; the agreement takes effect as written in it.` : `Legal rejected the signed copies of ${contract.contractNumber}: ${note}. Sign the approved version again if needed; each side uploads its copy again.`);
    }
    return this.get(actor, id);
  }

  /** Tells the country's Legal Officers outside the parties that something waits for them. */
  private async notifyLegal(contract: { id: string; organisationId: string; countryNodeId: string; parties: Array<{ organisationId: string | null }> }, key: string, title: string, message: string) {
    if (!this.notifications) return;
    const partyOrganisations = [contract.organisationId, ...contract.parties.map((party) => party.organisationId).filter((value): value is string => Boolean(value))];
    const officers = await this.prisma.userRoleAssignment.findMany({ where: { role: { in: ['Legal_Officer'] as PrismaUserRole[] }, isActive: true, countryNodeId: contract.countryNodeId, organisationId: { notIn: partyOrganisations } }, select: { userId: true, organisationId: true } });
    await Promise.all([...new Map(officers.map((officer) => [officer.userId, officer])).values()].map((officer) => this.notifications!.enqueue({ recipientUserId: officer.userId, organisationId: officer.organisationId, countryNodeId: contract.countryNodeId, type: 'AGREEMENT', title, message, resourceType: 'Contract', resourceId: contract.id, dedupeKey: `agreement:${contract.id}:${key}:${officer.userId}` }).catch(() => undefined)));
  }

  /** Who opened the agreement: written to the audit log at most once an hour per person. */
  private async recordView(actor: AuthenticatedUser, contract: { id: string; organisationId: string; countryNodeId: string }) {
    const recent = await this.prisma.auditEvent.findFirst({ where: { action: 'agreement.viewed', resourceId: contract.id, userId: actor.userId, createdAt: { gte: new Date(Date.now() - 3600_000) } }, select: { id: true } });
    if (recent) return;
    await this.audit.recordActor(actor, { action: 'agreement.viewed', resourceType: 'Contract', resourceId: contract.id, organisationId: contract.organisationId, countryNodeId: contract.countryNodeId, metadata: { role: actor.role, name: actor.name } });
  }

  /** Everyone who has opened the agreement, most recent first, with how many times. */
  private async viewers(contractId: string) {
    const views = await this.prisma.auditEvent.findMany({ where: { action: 'agreement.viewed', resourceId: contractId }, select: { userId: true, metadata: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 500 });
    const byUser = new Map<string, { userId: string; name: string; role: string; lastViewedAt: Date; times: number }>();
    for (const view of views) {
      const meta = (view.metadata ?? {}) as { name?: string; role?: string };
      const seen = byUser.get(view.userId);
      if (seen) seen.times += 1;
      else byUser.set(view.userId, { userId: view.userId, name: meta.name ?? view.userId, role: meta.role ?? '', lastViewedAt: view.createdAt, times: 1 });
    }
    return [...byUser.values()];
  }

  /** The agreement's history as a PDF: versions, parties, every step and who opened it. */
  async historyPdf(actor: AuthenticatedUser, id: string) {
    const contract = await this.prisma.contract.findUnique({ where: { id }, include: { versions: { orderBy: { version: 'asc' } }, parties: true, events: { orderBy: { createdAt: 'asc' } } } });
    if (!contract) throw new NotFoundException('Agreement not found');
    if (!canSeeAgreement(actor, contract)) throw new ForbiddenException('Agreement is outside your scope');
    const local = (value: Date | null | undefined) => (value ? formatLocalDateTime(value, actor.countryNodeId) : '-');
    const userIds = [...new Set([...contract.versions.map((item) => item.createdBy), ...contract.events.map((item) => item.actorId)])];
    const users = await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
    const nameOf = (userId: string) => users.find((user) => user.id === userId)?.name ?? userId;
    const amends = contract.amendsContractId ? await this.prisma.contract.findUnique({ where: { id: contract.amendsContractId }, select: { contractNumber: true } }) : null;
    const project = contract.projectId ? await this.prisma.project.findUnique({ where: { projectId: contract.projectId }, select: { projectName: true } }) : null;
    const describe = (event: (typeof contract.events)[number]) => {
      const meta = (event.metadata ?? {}) as { version?: number; note?: string; comment?: string };
      const step = event.eventType === 'DRAFT_CREATED' ? 'drafted the agreement'
        : event.eventType === 'REVISED' ? `wrote version ${meta.version ?? ''}`.trim()
        : event.eventType === 'PARTY_CONSENTED' ? `agreed to version ${meta.version ?? ''}`.trim()
        : event.eventType === 'PARTY_SIGNED' ? 'signed'
        : event.eventType === 'SIGNED_COPY_UPLOADED' ? 'uploaded the copy signed on paper'
        : event.eventType === 'SIGNED_COPY_ACCEPTED' ? 'checked and accepted the signed copy'
        : event.eventType === 'SIGNED_COPY_REJECTED' ? 'rejected the signed copy'
        : event.eventType === 'STATUS_CHANGED' ? `moved it from ${event.fromStatus ?? '-'} to ${event.toStatus ?? '-'}`
        : event.eventType.toLowerCase().replace(/_/g, ' ');
      return { at: local(event.createdAt), who: nameOf(event.actorId), what: step, note: meta.comment ?? meta.note };
    };
    const views = await this.viewers(id);
    const buffer = await renderAgreementHistoryPdf({
      contractNumber: contract.contractNumber,
      title: contract.title ?? contract.contractType,
      status: contract.status,
      generatedAt: local(new Date()),
      generatedBy: `${actor.name} (${actor.role})`,
      facts: [
        ['Type', contract.contractType],
        ...(project ? [['Project', project.projectName] as [string, string]] : []),
        ...(contract.engagementId ? [['Asset partnership', contract.engagementId] as [string, string]] : []),
        ...(contract.leaseId ? [['Lease', contract.leaseId] as [string, string]] : []),
        ...(amends ? [['Amends', amends.contractNumber] as [string, string]] : []),
        ['Created', local(contract.createdAt)],
      ],
      versions: contract.versions.map((item) => ({ version: item.version, at: local(item.createdAt), by: nameOf(item.createdBy), status: item.status })),
      parties: contract.parties.map((party) => ({ name: party.displayName, agreed: party.consentedVersion ? `version ${party.consentedVersion}, ${local(party.consentedAt)}` : 'not yet', signed: party.signedAt ? local(party.signedAt) : 'not yet' })),
      events: contract.events.map(describe),
      views: views.map((view) => ({ who: `${view.name}${view.role ? ` (${view.role})` : ''}`, last: local(view.lastViewedAt), times: view.times })),
    });
    await this.auditRecord(actor, 'agreement.history_downloaded', id, { contractNumber: contract.contractNumber });
    return { buffer, filename: `agreement-history-${contract.contractNumber}.pdf` };
  }

  /** Why a partnership agreement cannot be signed yet: its project still needs the Shariah board's approval. */
  private async signingBlocker(engagementId: string | null): Promise<string | null> {
    if (!engagementId) return null;
    const engagement = await this.prisma.assetEngagement.findUnique({ where: { id: engagementId }, select: { project: { select: { projectName: true, status: true } } } });
    if (!engagement || PROJECT_APPROVED_STATUSES.includes(engagement.project.status)) return null;
    return `The project "${engagement.project.projectName}" must be approved by the Shariah board before this agreement is signed. Both sides can agree to the text and Legal and Shariah can review it meanwhile.`;
  }

  /** Agreements the actor can see, newest first, each with the actions the actor can take now. */
  async list(actor: AuthenticatedUser) {
    // Reviewers see the country's submitted agreements plus their own organisation's drafts.
    // Both sides of an asset partnership see its agreement, whichever side drafted it.
    const asParty = { countryNodeId: actor.countryNodeId, parties: { some: { organisationId: actor.organisationId, role: { not: null } } } };
    const where = isAgreementReviewer(actor.role)
      ? { OR: [{ countryNodeId: actor.countryNodeId, status: { not: 'DRAFT' } }, tenantScopeFilter(actor), asParty] }
      : { OR: [tenantScopeFilter(actor), asParty] };
    const contracts = await this.prisma.contract.findMany({ where: { ...where, contractType: { in: [...AGREEMENT_TYPES] } }, orderBy: { updatedAt: 'desc' }, take: 100, select: { id: true, contractNumber: true, title: true, contractType: true, status: true, createdBy: true, organisationId: true, countryNodeId: true, createdAt: true, updatedAt: true, complianceReport: true, engagementId: true, leaseId: true, approvals: { select: { approverId: true, status: true, decidedAt: true } }, parties: { select: { role: true, organisationId: true, displayName: true, consentedVersion: true, signedAt: true } }, versions: { select: { version: true, createdAt: true }, orderBy: { version: 'desc' }, take: 1 }, signedCopies: { where: { status: 'PENDING' }, select: { uploadedBy: true, side: true }, take: 1 } } });
    const subjects = await this.agreementSubjects(contracts);
    return contracts.map(({ approvals, complianceReport, versions, signedCopies, ...contract }) => {
      // Each side uploads its own signed copy; Legal checks them once every side has (as in get()).
      const pendingCopySides = [...new Set(signedCopies.map((copy) => copy.side).filter((side): side is string => Boolean(side)))];
      const shape = { ...contract, approvals, latestVersion: versions[0]?.version ?? 1, latestVersionAt: versions[0]?.createdAt, signedCopyPending: signedCopies.length > 0, pendingCopySides };
      return { ...contract, subject: subjects.get(contract.id) ?? null, latestVersion: shape.latestVersion, complianceStatus: (complianceReport as { status?: string } | null)?.status ?? null, availableActions: availableActions(actor, shape), partyActions: partyActions(actor, shape), signedCopyPending: shape.signedCopyPending, signedCopySidesToUpload: contract.status === 'APPROVED' ? sidesStillToUpload(shape) : [], signedCopyToCheck: signedCopies.length > 0 && contract.status === 'APPROVED' && signedCopyCheckBlocker(actor, shape, signedCopies.map((copy) => copy.uploadedBy)) === null };
    });
  }

  /**
   * What each agreement is about, so two agreements of one partnership or project read as separate contracts:
   * the asset, and the project (partnership agreements) or the leased unit (lease agreements).
   */
  private async agreementSubjects(contracts: Array<{ id: string; engagementId: string | null; leaseId: string | null }>) {
    const engagementIds = contracts.map((item) => item.engagementId).filter((id): id is string => Boolean(id));
    const leaseIds = contracts.map((item) => item.leaseId).filter((id): id is string => Boolean(id));
    const [engagements, leases] = await Promise.all([
      engagementIds.length ? this.prisma.assetEngagement.findMany({ where: { id: { in: engagementIds } }, select: { id: true, asset: { select: { name: true } }, project: { select: { projectName: true } } } }) : [],
      leaseIds.length ? this.prisma.assetLease.findMany({ where: { id: { in: leaseIds } }, select: { id: true, unit: { select: { label: true, asset: { select: { name: true } } } } } }) : [],
    ]);
    const byEngagement = new Map(engagements.map((item) => [item.id, { asset: item.asset.name, context: `Project: ${item.project.projectName}` }]));
    const byLease = new Map(leases.map((item) => [item.id, { asset: item.unit.asset.name, context: `Unit: ${item.unit.label}` }]));
    const subjects = new Map<string, { asset: string; context: string }>();
    for (const contract of contracts) {
      const subject = (contract.engagementId && byEngagement.get(contract.engagementId)) || (contract.leaseId && byLease.get(contract.leaseId));
      if (subject) subjects.set(contract.id, subject);
    }
    return subjects;
  }

  async review(actor: AuthenticatedUser, id: string, input: AgreementReviewDto) {
    const contract = await this.get(actor, id);
    const blocker = reviewBlocker(actor, contract, input.reviewStatus);
    if (blocker) throw blocker.startsWith('An agreement in') ? new BadRequestException(blocker) : new ForbiddenException(blocker);
    if (input.reviewStatus === 'CHANGES_REQUESTED' && !input.note?.trim()) throw new BadRequestException('Explain what must change: a note is required when requesting changes.');
    // A reviewer cannot approve what the approved clause and Shariah rule libraries do not cover.
    const content = contract.versions[0]?.content as { approvedClauseIds?: string[]; shariahRuleIds?: string[] } | undefined;
    const compliance = contract.complianceReport as { status?: string } | null;
    if (input.reviewStatus === 'SHARIAH_REVIEW' && !content?.approvedClauseIds?.length) throw new BadRequestException('Legal approval needs at least one approved clause. Add approved clauses for this contract type, then generate a new draft.');
    if (input.reviewStatus === 'SHARIAH_REVIEW' && compliance?.status === 'REQUIRES_REVIEW') throw new BadRequestException('Legal approval is blocked: required commercial terms are missing (see the compliance check).');
    if (input.reviewStatus === 'APPROVED' && !content?.shariahRuleIds?.length) throw new BadRequestException('Shariah approval needs at least one approved Shariah rule for this contract type. Add the rules, then generate a new draft.');
    // Evidence kept with the decision: the version's fingerprint and what the text checks found.
    const version = contract.versions[0];
    const versionHash = version ? entryHash(version.content) : null;
    const { checks } = await this.textChecks(actor, id);
    const flagged = { fail: checks.filter((check) => check.status === 'FAIL').map((check) => check.label), warn: checks.filter((check) => check.status === 'WARN').map((check) => check.label) };
    let aiAssisted: { runId: string } | undefined;
    let highGaps = 0;
    if (input.aiRunId) {
      const run = await this.prisma.aiRun.findFirst({ where: { id: input.aiRunId, userId: actor.userId, featureKey: 'agreement_gap_scan' }, select: { id: true, input: true, output: true } });
      if (!run || (run.input as { subjectId?: string } | null)?.subjectId !== id) throw new BadRequestException('That AI scan is not for this agreement.');
      aiAssisted = { runId: run.id };
      const gaps = (run.output as { recommendation?: { gaps?: Array<{ severity?: string }> } } | null)?.recommendation?.gaps ?? [];
      highGaps = gaps.filter((gap) => String(gap.severity).toUpperCase() === 'HIGH').length;
    }
    // A reviewer approving against the checks, the AI scan or their own note says why; it is kept with the decision.
    const approving = input.reviewStatus === 'SHARIAH_REVIEW' || input.reviewStatus === 'APPROVED';
    const grounds = approving ? [
      ...(flagged.fail.length ? [`${flagged.fail.length} text check${flagged.fail.length > 1 ? 's' : ''} failed: ${flagged.fail.join(', ')}`] : []),
      ...(highGaps ? [`the AI scan found ${highGaps} serious gap${highGaps > 1 ? 's' : ''}`] : []),
      ...(NOTE_READS_AS_REFUSAL.test(input.note ?? '') ? ['the note reads as a refusal'] : []),
    ] : [];
    if (grounds.length && (input.overrideReason?.trim().length ?? 0) < 10) throw new BadRequestException(`Give your reason for approving: ${grounds.join('; ')}.`);
    const evidence = { note: input.note || null, role: actor.role, byName: actor.name, version: version?.version ?? 1, versionHash, checks: flagged, ...(aiAssisted ? { aiAssisted } : {}), ...(grounds.length ? { override: { grounds, reason: input.overrideReason!.trim() } } : {}) };
    const updated = await this.prisma.$transaction(async (tx) => {
      // Conditional on the status we checked, so two reviewers acting at once cannot both move it.
      const claimed = await tx.contract.updateMany({ where: { id, status: contract.status }, data: { status: input.reviewStatus } });
      if (!claimed.count) throw new ConflictException('This agreement was changed by someone else. Reload and try again.');
      await tx.contractEvent.create({ data: { contractId: id, eventType: 'STATUS_CHANGED', fromStatus: contract.status, toStatus: input.reviewStatus, actorId: actor.userId, metadata: evidence as Prisma.InputJsonValue } });
      await tx.contractApproval.create({ data: { contractId: id, versionId: contract.versions[0]?.id || '', approverId: actor.userId, status: input.reviewStatus, decisionNote: input.note, decidedAt: new Date() } });
      return tx.contract.findUniqueOrThrow({ where: { id } });
    });
    await this.auditRecord(actor, 'agreement.review_status_changed', id, { fromStatus: contract.status, toStatus: input.reviewStatus, ...evidence });
    if (this.notifications && (input.reviewStatus === 'LEGAL_REVIEW' || input.reviewStatus === 'SHARIAH_REVIEW')) {
      const roles = (input.reviewStatus === 'LEGAL_REVIEW' ? ['Legal_Officer'] : ['Shariah_Reviewer', 'Shariah_Advisor', 'Shariah_Committee']) as PrismaUserRole[];
      const partyOrganisations = [contract.organisationId, ...contract.parties.map((party) => party.organisationId).filter((id): id is string => Boolean(id))];
      const reviewers = await this.prisma.userRoleAssignment.findMany({ where: { role: { in: roles }, isActive: true, countryNodeId: contract.countryNodeId, organisationId: { notIn: partyOrganisations } }, select: { userId: true, organisationId: true } });
      const step = input.reviewStatus === 'LEGAL_REVIEW' ? 'Legal' : 'Shariah';
      await Promise.all([...new Map(reviewers.map((reviewer) => [`${reviewer.userId}|${reviewer.organisationId}`, reviewer])).values()].map((reviewer) => this.notifications?.enqueue({
        recipientUserId: reviewer.userId, organisationId: reviewer.organisationId, countryNodeId: contract.countryNodeId, type: 'AGREEMENT',
        title: `Agreement for ${step} review`, message: `${contract.contractNumber} (${contract.title ?? contract.contractType}, version ${contract.latestVersion}) is waiting for your ${step} review.`,
        resourceType: 'Contract', resourceId: id, dedupeKey: `agreement:${id}:${input.reviewStatus}:${updated.updatedAt.toISOString()}:${reviewer.userId}`,
      }).catch(() => undefined)));
    }
    if (input.reviewStatus === 'APPROVED' || input.reviewStatus === 'CHANGES_REQUESTED') {
      for (const party of contract.parties.filter((item) => item.role && item.organisationId)) {
        await this.notifyOrganisation(party.organisationId!, contract.countryNodeId, id, `review-${input.reviewStatus}-${updated.updatedAt.toISOString()}`, input.reviewStatus === 'APPROVED' ? 'Agreement approved: ready to sign' : 'Agreement: changes requested', input.reviewStatus === 'APPROVED' ? `${contract.contractNumber} passed legal and Shariah review. Print it, have every side sign it on paper, and upload the signed copy.` : `${contract.contractNumber}: ${input.note ?? 'changes were requested'}. Either side drafts a revision, then both agree again.`);
      }
    }
    return updated;
  }

  /** The platform's checks on the latest version's text, for reviewers and the parties. */
  async textChecks(actor: AuthenticatedUser, id: string) {
    const contract = await this.get(actor, id);
    const sections = ((contract.versions[0]?.content as { sections?: Section[] } | undefined)?.sections) ?? [];
    const engagement = contract.engagementId ? await this.prisma.assetEngagement.findUnique({ where: { id: contract.engagementId }, select: { akad: true, terms: true, startDate: true, endDate: true } }) : null;
    const partnership = engagement ? { akad: engagement.akad, terms: engagement.terms as Record<string, number>, startDate: engagement.startDate.toISOString().slice(0, 10), endDate: engagement.endDate.toISOString().slice(0, 10) } : null;
    return { agreementId: id, version: contract.versions[0]?.version ?? 1, checks: agreementTextChecks(contract.contractType, sections, partnership), sections };
  }

  /** AI scan of the latest version for gaps; the platform's checks go with the text as facts. */
  async gapScan(actor: AuthenticatedUser, id: string) {
    const { checks, sections, version } = await this.textChecks(actor, id);
    const contract = await this.get(actor, id);
    // Kept short enough for a small model: section headings and text, cut at about 6,000 characters.
    const text = sections.map((section) => `${section.number}. ${section.title}\n${section.paragraphs.join('\n')}`).join('\n\n').slice(0, 6000);
    const run = await this.ai.agreementGapScan(actor, { subjectId: id, contractType: contract.contractType, checks: checks.filter((check) => check.status !== 'PASS'), text });
    await this.auditRecord(actor, 'agreement.gap_scan', id, { version, aiRunId: run.id });
    return run;
  }

  /** The sealed, time-stamped PDF of an executed agreement, for whoever can see the agreement. */
  async signedPdf(actor: AuthenticatedUser, id: string) {
    if (!this.signing) throw new BadRequestException('Signed documents are not available.');
    const contract = await this.get(actor, id);
    const buffer = await this.signing.signedPdf(id);
    await this.auditRecord(actor, 'agreement.signed_pdf_downloaded', id, {});
    return { filename: `${contract.contractNumber}-signed.pdf`, buffer };
  }

  async signedTimestamp(actor: AuthenticatedUser, id: string) {
    if (!this.signing) throw new BadRequestException('Signed documents are not available.');
    const contract = await this.get(actor, id);
    return { filename: `${contract.contractNumber}-timestamp.tsr`, buffer: await this.signing.timestampToken(id) };
  }

  async integrity(actor: AuthenticatedUser, id: string) {
    if (!this.signing) return { status: 'NOT_SEALED' as const };
    await this.get(actor, id);
    return this.signing.checkIntegrity(id);
  }

  async render(actor: AuthenticatedUser, id: string, format: 'docx' | 'pdf') {
    const contract = await this.get(actor, id);
    const version = contract.versions[0];
    const body = version?.content as { sections?: Section[]; front?: AgreementFront } | undefined;
    const parties = contract.parties.filter((party) => party.role);
    // Older drafts end with a Signatures section; it shows who has signed.
    const sections = (body?.sections || []).map((section) => (parties.length && section.title === 'Signatures' ? { ...section, paragraphs: parties.map((party) => `For the ${sideName(party.role)}, ${party.displayName}: ${party.signedAt ? (party.signatureMethod === 'PAPER' ? `signed on paper; the signed copy was accepted by Legal on ${party.signedAt.toISOString().slice(0, 10)}` : `signed electronically by ${party.signatureName} on ${party.signedAt.toISOString().slice(0, 10)}`) : 'not signed yet'}.`) } : section));
    const executedAt = contract.events.find((event) => event.toStatus === 'EXECUTION')?.createdAt;
    const signatories = await this.signatories(contract);
    const execution: ExecutionBlock[] = (body?.front?.parties ?? []).map((party, index) => {
      const signer = parties.find((item) => (index === 0 ? item.role === 'OWNER' : item.role !== 'OWNER'));
      return { defined: party.defined, name: party.name, registration: party.registration, signatory: signer ? signatories.get(signer.id) : undefined, signed: signer?.signedAt && signer.signatureMethod === 'PAPER' ? `Signed on paper. The signed copy, accepted by Legal on ${formatLocalDateTime(signer.signedAt, contract.countryNodeId)}, is the executed agreement.` : signer?.signedAt ? `Signed electronically on the Platform by ${signer.signatureName} on ${formatLocalDateTime(signer.signedAt, contract.countryNodeId)}, verified by a one-time code. See the Certificate of Completion in the signed copy.` : undefined };
    });
    const layout = { contractNumber: contract.contractNumber, title: contract.title || 'Islamic Finance Agreement', version: version?.version ?? 1, status: contract.status === 'EXECUTION' ? 'Executed' : contract.status.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()), dated: executedAt ? datedLine(executedAt) : undefined, front: body?.front ?? null, sections, execution };
    const filename = `${contract.contractNumber}-${contract.contractType.toLowerCase()}.${format}`;
    // The copy to print and sign carries its version and fingerprint on every page, so Legal can match the scan to it.
    const reference = version ? `version ${version.version}  |  ref ${entryHash(version.content).slice(0, 10)}` : undefined;
    const buffer = format === 'docx' ? await this.docx(layout) : await this.pdf(layout, reference);
    await this.auditRecord(actor, 'agreement.document_generated', id, { format, version: version?.version || 1 });
    return { filename, contentType: format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf', buffer };
  }

  /**
   * For a partnership agreement, the person expected to sign for each side: the one who last agreed to the
   * version on the Platform, with the role they hold. Shown on the execution page instead of blank lines.
   */
  private async signatories(contract: { parties: Array<{ id: string; role: string | null; consentedBy: string | null; signedBy: string | null }>; events: Array<{ actorId: string; metadata: unknown }> }) {
    const ids = [...new Set(contract.parties.filter((party) => party.role).map((party) => party.signedBy ?? party.consentedBy).filter((id): id is string => Boolean(id)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const result = new Map<string, { name: string; designation: string }>();
    for (const party of contract.parties) {
      const id = party.signedBy ?? party.consentedBy;
      const user = users.find((item) => item.id === id);
      if (!user) continue;
      const role = contract.events.map((event) => (event.actorId === id ? (event.metadata as { role?: string } | null)?.role : undefined)).find(Boolean);
      result.set(party.id, { name: user.name, designation: role ?? 'Authorised signatory' });
    }
    return result;
  }

  /**
   * The parties on the cover page, with their registration number and address from their PDP or KYB
   * application when on record (a bracketed blank otherwise, which the text checks flag), and the
   * approved partnership terms when the agreement documents one.
   */
  private async agreementParties(input: AgreementWizardDto): Promise<{ parties: AgreementParty[]; deal: PartnershipDeal | null }> {
    const details = async (organisationId: string | null, organisationName?: string) => {
      // Applications saved before 2026-10-22 carry no organisation id, so the organisation's name is matched too.
      const application = organisationId ? await this.prisma.pdpApplication.findFirst({ where: { OR: [{ organisationId }, ...(organisationName ? [{ organisationId: null, organisationName }] : [])], status: { not: 'DRAFT' } }, orderBy: { updatedAt: 'desc' }, select: { payload: true } }) : null;
      const payload = (application?.payload ?? {}) as { registrationNumber?: string; registeredAddress?: string };
      // The organisation's own profile (KYB) first, then its delivery partner application.
      const organisation = organisationId ? await this.prisma.organisation.findUnique({ where: { id: organisationId }, select: { registrationNumber: true, registeredAddress: true } }) : null;
      return { registration: organisation?.registrationNumber?.trim() || payload.registrationNumber?.trim() || '[company number]', address: organisation?.registeredAddress?.trim() || payload.registeredAddress?.trim() || '[registered address]' };
    };
    if (input.leaseId) {
      const lease = await this.prisma.assetLease.findUnique({ where: { id: input.leaseId }, select: { id: true, monthlyRent: true, depositAmount: true, utilityDepositAmount: true, renovationDepositAmount: true, utilitiesPaidBy: true, currency: true, startDate: true, endDate: true, intendedUse: true, tenantActivity: true, ownerOrganisationId: true, tenantOrganisationId: true, legalApprovedAt: true, shariahApprovedAt: true, unit: { select: { label: true, asset: { select: { name: true, titleReference: true, assetType: true } } } } } });
      if (lease) {
        const organisations = await this.prisma.organisation.findMany({ where: { id: { in: [lease.ownerOrganisationId, lease.tenantOrganisationId] } }, select: { id: true, name: true } });
        const nameOf = (id: string) => organisations.find((organisation) => organisation.id === id)?.name ?? id;
        const [ownerDefined, tenantDefined] = definedNames('IJARAH', true);
        const parties: AgreementParty[] = [
          { name: nameOf(lease.ownerOrganisationId), ...(await details(lease.ownerOrganisationId, nameOf(lease.ownerOrganisationId))), defined: ownerDefined, description: 'as the lessor' },
          { name: nameOf(lease.tenantOrganisationId), ...(await details(lease.tenantOrganisationId, nameOf(lease.tenantOrganisationId))), defined: tenantDefined, description: 'as the lessee' },
        ];
        const approved = [lease.legalApprovedAt, lease.shariahApprovedAt].filter((item): item is Date => Boolean(item)).sort((x, y) => y.getTime() - x.getTime())[0];
        return { parties, deal: {
          engagementId: lease.id, akad: 'IJARAH', terms: { rentAmount: Number(lease.monthlyRent), rentFrequency: 'MONTHLY', upkeepBy: 'LESSEE', currency: lease.currency },
          startDate: lease.startDate.toISOString().slice(0, 10), endDate: lease.endDate.toISOString().slice(0, 10),
          assetName: `${lease.unit.label}, ${lease.unit.asset.name}${lease.unit.asset.titleReference ? `, ${lease.unit.asset.titleReference}` : ''}`,
          approvedOn: approved ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'long', year: 'numeric' }).format(approved) : null,
          lease: { leaseId: lease.id, depositAmount: Number(lease.depositAmount), utilityDepositAmount: Number(lease.utilityDepositAmount), renovationDepositAmount: Number(lease.renovationDepositAmount), utilitiesPaidBy: lease.utilitiesPaidBy, premises: lease.unit.asset.assetType === 'BUILDING', intendedUse: lease.intendedUse, tenantActivity: lease.tenantActivity },
        } };
      }
    }
    if (input.engagementId) {
      const engagement = await this.prisma.assetEngagement.findUnique({ where: { id: input.engagementId }, select: { id: true, akad: true, terms: true, startDate: true, endDate: true, ownerOrganisationId: true, pdpOrganisationId: true, legalApprovedAt: true, shariahApprovedAt: true, asset: { select: { name: true, titleReference: true } } } });
      if (engagement) {
        const organisations = await this.prisma.organisation.findMany({ where: { id: { in: [engagement.ownerOrganisationId, engagement.pdpOrganisationId] } }, select: { id: true, name: true } });
        const nameOf = (id: string) => organisations.find((organisation) => organisation.id === id)?.name ?? id;
        const [ownerDefined, pdpDefined] = definedNames(engagement.akad, true);
        const ijarah = engagement.akad === 'IJARAH';
        const parties: AgreementParty[] = [
          { name: nameOf(engagement.ownerOrganisationId), ...(await details(engagement.ownerOrganisationId, nameOf(engagement.ownerOrganisationId))), defined: ownerDefined, description: ijarah ? 'as the lessor' : 'as the asset owner and partner' },
          { name: nameOf(engagement.pdpOrganisationId), ...(await details(engagement.pdpOrganisationId, nameOf(engagement.pdpOrganisationId))), defined: pdpDefined, description: ijarah ? 'as the lessee' : 'as the managing partner' },
        ];
        const approved = [engagement.legalApprovedAt, engagement.shariahApprovedAt].filter((item): item is Date => Boolean(item)).sort((x, y) => y.getTime() - x.getTime())[0];
        return { parties, deal: {
          engagementId: engagement.id, akad: engagement.akad, terms: engagement.terms as PartnershipDeal['terms'],
          startDate: engagement.startDate.toISOString().slice(0, 10), endDate: engagement.endDate.toISOString().slice(0, 10),
          assetName: `${engagement.asset.name}${engagement.asset.titleReference ? `, ${engagement.asset.titleReference}` : ''}`,
          approvedOn: approved ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'long', year: 'numeric' }).format(approved) : null,
        } };
      }
    }
    const [first, second] = definedNames(input.contractType, false);
    const names = partiesFromWizard(input.contractType, input.wizardData);
    return { parties: names.map((party, index) => ({ name: party.name, registration: '[company number]', address: '[registered address]', defined: index === 0 ? first : second, description: `as ${(index === 0 ? first : second).replace(/^the /, '')}` })), deal: null };
  }

  private checkCompliance(type: AgreementType, data: Record<string, unknown>) { const checks: Array<{ key: string; label: string; pass: boolean; severity: string }> = []; const present = (key: string) => { const value = data[key]; return value !== undefined && value !== null && String(value).trim() !== ''; }; if (type === 'IJARAH') checks.push({ key: 'ownershipMaintained', label: 'Ownership maintained', pass: present('ownershipMaintained'), severity: 'HIGH' }, { key: 'assetDescription', label: 'Asset identified', pass: present('assetDescription'), severity: 'HIGH' }, { key: 'rentalAmount', label: 'Rental defined', pass: present('rentalAmount'), severity: 'HIGH' }); if (type === 'MUSHARAKAH') checks.push({ key: 'profitSharing', label: 'Profit sharing defined', pass: present('profitSharing'), severity: 'HIGH' }, { key: 'lossAllocation', label: 'Loss allocated according to capital', pass: present('lossAllocation'), severity: 'HIGH' }); if (type === 'MUDARABAH') checks.push({ key: 'guaranteedReturn', label: 'No fixed guaranteed return', pass: !present('guaranteedReturn') || String(data.guaranteedReturn).toLowerCase().includes('no'), severity: 'HIGH' }); if (type === 'WAKALAH') checks.push({ key: 'agencyScope', label: 'Agency scope defined', pass: present('agencyScope'), severity: 'HIGH' }, { key: 'agencyFee', label: 'Agency fee defined', pass: present('agencyFee'), severity: 'MEDIUM' }); const failures = checks.filter((check) => !check.pass); return { status: failures.some((check) => check.severity === 'HIGH') ? 'REQUIRES_REVIEW' : failures.length ? 'WARNING' : 'PASS', checks, failures }; }

  private variables(data: Record<string, unknown>) { return Object.fromEntries(Object.entries({ LESSOR_NAME: data.lessorName, LESSEE_NAME: data.lesseeName, ASSET_DESCRIPTION: data.assetDescription, CAPITAL_AMOUNT: data.capitalAmount, PROFIT_RATIO: data.profitSharing, PROJECT_NAME: data.projectName }).map(([key, value]) => [`{{${key}}}`, value == null ? `[${key}]` : String(value)])); }
  private value(data: Record<string, unknown>, key: string) { const value = data[key]; return value == null ? '' : Array.isArray(value) ? value.join(', ') : String(value); }
  private newContractNumber() { return `HOF-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${randomUUID().slice(0, 8).toUpperCase()}`; }

  /** Tells the people of one party who can act on an agreement (drafters, owners, managers). */
  private async notifyOrganisation(organisationId: string, countryNodeId: string, contractId: string, key: string, title: string, message: string) {
    if (!this.notifications) return;
    const roles = ['Asset_Owner', 'Asset_Manager', 'Project_Sponsor', 'Project_Manager', 'Organization_Admin'] as PrismaUserRole[];
    const people = await this.prisma.userRoleAssignment.findMany({ where: { organisationId, countryNodeId, isActive: true, role: { in: roles } }, select: { userId: true } });
    await Promise.all([...new Set(people.map((person) => person.userId))].map((userId) => this.notifications!.enqueue({ recipientUserId: userId, organisationId, countryNodeId, type: 'AGREEMENT', title, message, resourceType: 'Contract', resourceId: contractId, dedupeKey: `agreement:${contractId}:${key}:${userId}` }).catch(() => undefined)));
  }
  private scope(actor: AuthenticatedUser) { return { organisationId: actor.organisationId, countryNodeId: actor.countryNodeId }; }
  private async auditRecord(actor: AuthenticatedUser, action: string, resourceId: string, metadata: Record<string, unknown>) { await this.audit.recordActor(actor, { action, resourceType: 'Contract', resourceId, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata }); }
  private async docx(layout: Parameters<typeof drawAgreement>[1]) {
    const centred = (value: string, bold = false, size = 24) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: value, bold, size, font: 'Times New Roman' })] });
    const plain = (value: string, bold = false) => new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text: value, bold, font: 'Times New Roman', size: 22 })] });
    const front = layout.front;
    const cover = front ? [
      new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'PRIVATE AND CONFIDENTIAL', size: 16, color: '666666' })] }),
      centred(`DATED THIS ${layout.dated ? layout.dated.toUpperCase() : '______ DAY OF ________________ 20____'}`, true),
      centred('BETWEEN'),
      ...front.parties.flatMap((party, index) => [...(index ? [centred('AND')] : []), centred(party.name.toUpperCase(), true, 36), centred(`(Company No.: ${party.registration})`), centred(`(${party.description})`)]),
      centred(front.title.toUpperCase(), true, 44),
      centred(front.coverLine ?? `"${front.projectName.toUpperCase()}" PROJECT`, true, 22),
      centred(`Document No. ${layout.contractNumber} | Version ${layout.version} | ${layout.status}`, false, 16),
      new Paragraph({ children: [new PageBreak()] }),
      plain('THIS AGREEMENT is made on the date stated on the first page.'),
      plain('BETWEEN:', true),
      ...front.parties.map((party, index) => plain(`(${index + 1}) ${party.name.toUpperCase()} (Company No.: ${party.registration}) of ${party.address} ("${party.defined.replace(/^the /, '').replace(/^./, (c) => c.toUpperCase())}")${index < front.parties.length - 1 ? '; and' : '.'}`)),
      plain('(each a "Party" and together the "Parties")'),
      plain('WHEREAS:', true),
      ...front.recitals.map((recital, index) => plain(`(${String.fromCharCode(65 + index)}) ${recital}`)),
      plain('NOW IT IS AGREED as follows:', true),
    ] : [centred(layout.title, true, 36), centred(`Document No. ${layout.contractNumber} | Status: ${layout.status}`, false, 18)];
    const body = layout.sections.flatMap((section) => [
      ...(section.number.startsWith('Schedule') ? [new Paragraph({ children: [new PageBreak()] }), centred(`${section.number.toUpperCase()}: ${section.title.toUpperCase()}`, true)] : [plain(`${section.number}.  ${section.title.toUpperCase()}`, true)]),
      ...section.paragraphs.map((paragraph) => plain(paragraph)),
    ]);
    const execution = front ? [
      new Paragraph({ children: [new PageBreak()] }),
      plain('IN WITNESS WHEREOF the Parties have signed this Agreement on the date stated on the first page.'),
      ...layout.execution.flatMap((block) => [
        plain(`SIGNED for and on behalf of ${block.name.toUpperCase()} (Company No.: ${block.registration}), as ${block.defined}`, true),
        // Signed on paper: signature, name, NRIC, date and company stamp for the party, then the witness.
        ...(block.signed ? [plain(block.signed)] : [['Signature', ''], ['Name', block.signatory?.name], ['Designation', block.signatory?.designation], ['NRIC / Passport No.', ''], ['Date', ''], ['Company stamp', '']].map(([label, value]) => plain(`${label}: ${value || '________________________________'}`)).concat([plain('In the presence of (witness):', true), ...['Witness signature', 'Name', 'NRIC / Passport No.'].map((label) => plain(`${label}: ________________________________`))])),
      ]),
    ] : [];
    return Packer.toBuffer(new Document({ sections: [{ children: [...cover, ...body, ...execution] }] }));
  }

  private pdf(layout: Parameters<typeof drawAgreement>[1], reference?: string) {
    return new Promise<Buffer>((resolve, reject) => {
      const document = new PDFDocument({ size: 'A4', margin: 64, bufferPages: true, info: { Title: `${layout.title} ${layout.contractNumber}`, Author: 'Wealth Pooling' } });
      const chunks: Buffer[] = [];
      document.on('data', (chunk) => chunks.push(chunk));
      document.on('end', () => resolve(Buffer.concat(chunks)));
      document.on('error', reject);
      drawAgreement(document, layout);
      // Marked DRAFT until Legal and Shariah approve it; the approved text is the one printed and signed.
      drawFooters(document, reference ? `${layout.contractNumber}  |  ${reference}` : layout.contractNumber, layout.status === 'Executed' || layout.status === 'Approved' ? undefined : 'DRAFT');
      document.end();
    });
  }
}
