import { ConflictException } from '@nestjs/common';
import { AiService } from './ai.service';
import { AuthenticatedUser } from '../auth/identity.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));
jest.mock('../membership/membership.service', () => ({ MembershipService: class {} }));
jest.mock('./contract-clause-retriever.service', () => ({ ContractClauseRetriever: class {} }));
jest.mock('./rag-embedding.service', () => ({ RAG_EMBEDDING_DIMENSIONS: 768, RagEmbeddingService: class {} }));

// SIT 1 E: an analysis started before the Investment Committee approved, finished after it, and replaced the approved
// revision; the project stayed APPROVED but "Launch pool" was refused.
const sponsor: AuthenticatedUser = { userId: 'USR-SP', idpSubjectId: 'USR-SP', email: 'sp@example.test', name: 'Sponsor', role: 'Project Sponsor', countryNodeId: 'CN-MYS', organisationId: 'ORG-A', assignedRoles: ['Project Sponsor'] };

function setup(statusWhenSaving: string) {
  const project = { projectId: 'P1', projectCode: 'PRJ-1', projectName: 'Durian', description: '', sector: 'Agriculture', organisationId: 'ORG-A', countryNodeId: 'CN-MYS', projectSponsorId: 'USR-SP', status: 'DUE_DILIGENCE', totalProjectCost: 1, sponsorContribution: 0, fundingRequired: 1, proposedShariahContract: 'Musharakah', documents: [], evidenceRequirements: [], milestones: [] };
  const tx = {
    $queryRaw: jest.fn(async () => []),
    project: { findUniqueOrThrow: jest.fn(async () => ({ status: statusWhenSaving })) },
    projectFeasibilityRevision: { findFirst: jest.fn(async () => ({ id: 'REV-1', revisionNumber: 1 })), create: jest.fn(async () => ({ id: 'REV-2', revisionNumber: 2 })) },
    projectApproval: { updateMany: jest.fn(async () => ({ count: 1 })) },
  };
  const prisma = {
    project: { findUnique: jest.fn(async () => project) },
    aiRun: { update: jest.fn(async () => ({ id: 'RUN-2', output: {} })) },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const service = new AiService(prisma as never, { recordActor: jest.fn() } as never, {} as never, {} as never, {} as never, {} as never);
  const stub = service as unknown as Record<string, jest.Mock>;
  for (const name of ['buildFinancialAnalysis', 'buildEvidenceIntelligence', 'buildProjectRiskAssessment', 'buildProjectFeasibilityScore', 'buildFeasibilityRiskAnalysis', 'buildShariahStructureAssessment', 'buildInvestmentReadiness']) {
    stub[name] = jest.fn(() => ({ scorePercent: 80, confidenceReasons: [] }));
  }
  stub.analyzeProjectFeasibility = jest.fn(async () => ({ id: 'RUN-2', output: {} }));
  return { service, tx };
}

describe('a feasibility analysis that finishes after the project was approved', () => {
  it('does not replace the approved revision or cancel the approvals', async () => {
    const { service, tx } = setup('APPROVED');
    await expect(service.runProjectFeasibility(sponsor, 'P1')).rejects.toThrow(ConflictException);
    expect(tx.projectFeasibilityRevision.create).not.toHaveBeenCalled();
    expect(tx.projectApproval.updateMany).not.toHaveBeenCalled();
  });

  it('saves a new revision while the project is still under review', async () => {
    const { service, tx } = setup('DUE_DILIGENCE');
    await service.runProjectFeasibility(sponsor, 'P1');
    expect(tx.projectFeasibilityRevision.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ revisionNumber: 2 }) }));
  });
});
