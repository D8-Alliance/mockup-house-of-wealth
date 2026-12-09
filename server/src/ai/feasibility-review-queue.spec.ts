import { AiService } from './ai.service';
import { AuthenticatedUser } from '../auth/identity.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));
jest.mock('../membership/membership.service', () => ({ MembershipService: class {} }));
jest.mock('./contract-clause-retriever.service', () => ({ ContractClauseRetriever: class {} }));
jest.mock('./rag-embedding.service', () => ({ RAG_EMBEDDING_DIMENSIONS: 768, RagEmbeddingService: class {} }));

// SIT 2 G: reviewers saw "Nothing is waiting for you" while a project waited for their stage and evidence for their check.
const risk: AuthenticatedUser = { userId: 'USR-RISK', idpSubjectId: 'USR-RISK', email: 'risk@example.test', name: 'Risk', role: 'Risk Officer', countryNodeId: 'CN-MYS', organisationId: 'ORG-PLATFORM', assignedRoles: ['Risk Officer'] };
const sponsor: AuthenticatedUser = { ...risk, userId: 'USR-SP', idpSubjectId: 'USR-SP', role: 'Project Sponsor', assignedRoles: ['Project Sponsor'], organisationId: 'ORG-A' };

function queueSetup(runs: Array<{ projectId: string; reviewStage: string; reviewHistory?: unknown[] }>) {
  const projects = runs.map((run, index) => ({ projectId: run.projectId, projectCode: `PRJ-${index + 1}`, projectName: `Project ${index + 1}`, status: 'DUE_DILIGENCE' }));
  const prisma = {
    project: { findMany: jest.fn(async () => projects) },
    projectFeasibilityRevision: { findMany: jest.fn(async () => runs.map((run, index) => ({ projectId: run.projectId, aiRun: { id: `RUN-${index + 1}`, reviewStage: run.reviewStage, reviewHistory: run.reviewHistory ?? [], createdAt: new Date('2026-12-01T00:00:00Z') } }))) },
    projectEvidenceRequirement: { findMany: jest.fn(async () => [{ projectId: runs[0].projectId, evidenceType: 'FINANCIAL_MODEL', status: 'AI_PRECHECKED', uploadedDocument: { id: 'DOC-1', fileName: '01_Model_Kewangan.pdf' } }]) },
  };
  return { prisma, service: new AiService(prisma as never, { recordActor: jest.fn() } as never, {} as never, {} as never, {} as never, {} as never) };
}

describe('AiService.feasibilityReviewQueue', () => {
  it('lists the projects at the stage the role decides, and evidence to verify, outside the reviewer\'s organisation', async () => {
    const { service, prisma } = queueSetup([
      { projectId: 'P1', reviewStage: 'RISK_REVIEW' },
      { projectId: 'P2', reviewStage: 'FINANCE_REVIEW' },
      // Risk already asked for changes here: it waits for the sponsor.
      { projectId: 'P3', reviewStage: 'RISK_REVIEW', reviewHistory: [{ stage: 'RISK_REVIEW', reviewerId: 'USR-OTHER', decision: 'REQUEST_CHANGES' }] },
    ]);
    const queue = await service.feasibilityReviewQueue(risk);
    expect(queue.reviews.map((item) => [item.projectId, item.stage, item.stageLabel])).toEqual([['P1', 'RISK_REVIEW', 'risk review']]);
    expect(queue.evidence).toEqual([expect.objectContaining({ projectId: 'P1', items: [expect.objectContaining({ documentId: 'DOC-1', fileName: '01_Model_Kewangan.pdf' })] })]);
    expect(prisma.project.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ countryNodeId: 'CN-MYS', organisationId: { not: 'ORG-PLATFORM' } }) }));
  });

  it('skips a stage the reviewer cannot take because they decided another one', async () => {
    const { service } = queueSetup([{ projectId: 'P1', reviewStage: 'RISK_REVIEW', reviewHistory: [{ stage: 'FINANCE_REVIEW', reviewerId: 'USR-RISK' }] }]);
    expect((await service.feasibilityReviewQueue(risk)).reviews).toEqual([]);
  });

  it('is empty for a role that neither reviews nor verifies', async () => {
    const { service, prisma } = queueSetup([{ projectId: 'P1', reviewStage: 'RISK_REVIEW' }]);
    expect(await service.feasibilityReviewQueue(sponsor)).toEqual({ reviews: [], evidence: [] });
    expect(prisma.project.findMany).not.toHaveBeenCalled();
  });
});

