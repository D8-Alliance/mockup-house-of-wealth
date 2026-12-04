import { hasCurrentFinalApproval } from './project-lock';

const project = { projectId: 'P1', organisationId: 'ORG-A', countryNodeId: 'CN-MYS' };
const prismaWith = (decisions: Array<{ stage: string; status: string }>) => ({
  projectFeasibilityRevision: { findFirst: jest.fn(async () => ({ id: 'REV-1' })) },
  projectApproval: { findMany: jest.fn(async () => decisions) },
}) as never;

describe('hasCurrentFinalApproval', () => {
  it('counts an approving Investment Committee decision', async () => {
    await expect(hasCurrentFinalApproval(prismaWith([{ stage: 'INVESTMENT_COMMITTEE_REVIEW', status: 'APPROVED' }]), project)).resolves.toBe(true);
  });

  it('does not count a rejected or returned Investment Committee decision', async () => {
    await expect(hasCurrentFinalApproval(prismaWith([{ stage: 'INVESTMENT_COMMITTEE_REVIEW', status: 'REJECTED' }]), project)).resolves.toBe(false);
    await expect(hasCurrentFinalApproval(prismaWith([{ stage: 'INVESTMENT_COMMITTEE_REVIEW', status: 'REQUEST_CHANGES' }]), project)).resolves.toBe(false);
  });

  it('lets a Final decision recorded before the stage was removed decide over the committee approval that preceded it', async () => {
    await expect(hasCurrentFinalApproval(prismaWith([{ stage: 'INVESTMENT_COMMITTEE_REVIEW', status: 'APPROVED' }, { stage: 'FINAL_DECISION', status: 'REJECTED' }]), project)).resolves.toBe(false);
    await expect(hasCurrentFinalApproval(prismaWith([{ stage: 'INVESTMENT_COMMITTEE_REVIEW', status: 'APPROVED' }, { stage: 'FINAL_DECISION', status: 'APPROVED' }]), project)).resolves.toBe(true);
  });

  it('is false without a feasibility analysis', async () => {
    const prisma = { projectFeasibilityRevision: { findFirst: jest.fn(async () => null) } } as never;
    await expect(hasCurrentFinalApproval(prisma, project)).resolves.toBe(false);
  });
});
