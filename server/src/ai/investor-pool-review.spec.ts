import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/identity.service';
import { AiService } from './ai.service';
import { poolReviewFacts, poolReviewFallback, replyLanguageRule } from './investor-pool-review';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../capital-takaful/safeguard-facts', () => ({
  safeguardFacts: jest.fn(async () => ({ currency: 'MYR', capital: { pct: 10, required: 100000, pledged: 50000, evidenced: 50000, deposited: 0 }, cover: [{ coverType: 'PROPERTY', state: 'MISSING' }], inKind: [] })),
}));
jest.mock('../projects/project-lock', () => ({ ...jest.requireActual('../projects/project-lock'), hasCurrentFinalApproval: jest.fn(async () => true) }));

const investor: AuthenticatedUser = { userId: 'USR-INV', idpSubjectId: 'USR-INV', email: 'inv@example.test', name: 'Investor', role: 'Retail Investor', countryNodeId: 'CN-MYS', organisationId: 'ORG-INV', assignedRoles: ['Retail Investor'] };
const pool = { poolId: 'POOL-1', poolName: 'Durian Pool', status: 'OPEN', countryNodeId: 'CN-MYS', organisationId: 'ORG-PDP', indicativeExpectedReturn: 8 };
const project = { projectId: 'PROJ-1', projectName: 'Durian Farm', sector: 'Agriculture', status: 'FUNDING_OPEN', description: 'A farm', proposedShariahContract: 'MUDARABAH', organisationId: 'ORG-PDP', countryNodeId: 'CN-MYS', suspendedAt: null, totalProjectCost: 1000000, fundingRequired: 800000, organisation: { name: 'Agro Sdn Bhd' } };

function prisma(reports: unknown[] = []) {
  return {
    wealthPool: { findUnique: jest.fn(async () => pool), findUniqueOrThrow: jest.fn(async () => ({ ...pool, project })) },
    investmentContribution: { aggregate: jest.fn(async () => ({ _sum: { amount: 400000 } })) },
    investmentOrder: { aggregate: jest.fn(async () => ({ _sum: { amount: 0 } })), groupBy: jest.fn(async () => [{ investorUserId: 'A' }, { investorUserId: 'B' }]) },
    poolAkadTerms: { findFirst: jest.fn(async () => ({ akadType: 'MUDARABAH', investorProfitSharePct: 70, version: 1 })) },
    projectFeasibilityRevision: { findFirst: jest.fn(async () => ({ aiRun: { output: { recommendation: { financialAnalysis: { irr: 0.12, dscr: 1.4 }, riskAnalysis: { projectRiskAssessment: { overallLevel: 'MEDIUM', risks: [] } } }, evidenceIntelligence: { scorePercent: 80, coverage: [{ key: 'market_study', label: 'Market study', status: 'MISSING' }] } } } })) },
    projectMilestone: { findMany: jest.fn(async () => []) },
    projectPerformanceReport: { findMany: jest.fn(async () => reports) },
  };
}

