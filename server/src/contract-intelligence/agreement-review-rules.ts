import { AuthenticatedUser } from '../auth/identity.service';
import { isWithinTenantScope } from '../tenancy/tenant-scope';

/**
 * Who may move an Islamic finance agreement through drafting, legal review, Shariah review
 * and execution. Kept as data so the chain can later move into the configurable workflow
 * engine (Master Architecture, Phase 3) without changing the callers.
 *
 *   DRAFT ──submit──▶ LEGAL_REVIEW ──legal approves──▶ SHARIAH_REVIEW ──Shariah approves──▶ APPROVED ──signed on paper,
 *                                                                                   copy uploaded, Legal accepts──▶ EXECUTION
 *                          │                                 │
 *                          └──────── CHANGES_REQUESTED ◀─────┘ ──resubmit──▶ LEGAL_REVIEW
 */
export const DRAFTER_ROLES = ['Project Sponsor', 'Project Manager', 'Asset Owner', 'Organization Admin', 'Country Admin', 'Super Admin'] as const;

/**
 * Which akad each drafter may draft. A delivery partner finances a project, and leases assets for
 * it (Ijarah as lessee); an asset owner provides an asset (leased, or contributed as capital).
 * Administrators may draft any type.
 */
export const AGREEMENT_TYPES_BY_ROLE: Readonly<Record<string, readonly string[]>> = {
  'Project Sponsor': ['MUDARABAH', 'MUSHARAKAH', 'WAKALAH', 'SUKUK', 'IJARAH'],
  'Project Manager': ['MUDARABAH', 'MUSHARAKAH', 'WAKALAH', 'SUKUK', 'IJARAH'],
  'Asset Owner': ['IJARAH', 'MUSHARAKAH'],
};

/** Why this role may not draft this type of agreement, or null when allowed. */
export function agreementTypeBlocker(role: string, contractType: string): string | null {
  const allowed = AGREEMENT_TYPES_BY_ROLE[role];
  if (!allowed || allowed.includes(contractType)) return null;
  return `As ${role}, you can draft these agreements: ${allowed.join(', ')}.`;
}
export const LEGAL_ROLES = ['Legal Officer'] as const;
export const SHARIAH_ROLES = ['Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee'] as const;

export type AgreementStatus = 'DRAFT' | 'LEGAL_REVIEW' | 'SHARIAH_REVIEW' | 'APPROVED' | 'CHANGES_REQUESTED' | 'EXECUTION';
export type AgreementAction = 'LEGAL_REVIEW' | 'SHARIAH_REVIEW' | 'APPROVED' | 'CHANGES_REQUESTED' | 'EXECUTION';
/** maker: the drafting organisation; legal / shariah: country-level reviewers outside it. */
export type AgreementStep = 'maker' | 'legal' | 'shariah';

export const AGREEMENT_TRANSITIONS: Record<AgreementStatus, Partial<Record<AgreementAction, { roles: readonly string[]; step: AgreementStep; label: string }>>> = {
  DRAFT: { LEGAL_REVIEW: { roles: DRAFTER_ROLES, step: 'maker', label: 'Submit for legal review' } },
  LEGAL_REVIEW: {
    SHARIAH_REVIEW: { roles: LEGAL_ROLES, step: 'legal', label: 'Legal approved: send to Shariah review' },
    CHANGES_REQUESTED: { roles: LEGAL_ROLES, step: 'legal', label: 'Request changes' },
  },
  SHARIAH_REVIEW: {
    APPROVED: { roles: SHARIAH_ROLES, step: 'shariah', label: 'Shariah approved' },
    CHANGES_REQUESTED: { roles: SHARIAH_ROLES, step: 'shariah', label: 'Request changes' },
  },
  // Executed only when a Legal Officer accepts the copy signed on paper (signedCopyCheckBlocker).
  APPROVED: {},
  CHANGES_REQUESTED: { LEGAL_REVIEW: { roles: DRAFTER_ROLES, step: 'maker', label: 'Resubmit for legal review' } },
  EXECUTION: {},
};

export interface AgreementDecision { approverId: string; status: string; decidedAt: Date | null }
/** A party to an asset partnership agreement (role OWNER or PDP) or a lease agreement (OWNER or TENANT); other agreements have no party roles. */
export interface AgreementParty { role: string | null; organisationId: string | null; consentedVersion: number | null; signedAt: Date | null }
export interface AgreementForReview { status: string; createdBy: string; organisationId: string; countryNodeId: string; approvals: AgreementDecision[]; parties?: AgreementParty[]; latestVersion?: number; /** When the latest version was written. */ latestVersionAt?: Date; /** A signed copy is uploaded and waiting for Legal's check. */ signedCopyPending?: boolean; /** The sides (OWNER, PDP, TENANT) whose signed copy is uploaded and waiting. */ pendingCopySides?: string[] }
export type PartyAction = 'CONSENT' | 'UPLOAD_SIGNED';

