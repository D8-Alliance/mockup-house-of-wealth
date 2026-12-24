import { ConflictException } from '@nestjs/common';
import { AiService } from './ai.service';
import { AuthenticatedUser } from '../auth/identity.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));
jest.mock('../membership/membership.service', () => ({ MembershipService: class {} }));
jest.mock('./contract-clause-retriever.service', () => ({ ContractClauseRetriever: class {} }));
jest.mock('./rag-embedding.service', () => ({ RAG_EMBEDDING_DIMENSIONS: 768, RagEmbeddingService: class {} }));

// The project belongs to ORG-A; reviewers come from the platform's own organisation.
const committee: AuthenticatedUser = { userId: 'USR-SC', idpSubjectId: 'USR-SC', email: 'sc@example.test', name: 'Committee', role: 'Shariah Committee', countryNodeId: 'CN-MYS', organisationId: 'ORG-PLATFORM', assignedRoles: ['Shariah Committee'] };
const finance: AuthenticatedUser = { ...committee, userId: 'USR-FIN', idpSubjectId: 'USR-FIN', role: 'Finance Officer', assignedRoles: ['Finance Officer'] };
const countryAdmin: AuthenticatedUser = { ...committee, userId: 'USR-CA', idpSubjectId: 'USR-CA', role: 'Country Admin', assignedRoles: ['Country Admin'] };
const sponsor: AuthenticatedUser = { ...committee, userId: 'USR-SP', idpSubjectId: 'USR-SP', role: 'Project Sponsor', assignedRoles: ['Project Sponsor'], organisationId: 'ORG-A' };
const orgAdmin: AuthenticatedUser = { ...committee, userId: 'USR-OA', idpSubjectId: 'USR-OA', role: 'Organization Admin', assignedRoles: ['Organization Admin'], organisationId: 'ORG-A' };