describe('notifications when a feasibility stage is decided', () => {
  function reviewSetup(stage: string) {
    const state = { stage, history: [] as unknown[] };
    const run = { id: 'RUN-1', input: { projectId: 'P1' }, reviewStage: stage, reviewHistory: [] };
    const tx = {
      $queryRaw: jest.fn(async () => []),
      projectFeasibilityRevision: { findUnique: jest.fn(async () => ({ id: 'REV-1' })), findFirst: jest.fn(async () => ({ id: 'REV-1' })) },
      projectApproval: { findFirst: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 0 })), create: jest.fn(async () => ({})) },
      aiRun: {
        findUniqueOrThrow: jest.fn(async () => ({ reviewStage: state.stage, reviewHistory: state.history })),
        update: jest.fn(async ({ data }: { data: { reviewStage: string; reviewHistory: unknown[] } }) => { state.stage = data.reviewStage; state.history = data.reviewHistory; return { ...run, ...data }; }),
      },
      project: { update: jest.fn(async () => ({})) },
    };
    const prisma = {
      project: { findUnique: jest.fn(async () => ({ projectId: 'P1', projectName: 'Ladang Durian', projectSponsorId: 'USR-SP', organisationId: 'ORG-A', countryNodeId: 'CN-MYS', status: 'DUE_DILIGENCE' })) },
      aiRun: { findFirst: jest.fn(async ({ where }: { where: { status?: string } }) => (where.status === 'RUNNING' ? null : { ...run, reviewStage: state.stage })) },
      projectEvidenceRequirement: { count: jest.fn(async () => 4) },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const notifications = { notifyRoles: jest.fn(async () => undefined), notifyUsers: jest.fn(async () => undefined) };
    const service = new AiService(prisma as never, { recordActor: jest.fn() } as never, {} as never, {} as never, {} as never, {} as never, undefined, undefined, undefined, notifications as never);
    return { service, notifications, prisma };
  }

  it('tells the next stage\'s reviewers, and on sending to review the evidence verifiers', async () => {
    const { service, notifications } = reviewSetup('DRAFT');
    await service.reviewProjectFeasibility(sponsor, 'P1', 'RUN-1', { reviewStage: 'FINANCE_REVIEW', decision: 'ACCEPTED', comment: 'Ready for review' });
    expect(notifications.notifyRoles).toHaveBeenCalledWith(['Finance_Officer', 'Country_Admin'], { countryNodeId: 'CN-MYS' }, expect.objectContaining({ title: 'Project review to decide', resourceType: 'ProjectFeasibility', resourceId: 'P1', message: expect.stringContaining('finance review') }), 'USR-SP');
    expect(notifications.notifyRoles).toHaveBeenCalledWith(['Finance_Officer', 'Risk_Officer', 'Compliance_Officer', 'Country_Admin'], { countryNodeId: 'CN-MYS' }, expect.objectContaining({ title: 'Project evidence to verify', resourceType: 'ProjectEvidence', message: expect.stringContaining('4 evidence file(s)') }), 'USR-SP');
  });

  it('refuses a decision while an AI analysis of the project is still running', async () => {
    const { service, notifications, prisma } = reviewSetup('INVESTMENT_COMMITTEE_REVIEW');
    prisma.aiRun.findFirst.mockImplementation(async ({ where }: { where: { status?: string } }) => (where.status === 'RUNNING' ? { featureKey: 'project_evidence_verification', createdAt: new Date('2026-12-09T03:00:00Z') } : { id: 'RUN-1', input: { projectId: 'P1' }, reviewStage: 'INVESTMENT_COMMITTEE_REVIEW', reviewHistory: [] }) as never);
    const committee: AuthenticatedUser = { ...risk, userId: 'USR-SC', role: 'Shariah Committee', assignedRoles: ['Shariah Committee'] };
    await expect(service.reviewProjectFeasibility(committee, 'P1', 'RUN-1', { reviewStage: 'INVESTMENT_COMMITTEE_REVIEW', decision: 'ACCEPTED', comment: 'Approve' })).rejects.toThrow('still running');
    expect(notifications.notifyUsers).not.toHaveBeenCalled();
  });

  it('returns a request for changes to the sponsor', async () => {
    const { service, notifications } = reviewSetup('RISK_REVIEW');
    await service.reviewProjectFeasibility(risk, 'P1', 'RUN-1', { reviewStage: 'RISK_REVIEW', decision: 'REQUEST_CHANGES', comment: 'Stress test missing' });
    expect(notifications.notifyRoles).not.toHaveBeenCalled();
    expect(notifications.notifyUsers).toHaveBeenCalledWith(['USR-SP'], expect.objectContaining({ title: 'Project review decision', message: expect.stringContaining('risk review decision recorded (changes requested)') }));
  });
});