const partnershipParties = (agreement: { parties?: AgreementParty[] }) => (agreement.parties ?? []).filter((party) => party.role);
/** The actor's side of a partnership agreement, if their organisation is a party. */
export function partyOf(actor: AuthenticatedUser, agreement: { parties?: AgreementParty[] }): AgreementParty | undefined {
  return partnershipParties(agreement).find((party) => party.organisationId === actor.organisationId);
}
/** Both sides agreed to the latest version. */
export function bothConsented(agreement: { parties?: AgreementParty[]; latestVersion?: number; /** When the latest version was written. */ latestVersionAt?: Date }): boolean {
  const parties = partnershipParties(agreement);
  return parties.length > 0 && parties.every((party) => party.consentedVersion === (agreement.latestVersion ?? 1));
}

const isReviewer = (role: string) => (LEGAL_ROLES as readonly string[]).includes(role) || (SHARIAH_ROLES as readonly string[]).includes(role);

/**
 * Reviewers work for the whole country (they rarely sit in the drafting organisation), but an
 * unsubmitted draft stays private to its organisation. Everyone else needs the organisation too.
 */
export function canSeeAgreement(actor: AuthenticatedUser, agreement: Pick<AgreementForReview, 'organisationId' | 'countryNodeId' | 'status' | 'parties'>): boolean {
  if (isWithinTenantScope(actor, agreement)) return true;
  // Both sides of a partnership see its one agreement, whoever drafted it.
  if (partyOf(actor, agreement) && actor.countryNodeId === agreement.countryNodeId) return true;
  return isReviewer(actor.role) && actor.countryNodeId === agreement.countryNodeId && agreement.status !== 'DRAFT';
}

export const isAgreementReviewer = isReviewer;

/** Decisions since the latest submission to legal review: the current review round. */
export function currentRound(approvals: AgreementDecision[]): AgreementDecision[] {
  const ordered = [...approvals].sort((a, b) => (a.decidedAt?.getTime() ?? 0) - (b.decidedAt?.getTime() ?? 0));
  const start = ordered.map((decision) => decision.status).lastIndexOf('LEGAL_REVIEW');
  return start < 0 ? [] : ordered.slice(start);
}

/**
 * Why the actor may not take this action, or null when allowed. Covers role, scope and
 * segregation of duties: one person never both drafts and reviews, never gives both the
 * legal and the Shariah approval, and never executes an agreement they reviewed.
 */
export function reviewBlocker(actor: AuthenticatedUser, agreement: AgreementForReview, action: AgreementAction): string | null {
  const transition = AGREEMENT_TRANSITIONS[agreement.status as AgreementStatus]?.[action];
  if (!transition) return `An agreement in ${agreement.status} cannot move to ${action}.`;
  if (!transition.roles.includes(actor.role)) return `Your role (${actor.role}) cannot take this step.`;
  const party = partyOf(actor, agreement);
  const partnership = partnershipParties(agreement).length > 0;
  const inScope = transition.step === 'maker' ? isWithinTenantScope(actor, agreement) || (Boolean(party) && actor.countryNodeId === agreement.countryNodeId) : actor.countryNodeId === agreement.countryNodeId;
  if (!inScope) return 'This agreement is outside your scope.';
  if (transition.step !== 'maker' && party) return 'You belong to one of the parties, so a reviewer from outside both must decide.';
  // After changes are requested, a partnership agreement goes back only as a new version, not the one sent back.
  if (partnership && action === 'LEGAL_REVIEW' && agreement.status === 'CHANGES_REQUESTED') {
    const requested = [...agreement.approvals].filter((decision) => decision.status === 'CHANGES_REQUESTED').map((decision) => decision.decidedAt?.getTime() ?? 0).sort((a, b) => b - a)[0] ?? 0;
    if (!agreement.latestVersionAt || agreement.latestVersionAt.getTime() <= requested) return 'Changes were requested: either side drafts a revision from the partnership page first, then both agree to it.';
  }
  if (partnership && action === 'LEGAL_REVIEW' && !bothConsented(agreement)) return `Both parties must agree to version ${agreement.latestVersion ?? 1} before it goes to legal review.`;
  const round = currentRound(agreement.approvals);
  const submitter = round[0]?.approverId;
  const legalDecider = round.find((decision) => decision.status === 'SHARIAH_REVIEW')?.approverId;
  if (transition.step !== 'maker' && (actor.userId === agreement.createdBy || actor.userId === submitter)) return 'You drafted or submitted this agreement, so another person must review it.';
  if (transition.step === 'shariah' && actor.userId === legalDecider) return 'You gave the legal approval, so another person must give the Shariah decision.';
  return null;
}

/** Whether the actor acts for their side of a partnership or lease agreement. */
function actsForParty(actor: AuthenticatedUser, party: AgreementParty | undefined): party is AgreementParty {
  // A company renting space may act through its Corporate Investor account too (src/leasing TENANT_ROLES).
  const signsForTenant = party?.role === 'TENANT' && actor.role === 'Corporate Investor';
  return Boolean(party) && ((DRAFTER_ROLES as readonly string[]).includes(actor.role) || signsForTenant);
}