/** One project with one feasibility run at `stage`; approvals and history live in `state`. */
function setup(stage: string, options: { activeFinal?: boolean; latestRevisionId?: string; projectStatus?: string } = {}) {
  const state = {
    stage,
    history: [] as unknown[],
    approvals: options.activeFinal ? [{ id: 'A0', revisionId: 'REV-1', stage: 'INVESTMENT_COMMITTEE_REVIEW', status: 'APPROVED' }] : [] as Array<{ id: string; revisionId: string; stage: string; status: string }>,
    locks: 0,
  };
  const run = { id: 'RUN-1', input: { projectId: 'P1' }, reviewStage: stage, reviewHistory: [] };
  const tx = {
    $queryRaw: jest.fn(async () => { state.locks += 1; return []; }),
    projectFeasibilityRevision: {
      findUnique: jest.fn(async () => ({ id: 'REV-1' })),
      findFirst: jest.fn(async () => ({ id: options.latestRevisionId ?? 'REV-1' })),
    },
    projectApproval: {
      findFirst: jest.fn(async ({ where }: { where: { stage: string } }) => state.approvals.find((item) => item.stage === where.stage && item.status !== 'SUPERSEDED') ?? null),
      updateMany: jest.fn(async ({ where }: { where: { stage: string } }) => { state.approvals.filter((item) => item.stage === where.stage && item.status !== 'SUPERSEDED').forEach((item) => { item.status = 'SUPERSEDED'; }); return { count: 1 }; }),
      create: jest.fn(async ({ data }: { data: { stage: string; status: string } }) => { state.approvals.push({ id: `A${state.approvals.length + 1}`, revisionId: 'REV-1', ...data }); return {}; }),
    },
    aiRun: {
      findUniqueOrThrow: jest.fn(async () => ({ reviewStage: state.stage, reviewHistory: state.history })),
      update: jest.fn(async ({ data }: { data: { reviewStage: string; reviewHistory: unknown[] } }) => { state.stage = data.reviewStage; state.history = data.reviewHistory; return { ...run, ...data }; }),
    },
    project: { update: jest.fn(async () => ({})) },
  };
  const prisma = {
    project: { findUnique: jest.fn(async () => ({ projectId: 'P1', organisationId: 'ORG-A', countryNodeId: 'CN-MYS', status: options.projectStatus ?? 'DUE_DILIGENCE' })) },
    aiRun: { findFirst: jest.fn(async ({ where }: { where: { status?: string } }) => (where.status === 'RUNNING' ? null : { ...run, reviewStage: state.stage })) },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const service = new AiService(prisma as never, { recordActor: jest.fn() } as never, { planFor: jest.fn(async () => ({ freeFeasibilityReruns: 0 })) } as never, {} as never, {} as never, {} as never);
  return { service, state, tx };
}

describe('AiService.reviewProjectFeasibility', () => {
  it('lets the Investment Committee decide the project, once, under the project lock', async () => {
    const { service, state, tx } = setup('INVESTMENT_COMMITTEE_REVIEW');
    await service.reviewProjectFeasibility(committee, 'P1', 'RUN-1', { reviewStage: 'INVESTMENT_COMMITTEE_REVIEW', decision: 'ACCEPTED', comment: 'Approved by committee' });
    expect(state.locks).toBe(1);
    // It is the last stage: the analysis stays there and the project is approved.
    expect(state.stage).toBe('INVESTMENT_COMMITTEE_REVIEW');
    expect(state.approvals.filter((item) => item.status !== 'SUPERSEDED')).toHaveLength(1);
    expect(tx.project.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'APPROVED' } }));
  });

  it('refuses a second Investment Committee decision on the same revision', async () => {
    const { service, tx } = setup('INVESTMENT_COMMITTEE_REVIEW', { activeFinal: true });
    await expect(service.reviewProjectFeasibility(committee, 'P1', 'RUN-1', { reviewStage: 'INVESTMENT_COMMITTEE_REVIEW', decision: 'REJECTED', comment: 'Changed my mind' })).rejects.toThrow(/Investment Committee decision is already recorded/);
    expect(tx.projectApproval.create).not.toHaveBeenCalled();
    expect(tx.project.update).not.toHaveBeenCalled();
  });

  it('replaces an earlier decision at the same stage instead of keeping both active', async () => {
    const { service, state } = setup('FINANCE_REVIEW');
    await service.reviewProjectFeasibility(finance, 'P1', 'RUN-1', { reviewStage: 'FINANCE_REVIEW', decision: 'REQUEST_CHANGES', comment: 'Need cashflow' });
    await service.reviewProjectFeasibility(finance, 'P1', 'RUN-1', { reviewStage: 'RISK_REVIEW', decision: 'ACCEPTED', comment: 'Cashflow provided' });
    expect(state.approvals.map((item) => item.status)).toEqual(['SUPERSEDED', 'APPROVED']);
    expect(state.history).toHaveLength(2);
    expect(state.stage).toBe('RISK_REVIEW');
  });

  it('rejects a review when the stage moved on after it was validated', async () => {
    const { service, state, tx } = setup('FINANCE_REVIEW');
    tx.aiRun.findUniqueOrThrow.mockImplementationOnce(async () => ({ reviewStage: 'RISK_REVIEW', reviewHistory: state.history }));
    await expect(service.reviewProjectFeasibility(finance, 'P1', 'RUN-1', { reviewStage: 'RISK_REVIEW', decision: 'ACCEPTED', comment: 'Late click' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.projectApproval.create).not.toHaveBeenCalled();
  });

  it('sends the analysis to Finance only once the project itself is submitted', async () => {
    const draft = setup('DRAFT', { projectStatus: 'DRAFT' });
    await expect(draft.service.reviewProjectFeasibility(sponsor, 'P1', 'RUN-1', { reviewStage: 'FINANCE_REVIEW', decision: 'ACCEPTED', comment: 'Ready' })).rejects.toThrow(/Submit the project for review first/);
    expect(draft.tx.projectApproval.create).not.toHaveBeenCalled();
    const submitted = setup('DRAFT', { projectStatus: 'DUE_DILIGENCE' });
    await submitted.service.reviewProjectFeasibility(sponsor, 'P1', 'RUN-1', { reviewStage: 'FINANCE_REVIEW', decision: 'ACCEPTED', comment: 'Ready' });
    expect(submitted.state.stage).toBe('FINANCE_REVIEW');
  });

  it.each(['FINANCE_REVIEW', 'RISK_REVIEW', 'COMPLIANCE_REVIEW', 'SHARIAH_REVIEW'])('does not let the sponsor organisation admin decide %s', async (stage) => {
    const { service, tx } = setup(stage);
    await expect(service.reviewProjectFeasibility(orgAdmin, 'P1', 'RUN-1', { reviewStage: stage, decision: 'ACCEPTED', comment: 'Own project' })).rejects.toThrow(/cannot perform this feasibility review stage/);
    expect(tx.projectApproval.create).not.toHaveBeenCalled();
  });

  it('does not let a reviewer from the project\'s own organisation decide a stage', async () => {
    const { service, tx } = setup('FINANCE_REVIEW');
    const ownFinance = { ...finance, organisationId: 'ORG-A' };
    await expect(service.reviewProjectFeasibility(ownFinance, 'P1', 'RUN-1', { reviewStage: 'RISK_REVIEW', decision: 'ACCEPTED', comment: 'Own project' })).rejects.toThrow(/organisation running this project/);
    expect(tx.projectApproval.create).not.toHaveBeenCalled();
  });

  it('lets one person decide only one stage of an analysis', async () => {
    const { service, state, tx } = setup('FINANCE_REVIEW');
    await service.reviewProjectFeasibility(countryAdmin, 'P1', 'RUN-1', { reviewStage: 'RISK_REVIEW', decision: 'ACCEPTED', comment: 'Finance checked' });
    expect(state.stage).toBe('RISK_REVIEW');
    await expect(service.reviewProjectFeasibility(countryAdmin, 'P1', 'RUN-1', { reviewStage: 'COMPLIANCE_REVIEW', decision: 'ACCEPTED', comment: 'Risk too' })).rejects.toThrow(/already decided the finance review stage/);
    expect(tx.projectApproval.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a review of a superseded revision', async () => {
    const { service } = setup('FINANCE_REVIEW', { latestRevisionId: 'REV-2' });
    await expect(service.reviewProjectFeasibility(finance, 'P1', 'RUN-1', { reviewStage: 'RISK_REVIEW', decision: 'ACCEPTED', comment: 'Old run' })).rejects.toThrow(/superseded/);
  });
});

describe('AiService.latestProjectFeasibility', () => {
  const project = { projectId: 'P1', projectCode: 'PRJ-1', projectName: 'Kilang Baja', sector: 'Agro', fundingRequired: 1, status: 'APPROVED', organisationId: 'ORG-A', countryNodeId: 'CN-MYS', proposedShariahContract: 'Musharakah', projectSponsorId: 'USR-SP', description: '', sponsorContribution: 0, documents: [], evidenceRequirements: [] };
  const reviewedRun = { id: 'RUN-REVIEWED', input: { projectId: 'P1' }, status: 'COMPLETED', reviewStage: 'FINAL_DECISION', reviewHistory: [], output: { recommendation: { financialAnalysis: {}, evidenceIntelligence: { scorePercent: 80 }, confidence: {}, riskAnalysis: {}, investmentReadiness: {}, shariahAssessment: {} } } };

  function service(revision: unknown, runs: unknown[] = []) {
    const prisma = {
      project: { findUnique: jest.fn(async () => project) },
      projectFeasibilityRevision: { findFirst: jest.fn(async () => revision), findMany: jest.fn(async () => []) },
      projectLifecycleEvent: { findFirst: jest.fn(async () => null) },
      aiRun: { findMany: jest.fn(async () => runs), findFirst: jest.fn(async () => null) },
    };
    return { prisma, ai: new AiService(prisma as never, { recordActor: jest.fn() } as never, { planFor: jest.fn(async () => ({ freeFeasibilityReruns: 0 })) } as never, {} as never, {} as never, {} as never) };
  }

  it('shows every reviewer the run of the latest revision, not a newer run that failed', async () => {
    // A later analysis that timed out is newer by date but never got a revision.
    const { prisma, ai } = service({ id: 'REV-2', revisionNumber: 2, aiRun: reviewedRun });
    for (const actor of [sponsor, finance, committee]) {
      const latest = await ai.latestProjectFeasibility(actor, 'P1');
      expect(latest).toMatchObject({ id: 'RUN-REVIEWED', reviewStage: 'FINAL_DECISION', revisionId: 'REV-2', revisionNumber: 2 });
    }
    expect(prisma.aiRun.findMany).not.toHaveBeenCalled();
  });

  it('falls back to the latest completed run for analyses made before revisions existed', async () => {
    const { prisma, ai } = service(null, [{ ...reviewedRun, id: 'RUN-OLD', reviewStage: 'RISK_REVIEW' }]);
    const latest = await ai.latestProjectFeasibility(finance, 'P1');
    expect(latest).toMatchObject({ id: 'RUN-OLD', reviewStage: 'RISK_REVIEW' });
    expect(prisma.aiRun.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'COMPLETED' }) }));
  });
});
