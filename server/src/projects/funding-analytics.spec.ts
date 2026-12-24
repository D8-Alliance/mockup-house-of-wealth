import { buildFundingAnalytics } from './funding-analytics';

const order = (investorUserId: string, amount: number, status: string, settled?: string, relatedParty = false) => ({
  investorUserId, amount, status, relatedParty, createdAt: new Date('2026-12-01T03:00:00Z'), settledAt: settled ? new Date(`${settled}T05:00:00Z`) : null,
});

describe('funding analytics', () => {
  const orders = [
    order('A', 500, 'SETTLED', '2026-12-01'),
    order('A', 1500, 'SETTLED', '2026-12-03'),
    order('B', 50000, 'SETTLED', '2026-12-03', true),
    order('C', 8000, 'PENDING'),
    order('D', 300, 'CANCELLED'),
    order('E', 700, 'REFUNDED'),
  ];
  const result = buildFundingAnalytics(orders, 100000, new Date('2026-12-04T10:00:00Z'));

  it('counts only settled money as raised, and pending orders apart', () => {
    expect(result).toEqual(expect.objectContaining({ target: 100000, raised: 52000, raisedPct: 52, pending: 8000, pendingOrders: 1, investors: 2, averageInvestment: 26000, relatedPartyAmount: 50000, refunded: 1, cancelled: 1 }));
    expect(result.largestInvestorPct).toBeCloseTo(96.15, 2);
  });

  it('groups investors by their total, without names', () => {
    expect(result.bands).toEqual([
      { label: 'Below 1,000', investors: 0, amount: 0 },
      { label: '1,000 to 9,999', investors: 1, amount: 2000 },
      { label: '10,000 to 99,999', investors: 1, amount: 50000 },
      { label: '100,000 and above', investors: 0, amount: 0 },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/"A"|"B"/);
  });

  it('gives every day from the first settlement to today with a running total', () => {
    expect(result.daily).toEqual([
      { date: '2026-12-01', amount: 500, total: 500 },
      { date: '2026-12-02', amount: 0, total: 500 },
      { date: '2026-12-03', amount: 51500, total: 52000 },
      { date: '2026-12-04', amount: 0, total: 52000 },
    ]);
  });

  it('is empty before anyone has invested', () => {
    const empty = buildFundingAnalytics([], 1000);
    expect(empty).toEqual(expect.objectContaining({ raised: 0, raisedPct: 0, investors: 0, averageInvestment: 0, largestInvestorPct: 0, daily: [] }));
  });
});

jest.mock('../membership/toyyibpay.service', () => ({ ToyyibPayService: class {} }));
import { ProjectsService } from './projects.service';

describe('funding analytics by PDP plan', () => {
  const user = (role: string) => ({ userId: 'U1', role, organisationId: 'ORG-A', countryNodeId: 'CN-MYS', assignedRoles: [role] }) as never;
  const setup = (tier: string) => {
    const prisma = {
      project: { findUnique: jest.fn().mockResolvedValue({ projectId: 'P1', organisationId: 'ORG-A', countryNodeId: 'CN-MYS', projectSponsorId: 'U1', fundingRequired: 1000 }) },
      investmentOrder: { findMany: jest.fn().mockResolvedValue([{ investorUserId: 'I1', amount: 400, currency: 'MYR', status: 'SETTLED', relatedParty: false, createdAt: new Date(), settledAt: new Date() }]) },
    };
    const membership = { planFor: jest.fn().mockResolvedValue({ tier }) };
    return { prisma, service: new ProjectsService(prisma as never, {} as never, {} as never, undefined, membership as never) };
  };

  it('is locked for a sponsor on PDP Standard', async () => {
    await expect(setup('FREE_PDP').service.fundingAnalytics('P1', user('Project Sponsor'))).rejects.toThrow('Funding analytics is part of PDP Professional Sponsor');
  });

  it('opens on PDP Professional and Apex', async () => {
    for (const tier of ['PRO_PDP', 'ENTERPRISE_PDP']) {
      await expect(setup(tier).service.fundingAnalytics('P1', user('Project Sponsor'))).resolves.toEqual(expect.objectContaining({ raised: 400, raisedPct: 40, currency: 'MYR' }));
    }
  });

  it('is open to staff whatever their own plan', async () => {
    await expect(setup('FREE').service.fundingAnalytics('P1', user('Finance Officer'))).resolves.toEqual(expect.objectContaining({ investors: 1 }));
  });
});