/** The sides of an agreement with parties that have not uploaded their signed copy yet; empty when every side has. */
export function sidesStillToUpload(agreement: AgreementForReview): string[] {
  const uploaded = new Set(agreement.pendingCopySides ?? []);
  return partnershipParties(agreement).map((party) => party.role!).filter((role) => !uploaded.has(role));
}

/** Legal checks only once every side has uploaded its signed copy (or, without parties, the one copy is uploaded). */
export function signedCopiesComplete(agreement: AgreementForReview): boolean {
  return partnershipParties(agreement).length ? sidesStillToUpload(agreement).length === 0 : Boolean(agreement.signedCopyPending);
}

/**
 * Why the actor may not upload the paper-signed copy of this agreement, or null when allowed. Agreements are
 * signed on paper: once approved, it is printed and signed, and each side uploads its scan of the signed document
 * (without parties, the drafting organisation uploads it); a Legal Officer checks them once every side has.
 */
export function signedCopyUploadBlocker(actor: AuthenticatedUser, agreement: AgreementForReview): string | null {
  if (agreement.status !== 'APPROVED') return 'Only an agreement approved by Legal and Shariah is signed.';
  if (partnershipParties(agreement).length) {
    const party = partyOf(actor, agreement);
    if (!actsForParty(actor, party)) return 'Only the parties to this agreement upload its signed copy.';
    if ((agreement.pendingCopySides ?? []).includes(party.role!)) return signedCopiesComplete(agreement) ? 'Every side uploaded its signed copy; it is waiting for Legal to check it.' : 'Your side uploaded its signed copy. It waits for the other side to upload theirs.';
    return null;
  }
  if (agreement.signedCopyPending) return 'A signed copy is already waiting for Legal to check it.';
  if (!(DRAFTER_ROLES as readonly string[]).includes(actor.role) || !isWithinTenantScope(actor, agreement)) return 'Only the drafting organisation uploads the signed copy of this agreement.';
  return null;
}

/**
 * Why the actor may not check an uploaded signed copy, or null when allowed: a Legal Officer of the country, from
 * neither party, who neither drafted the agreement nor uploaded the copy.
 */
export function signedCopyCheckBlocker(actor: AuthenticatedUser, agreement: AgreementForReview, uploadedBy: string | string[]): string | null {
  if (!(LEGAL_ROLES as readonly string[]).includes(actor.role)) return 'A Legal Officer checks the signed copy.';
  if (actor.countryNodeId !== agreement.countryNodeId) return 'This agreement is outside your scope.';
  if (partyOf(actor, agreement) || isWithinTenantScope(actor, agreement)) return 'You belong to one of the parties, so a Legal Officer from outside both must check it.';
  if ([uploadedBy].flat().includes(actor.userId) || actor.userId === agreement.createdBy) return 'You drafted the agreement or uploaded a signed copy, so another Legal Officer must check it.';
  if (!signedCopiesComplete(agreement)) return 'Legal checks the signed copies once every side has uploaded its copy.';
  return null;
}

/** What the actor's side can do now: agree to the latest draft, or, once approved, upload the copy signed on paper. */
export function partyActions(actor: AuthenticatedUser, agreement: AgreementForReview): Array<{ action: PartyAction; label: string }> {
  if (agreement.status === 'APPROVED') return signedCopyUploadBlocker(actor, agreement) ? [] : [{ action: 'UPLOAD_SIGNED', label: 'Sign on paper and upload the signed copy' }];
  const party = partyOf(actor, agreement);
  if (!actsForParty(actor, party)) return [];
  const version = agreement.latestVersion ?? 1;
  if ((agreement.status === 'DRAFT' || agreement.status === 'CHANGES_REQUESTED') && party.consentedVersion !== version) return [{ action: 'CONSENT', label: `Agree to version ${version}` }];
  return [];
}

/** The actions the actor can take now, for the review screen's buttons. */
export function availableActions(actor: AuthenticatedUser, agreement: AgreementForReview): Array<{ action: AgreementAction; label: string }> {
  const transitions = AGREEMENT_TRANSITIONS[agreement.status as AgreementStatus] ?? {};
  return (Object.entries(transitions) as Array<[AgreementAction, { label: string }]>)
    .filter(([action]) => reviewBlocker(actor, agreement, action) === null)
    .map(([action, transition]) => ({ action, label: transition.label }));
}

/**
 * What drafting a project's agreement again does, given the status of its latest agreement of that type:
 * NEW (none yet), REVISE (a draft or one sent back: add a version), WAIT (in review: refused until decided)
 * or AMEND (approved or signed: only a separate amendment may change it).
 */
export type ProjectAgreementStep = 'NEW' | 'REVISE' | 'WAIT' | 'AMEND';

export function projectAgreementStep(status: string | null | undefined): ProjectAgreementStep {
  if (!status) return 'NEW';
  if (status === 'DRAFT' || status === 'CHANGES_REQUESTED') return 'REVISE';
  if (status === 'LEGAL_REVIEW' || status === 'SHARIAH_REVIEW') return 'WAIT';
  if (status === 'APPROVED' || status === 'EXECUTION') return 'AMEND';
  return 'NEW';
}