describe('investor pool checks: the facts', () => {
  it('the risk check flags low sponsor capital and missing takaful, and leaves the financials out', async () => {
    const { facts, checks } = await poolReviewFacts(prisma() as never, 'POOL-1', 'RISK_CHECK');
    expect(checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Investment Committee approval', status: 'OK' }),
      expect.objectContaining({ title: "Sponsor's own capital", status: 'CONCERN' }),
      expect.objectContaining({ title: 'Takaful cover', status: 'WATCH' }),
      expect.objectContaining({ title: 'Project risk level', status: 'WATCH' }),
    ]));
    expect(facts).toEqual(expect.objectContaining({ pool: expect.objectContaining({ raised: 400000, fundedPct: 50, investors: 2 }) }));
    expect(facts.financials).toBeUndefined();
  });

  it('writes the check sentences in Malay for a Malay user, keeping the titles for the app to translate', async () => {
    const { checks } = await poolReviewFacts(prisma() as never, 'POOL-1', 'RISK_CHECK', 'ms');
    expect(checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Investment Committee approval', detail: 'Analisis kebolehlaksanaan semasa projek telah diluluskan oleh Jawatankuasa Pelaburan.' }),
      expect.objectContaining({ title: 'Project risk level', detail: 'Analisis kebolehlaksanaan menilai risiko keseluruhan projek sebagai SEDERHANA.' }),
    ]));
    expect(poolReviewFallback(checks, 'ms').recommendation.summary).toContain('Ulasan AI tidak tersedia');
    expect(replyLanguageRule('ms')).toContain('Bahasa Melayu');
    expect(replyLanguageRule('en')).toBe('');
  });

  it('the due diligence report adds the financial model, evidence gaps and results so far', async () => {
    const reports = [{ year: 2026, quarter: 3, revenueActual: 50, revenueProjected: 100, costActual: 40, costProjected: 40, milestonesOnTimePct: 90, shariahIncidents: 0, auditFindings: '' }];
    const { facts, checks } = await poolReviewFacts(prisma(reports) as never, 'POOL-1', 'DUE_DILIGENCE');
    expect(facts.financials).toEqual(expect.objectContaining({ irrPct: 12, dscr: 1.4 }));
    expect(checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Financial model', status: 'OK' }),
      expect.objectContaining({ title: 'Evidence gaps', detail: expect.stringContaining('Market study') }),
      expect.objectContaining({ title: 'Results so far', status: 'WATCH' }),
    ]));
  });

  it('without the AI, the checks still reach the investor', () => {
    const fallback = poolReviewFallback([{ title: 'Takaful cover', status: 'CONCERN', detail: 'No cover.' }]);
    expect(fallback.riskFlags).toEqual([{ title: 'Takaful cover', description: 'No cover.', severity: 'HIGH' }]);
  });
});

describe('investor pool checks: who may run them', () => {
  const setup = () => {
    const db = { ...prisma(), aiRun: { create: jest.fn(async () => ({ id: 'RUN-1' })), update: jest.fn(async () => ({ id: 'RUN-1', createdAt: new Date(), input: {}, output: {} })) } };
    const membership = { consumeCredits: jest.fn(async () => ({ cost: 15, usageTransactionId: 'USE-1' })), refundFailedUse: jest.fn() };
    const provider = { providerName: 'test', modelName: 'test', generate: jest.fn(async () => ({ recommendation: { summary: 'ok' }, confidence: { level: 'LOW', scorePercent: 0, disclaimer: '' }, reasoningSummary: { positiveFactors: [], concerns: [] }, riskFlags: [], dataSources: [], limitations: [], requiresHumanReview: true })) };
    return { db, membership, service: new AiService(db as never, { recordActor: jest.fn() } as never, membership as never, {} as never, {} as never, provider as never) };
  };

  it('charges the risk check as risk analysis and the report as due diligence, so the plan decides', async () => {
    const { service, membership } = setup();
    await service.investorPoolReview(investor, 'POOL-1', 'RISK_CHECK');
    await service.investorPoolReview(investor, 'POOL-1', 'DUE_DILIGENCE');
    expect(membership.consumeCredits).toHaveBeenNthCalledWith(1, investor, 'RISK_ANALYSIS', 'POOL-1', undefined, { requiredWork: false, included: undefined });
    expect(membership.consumeCredits).toHaveBeenNthCalledWith(2, investor, 'DUE_DILIGENCE', 'POOL-1', undefined, { requiredWork: false, included: undefined });
  });

  it('is for investors, and only for pools they can see', async () => {
    const { service, db } = setup();
    await expect(service.investorPoolReview({ ...investor, role: 'Project Sponsor', assignedRoles: ['Project Sponsor'] }, 'POOL-1', 'RISK_CHECK')).rejects.toThrow(ForbiddenException);
    db.wealthPool.findUnique.mockResolvedValueOnce({ ...pool, status: 'DRAFT' });
    await expect(service.investorPoolReview(investor, 'POOL-1', 'RISK_CHECK')).rejects.toThrow(ForbiddenException);
  });
});
