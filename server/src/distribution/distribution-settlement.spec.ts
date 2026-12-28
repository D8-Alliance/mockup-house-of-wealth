import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DistributionService } from './distribution.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../audit/audit.service';
import { FinancialLedgerService, investorCashAccount } from '../financial/financial-ledger.service';

jest.mock('../prisma.service', () => ({ PrismaService: class {} }));
jest.mock('../audit/audit.service', () => ({ AuditService: class {} }));

const user = (role: AuthenticatedUser['role'], organisationId: string, userId: string): AuthenticatedUser => ({ userId, idpSubjectId: userId, email: `${userId}@example.test`, name: userId, role, countryNodeId: 'CN-MYS', organisationId, assignedRoles: [role] });
// The platform's Settlement Officer sits in its own organisation; the pool belongs to the sponsor's.
const officer = user('Settlement Officer', 'ORG-WPM', 'USR-OPS');
const approver = user('Settlement Officer', 'ORG-WPM', 'USR-OPS2');
const pool = { poolId: 'POOL-DURIAN', poolName: 'SIT5 Ladang Durian Jengka', projectId: 'PRJ-1', organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', status: 'FULL' };
const terms = { id: 'AT-1', akadType: 'MUSHARAKAH', investorProfitSharePct: new Prisma.Decimal(70) };
// Investors sit in their own personal organisations.
const contributions = [{ investorUserId: 'USR-U11', amount: new Prisma.Decimal(25000) }, { investorUserId: 'USR-B1', amount: new Prisma.Decimal(75000) }];
const verified = (ownerUserId: string) => ({ id: `DEST-${ownerUserId}`, ownerUserId, estateBeneficiaryId: null as string | null, provider: 'Bank Islam', maskedReference: '••••5521', status: 'VERIFIED', cooldownUntil: new Date('2026-01-01'), isDefault: true, organisationId: `ORG-IND-${ownerUserId}`, countryNodeId: 'CN-MYS' });

// The project's verified quarterly reports (PDP's figures, checked by an auditor), by year-quarter.
const REPORTS: Record<string, { status: string; revenueActual: number; costActual: number }> = {
  '2026-4': { status: 'VERIFIED', revenueActual: 40000, costActual: 25000 },
  '2027-2': { status: 'VERIFIED', revenueActual: 30000, costActual: 20000 },
  '2027-3': { status: 'SUBMITTED', revenueActual: 50000, costActual: 10000 },
};
const pdf = (text = 'proof') => ({ originalname: 'statement.pdf', size: 1200, buffer: Buffer.from(`%PDF-1.4 ${text}`) }) as Express.Multer.File;

function setup(prior: Array<{ kind: string; netProfit: number; distributableNet: number | null }> = [], incomeCredits = 0, paidOut = 0, poolCapital: Array<{ poolId: string; amount: number }> = [{ poolId: 'POOL-DURIAN', amount: 100000 }]) {
  const receipts: Array<Record<string, unknown>> = [];
  const prisma = {
    projectPerformanceReport: { findUnique: jest.fn(async ({ where }: { where: { projectId_year_quarter: { year: number; quarter: number } } }) => {
      const report = REPORTS[`${where.projectId_year_quarter.year}-${where.projectId_year_quarter.quarter}`];
      return report ? { id: `RPT-${where.projectId_year_quarter.year}-${where.projectId_year_quarter.quarter}`, currency: 'MYR', verifiedAt: new Date('2027-01-20'), verifiedBy: 'USR-AUD', ...report } : null;
    }) },
    poolIncomeReceipt: {
      findFirst: jest.fn(async ({ where }: { where: { reference?: string; sha256?: string } }) => receipts.find((row) => row.status !== 'REJECTED' && ((where.reference && row.reference === where.reference) || (where.sha256 && row.sha256 === where.sha256))) ?? null),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) => receipts.find((row) => row.id === where.id) ?? null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => { const row = { id: `INC-${receipts.length + 1}`, status: 'PENDING', ...data }; receipts.push(row); return row; }),
      updateMany: jest.fn(async ({ where, data }: { where: { id: string; status: string }; data: Record<string, unknown> }) => { const row = receipts.find((item) => item.id === where.id && item.status === where.status); if (!row) return { count: 0 }; Object.assign(row, data); return { count: 1 }; }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => Object.assign(receipts.find((item) => item.id === where.id)!, data)),
      aggregate: jest.fn(async () => ({ _sum: { amount: null }, _count: 0 })),
    },
    wealthPool: { findUnique: jest.fn(async () => pool), findUniqueOrThrow: jest.fn(async () => pool), findMany: jest.fn(async () => [{ ...pool, investmentStructure: 'Musharakah', project: { projectName: 'Ladang Durian Jengka' } }]) },
    project: { findUnique: jest.fn(async () => ({ projectId: 'PRJ-1', organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS' })), findUniqueOrThrow: jest.fn(async () => ({ projectSponsorId: 'USR-PDP' })) },
    // These tests check the akad share; the platform fee is covered in its own tests below.
    platformSetting: { findUnique: jest.fn(async () => ({ value: '0' })) },
    assetEngagement: { findMany: jest.fn(async (): Promise<unknown[]> => []) },
    estateBeneficiary: { findMany: jest.fn(async (): Promise<unknown[]> => []) },
    poolAkadTerms: { findFirst: jest.fn(async () => terms) },
    investmentContribution: { findMany: jest.fn(async () => contributions), groupBy: jest.fn(async () => poolCapital.map((row) => ({ poolId: row.poolId, _sum: { amount: new Prisma.Decimal(row.amount) } }))) },
    distribution: {
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => prior.map((row) => ({ kind: row.kind, netProfit: new Prisma.Decimal(row.netProfit), distributableNet: row.distributableNet === null ? null : new Prisma.Decimal(row.distributableNet) }))),
      aggregate: jest.fn(async () => ({ _sum: { totalAmount: new Prisma.Decimal(paidOut) } })),
      findUnique: jest.fn(),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'DIST-1', ...data })),
      findUniqueOrThrow: jest.fn(async () => ({ id: 'DIST-1', allocations: [] })),
    },
    distributionAllocation: { create: jest.fn() },
    user: { findMany: jest.fn(async () => [{ id: 'USR-U11', name: 'Siti Aminah' }, { id: 'USR-B1', name: 'Ahmad Faris' }]), findUnique: jest.fn(async () => ({ name: 'Aisyah (Auditor)' })) },
    payoutDestination: { findMany: jest.fn(async () => [verified('USR-U11'), verified('USR-B1'), verified('USR-PDP')]) },
    userRoleAssignment: { findMany: jest.fn(async () => []) },
    ledgerEntry: { aggregate: jest.fn(async ({ where }: { where: { direction: string } }) => ({ _sum: { amount: new Prisma.Decimal(where.direction === 'CREDIT' ? incomeCredits : 0) } })) },
    ledgerTransaction: { findUnique: jest.fn(async () => null) },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (client: typeof prisma) => unknown) => fn(prisma));
  const ledger = { ensureAccount: jest.fn(async (_actor: AuthenticatedUser, input: { accountCode: string }) => ({ id: input.accountCode })), post: jest.fn(async () => ({ id: 'LTX-INCOME' })), getBalance: jest.fn(async () => ({ balance: 200000 })), postInTransaction: jest.fn(async () => ({ id: 'LTX-D' })) };
  const audit = { recordActor: jest.fn() };
  const service = new DistributionService(prisma as unknown as PrismaService, ledger as unknown as FinancialLedgerService, audit as unknown as AuditService);
  return { service, prisma, ledger, receipts };
}

describe('Settlement across a country', () => {
  it('previews Q4 2026: 70% of RM 15,000 shared by capital, each with their verified account', async () => {
    const { service } = setup();
    const preview = await service.preview(officer, { poolId: pool.poolId, year: 2026, quarter: 4 });
    expect(preview).toMatchObject({ periodName: '2026-Q4', grossRevenue: 40000, eligibleCosts: 25000, netResult: 15000, lossOffset: 0, distributableNet: 15000, investorProfit: 10500, totalAmount: 10500, managerSharePct: 30, managerProfit: 4500, kind: 'PROFIT', problems: [] });
    expect(preview.report).toMatchObject({ id: 'RPT-2026-4', revenue: 40000, costs: 25000, poolSharePct: 100, verifiedByName: 'Aisyah (Auditor)' });
    expect(preview.investors).toEqual([
      expect.objectContaining({ userId: 'USR-B1', amount: 7875, sharePct: 75, destination: expect.objectContaining({ id: 'DEST-USR-B1' }), issue: null }),
      expect.objectContaining({ userId: 'USR-U11', amount: 2625, sharePct: 25, destination: expect.objectContaining({ id: 'DEST-USR-U11' }), issue: null }),
    ]);
  });

  it('recovers the Q1 2027 loss before sharing Q2 2027', async () => {
    const { service } = setup([{ kind: 'PROFIT', netProfit: 15000, distributableNet: 15000 }, { kind: 'LOSS', netProfit: -4000, distributableNet: 0 }]);
    const preview = await service.preview(officer, { poolId: pool.poolId, year: 2027, quarter: 2 });
    expect(preview).toMatchObject({ unrecoveredLossBefore: 4000, lossOffset: 4000, distributableNet: 6000, investorProfit: 4200 });
    expect(preview.investors.map((investor) => investor.amount)).toEqual([3150, 1050]);
  });

  it('flags an investor whose payout account is not verified', async () => {
    const { service, prisma } = setup();
    prisma.payoutDestination.findMany.mockResolvedValueOnce([verified('USR-B1'), verified('USR-PDP'), { ...verified('USR-U11'), status: 'PENDING_VERIFICATION' }]);
    const preview = await service.preview(officer, { poolId: pool.poolId, year: 2026, quarter: 4 });
    expect(preview.investors.find((investor) => investor.userId === 'USR-U11')).toMatchObject({ destination: null, issue: 'NOT_VERIFIED' });
    // They are not a blocker: their share is held and sent once their account is verified.
    expect(preview.problems).toEqual([]);
    expect(preview.heldCount).toBe(1);
  });

  it("lets the platform's Settlement Officer create it for a sponsor's pool, paying investors in their own organisations", async () => {
    const { service, prisma } = setup();
    await service.create(officer, { projectId: 'PRJ-1', poolId: pool.poolId, organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', periodName: '2026-Q4', year: 2026, quarter: 4, totalAmount: 10500, allocations: [{ beneficiaryUserId: 'USR-U11', destinationId: 'DEST-USR-U11' }, { beneficiaryUserId: 'USR-B1', destinationId: 'DEST-USR-B1' }] });
    expect(prisma.userRoleAssignment.findMany).not.toHaveBeenCalled();
    expect(prisma.payoutDestination.findMany).toHaveBeenCalledWith({ where: expect.not.objectContaining({ organisationId: expect.anything() }) });
    // The two investors, and the PDP: its costs paid back (25,000) and its share of the profit (4,500).
    expect(prisma.distributionAllocation.create).toHaveBeenCalledTimes(4);
    expect(prisma.distributionAllocation.create.mock.calls.map(([arg]: [{ data: { recipientType: string; amount: Prisma.Decimal } }]) => [arg.data.recipientType, Number(arg.data.amount)])).toEqual([['INVESTOR', 7875], ['INVESTOR', 2625], ['PDP_COSTS', 25000], ['PDP_PROFIT', 4500]]);
  });

  it('refuses a distribution that leaves out an investor', async () => {
    const { service } = setup();
    await expect(service.create(officer, { projectId: 'PRJ-1', poolId: pool.poolId, organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', periodName: '2026-Q4', year: 2026, quarter: 4, totalAmount: 7875, allocations: [{ beneficiaryUserId: 'USR-B1', destinationId: 'DEST-USR-B1', amount: 7875 }] })).rejects.toThrow(/Every investor/);
  });

  it("keeps a Settlement Officer out of another country's pools", async () => {
    const { service } = setup();
    await expect(service.preview({ ...officer, countryNodeId: 'CN-IDN' }, { poolId: pool.poolId, year: 2026, quarter: 4 })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('splits a project report between its pools by settled capital', async () => {
    // A second pool holds 300,000; this one 100,000, so it takes 25% of the project's revenue and costs.
    const { service } = setup([], 0, 0, [{ poolId: 'POOL-DURIAN', amount: 100000 }, { poolId: 'POOL-OTHER', amount: 300000 }]);
    const preview = await service.preview(officer, { poolId: pool.poolId, year: 2026, quarter: 4 });
    expect(preview).toMatchObject({ grossRevenue: 10000, eligibleCosts: 6250, netResult: 3750 });
    expect(preview.report).toMatchObject({ revenue: 40000, costs: 25000, poolSharePct: 25 });
  });

  it('shows why a quarter cannot be shared while its report waits for the auditor', async () => {
    const { service } = setup();
    const preview = await service.preview(officer, { poolId: pool.poolId, year: 2027, quarter: 3 });
    expect(preview.report).toBeNull();
    expect(preview.problems[0]).toMatch(/waiting for the auditor/);
    await expect(service.create(officer, { projectId: 'PRJ-1', poolId: pool.poolId, organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', periodName: '2027-Q3', year: 2027, quarter: 3, totalAmount: 1, allocations: [] })).rejects.toThrow(/waiting for the auditor/);
  });

  it('records income with the bank proof, but posts it only when a second officer confirms it', async () => {
    const { service, ledger, receipts } = setup();
    const recorded = await service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 15000, reference: 'ibg-felcra-0001' }, pdf());
    expect(receipts[0]).toMatchObject({ status: 'PENDING', reference: 'IBG-FELCRA-0001', mimeType: 'application/pdf', recordedBy: 'USR-OPS' });
    expect(ledger.postInTransaction).not.toHaveBeenCalled();
    await expect(service.confirmPoolIncome(officer, recorded.receiptId)).rejects.toBeInstanceOf(ForbiddenException);
    await service.confirmPoolIncome(approver, recorded.receiptId);
    expect(receipts[0]).toMatchObject({ status: 'CONFIRMED', confirmedBy: 'USR-OPS2' });
    expect(ledger.ensureAccount).toHaveBeenCalledWith(expect.objectContaining({ userId: 'USR-OPS2', organisationId: 'ORG-FELCRA' }), expect.objectContaining({ accountCode: 'POOL-POOL-DURIAN-INCOME-MYR' }));
    expect(ledger.postInTransaction).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ transactionType: 'POOL_INCOME', idempotencyKey: 'pool-income:POOL-DURIAN:IBG-FELCRA-0001' }));
  });

  it('refuses income without proof, a reference used twice, and a proof file used twice', async () => {
    const { service } = setup();
    await expect(service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 15000, reference: 'IBG-1' })).rejects.toThrow(/proof/);
    await expect(service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 15000, reference: 'IBG-1' }, { ...pdf(), buffer: Buffer.from('not a pdf') } as Express.Multer.File)).rejects.toThrow(/not a valid PDF/);
    await service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 15000, reference: 'IBG-1' }, pdf('one'));
    await expect(service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 15000, reference: 'ibg-1' }, pdf('two'))).rejects.toBeInstanceOf(ConflictException);
    await expect(service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 9000, reference: 'IBG-2' }, pdf('one'))).rejects.toThrow(/already attached/);
  });

  it('a rejected income record is never posted, and its reference can be recorded again', async () => {
    const { service, ledger, receipts } = setup();
    const recorded = await service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 15000, reference: 'IBG-9' }, pdf('a'));
    await service.rejectPoolIncome(approver, recorded.receiptId, 'Amount on the statement is 1,500');
    expect(receipts[0]).toMatchObject({ status: 'REJECTED', rejectedBy: 'USR-OPS2' });
    await expect(service.confirmPoolIncome(approver, recorded.receiptId)).rejects.toThrow(/already confirmed or rejected/);
    await service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 1500, reference: 'IBG-9' }, pdf('b'));
    expect(ledger.postInTransaction).not.toHaveBeenCalled();
  });

  it('holds the share of an investor without a usable account, pays the others, and records the manager\'s share', async () => {
    const { service, prisma, ledger } = setup([], 20000, 0);
    const allocation = (id: string, userId: string, amount: number, destination: { status: string } | null) => ({ id, beneficiaryUserId: userId, amount: new Prisma.Decimal(amount), destinationId: destination ? `DEST-${userId}` : null, destination: destination ? { ...destination, destinationHash: 'h' } : null });
    prisma.distribution.findUnique.mockResolvedValueOnce({ id: 'DIST-1', kind: 'PROFIT', status: 'APPROVED', poolId: pool.poolId, projectId: 'PRJ-1', organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', periodName: '2026-Q4', totalAmount: new Prisma.Decimal(10500), managerProfit: new Prisma.Decimal(4500), version: 2, createdBy: 'USR-OPS',
      allocations: [allocation('AL-1', 'USR-B1', 7875, { status: 'VERIFIED' }), allocation('AL-2', 'USR-U11', 2625, { status: 'SUSPENDED' })], approvals: [] } as never);
    Object.assign(prisma.distribution, { updateMany: jest.fn(async () => ({ count: 1 })) });
    Object.assign(prisma.distributionAllocation, { update: jest.fn(async () => ({})) });
    Object.assign(prisma, { payoutInstruction: { create: jest.fn(async () => ({})) }, financialAccount: { findUnique: jest.fn(async () => null) } });
    await service.process(approver, 'DIST-1');
    const payouts = (prisma as unknown as { payoutInstruction: { create: jest.Mock } }).payoutInstruction.create;
    expect(payouts).toHaveBeenCalledTimes(1);
    expect(payouts).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ allocationId: 'AL-1' }) }));
    expect((prisma.distributionAllocation as unknown as { update: jest.Mock }).update).toHaveBeenCalledWith({ where: { id: 'AL-2' }, data: { status: 'HELD' } });
    expect(ledger.postInTransaction).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ transactionType: 'MANAGER_PROFIT_SHARE', idempotencyKey: 'manager-share:DIST-1', entries: [expect.objectContaining({ amount: 4500, direction: 'DEBIT' }), expect.objectContaining({ amount: 4500, direction: 'CREDIT' })] }));
  });

  it('pays profit only out of project income recorded, never out of investors\' capital', async () => {
    const { service, prisma } = setup([], 10000, 0);
    prisma.distribution.findUnique.mockResolvedValueOnce({ id: 'DIST-1', kind: 'PROFIT', status: 'APPROVED', poolId: pool.poolId, projectId: 'PRJ-1', organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', totalAmount: new Prisma.Decimal(10500), version: 2, createdBy: 'USR-OPS', allocations: [], approvals: [] } as never);
    await expect(service.process(approver, 'DIST-1')).rejects.toThrow(/Record the project income received/);
  });

  it('refuses income dated in the future', async () => {
    const { service } = setup();
    await expect(service.recordPoolIncome(officer, { poolId: pool.poolId, amount: 1, reference: 'IBG-1', receivedAt: '2099-01-01' }, pdf())).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Settlement split: fee, asset owner, PDP and beneficiaries', () => {
  function splitSetup() {
    const ctx = setup([], 50000, 0);
    ctx.prisma.platformSetting.findUnique.mockResolvedValue({ value: '2' });
    ctx.prisma.assetEngagement.findMany.mockResolvedValue([{ id: 'ENG-1', akad: 'MUSHARAKAH', terms: { profitSharePct: 40, currency: 'MYR' }, startDate: new Date('2026-01-01'), endDate: new Date('2030-12-31'), asset: { ownerUserId: 'USR-OWNER' } }]);
    ctx.prisma.estateBeneficiary.findMany.mockResolvedValue([{ id: 'BEN-1', ownerUserId: 'USR-B1', name: 'Nur Aina', allocationPercent: new Prisma.Decimal(20) }]);
    ctx.prisma.payoutDestination.findMany.mockResolvedValue([verified('USR-U11'), verified('USR-B1'), verified('USR-PDP'), verified('USR-OWNER'), { ...verified('USR-B1'), id: 'DEST-BEN-1', estateBeneficiaryId: 'BEN-1' }]);
    return ctx;
  }

  it('pays the PDP its costs, keeps 2% of the net profit, and shares the rest with investors, the owner, the PDP and a beneficiary', async () => {
    const { service } = splitSetup();
    const preview = await service.preview(officer, { poolId: pool.poolId, year: 2026, quarter: 4 });
    // Income 40,000: costs 25,000 back to the PDP; net 15,000; fee 2% = 300; 14,700 shared: investors 70% = 10,290, manager 4,410.
    expect(preview).toMatchObject({ platformFeePct: 2, platformFee: 300, netResult: 15000, investorProfit: 10290, managerProfit: 4410, payoutTotal: 40000, problems: [] });
    expect(preview.pdp).toMatchObject({ userId: 'USR-PDP', costs: 25000, profit: 2646, issue: null });
    expect(preview.owners).toEqual([expect.objectContaining({ kind: 'PROFIT', userId: 'USR-OWNER', sharePct: 40, amount: 1764, issue: null })]);
    const b1 = preview.investors.find((investor) => investor.userId === 'USR-B1')!;
    expect(b1).toMatchObject({ amount: 7717.5, keeps: 6174 });
    expect(b1.beneficiaries).toEqual([expect.objectContaining({ beneficiaryId: 'BEN-1', name: 'Nur Aina', amount: 1543.5, destination: expect.objectContaining({ id: 'DEST-BEN-1' }) })]);
  });

  it('creates a share for each payee, with the beneficiary paid into their own account', async () => {
    const { service, prisma } = splitSetup();
    await service.create(officer, { projectId: 'PRJ-1', poolId: pool.poolId, organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', periodName: '2026-Q4', year: 2026, quarter: 4, totalAmount: 10290, allocations: [{ beneficiaryUserId: 'USR-U11', destinationId: 'DEST-USR-U11' }, { beneficiaryUserId: 'USR-B1', destinationId: 'DEST-USR-B1' }] });
    const rows = prisma.distributionAllocation.create.mock.calls.map(([arg]: [{ data: { recipientType: string; amount: Prisma.Decimal; destinationId: string | null; estateBeneficiaryId: string | null } }]) => [arg.data.recipientType, Number(arg.data.amount), arg.data.destinationId]);
    expect(rows).toEqual([['INVESTOR', 6174, 'DEST-USR-B1'], ['BENEFICIARY', 1543.5, 'DEST-BEN-1'], ['INVESTOR', 2572.5, 'DEST-USR-U11'], ['PDP_COSTS', 25000, 'DEST-USR-PDP'], ['PDP_PROFIT', 2646, 'DEST-USR-PDP'], ['OWNER_PROFIT', 1764, 'DEST-USR-OWNER']]);
    expect(prisma.distribution.create).toHaveBeenCalledWith({ data: expect.objectContaining({ platformFeePct: new Prisma.Decimal(2), platformFee: new Prisma.Decimal(300), pdpCostRepayment: new Prisma.Decimal(25000), ownerPayout: new Prisma.Decimal(1764), pdpProfit: new Prisma.Decimal(2646) }) });
  });

  it('pays only once the whole income is recorded, and keeps the fee in the books', async () => {
    const { service, prisma, ledger } = splitSetup();
    const row = { id: 'DIST-1', kind: 'PROFIT', status: 'APPROVED', poolId: pool.poolId, projectId: 'PRJ-1', organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS', currency: 'MYR', periodName: '2026-Q4', totalAmount: new Prisma.Decimal(10080), managerProfit: new Prisma.Decimal(4320), platformFeePct: new Prisma.Decimal(1.5), platformFee: new Prisma.Decimal(600), pdpCostRepayment: new Prisma.Decimal(25000), ownerPayout: new Prisma.Decimal(1728), pdpProfit: new Prisma.Decimal(2592), version: 2, createdBy: 'USR-OPS', allocations: [], approvals: [] };
    // 50,000 of income is recorded but the period pays 40,000: it goes ahead. With 30,000 it would not.
    prisma.distribution.findUnique.mockResolvedValueOnce(row as never);
    Object.assign(prisma.distribution, { updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(async () => ({})) });
    Object.assign(prisma, { financialAccount: { findUnique: jest.fn(async () => null) } });
    await service.process(approver, 'DIST-1');
    expect(ledger.postInTransaction).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ transactionType: 'PLATFORM_FEE', idempotencyKey: 'platform-fee:DIST-1', entries: [expect.objectContaining({ amount: 600, direction: 'DEBIT' }), expect.objectContaining({ amount: 600, direction: 'CREDIT' })] }));
    expect(ledger.postInTransaction).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ transactionType: 'MANAGER_PROFIT_SHARE' }));
    const short = setup([], 30000, 0);
    short.prisma.distribution.findUnique.mockResolvedValueOnce(row as never);
    await expect(short.service.process(approver, 'DIST-1')).rejects.toThrow(/30000.00 of income is available to pay 40000.00/);
  });

  it('lets only a Super Admin change the fee, within 0% to 20%', async () => {
    const { service, prisma } = splitSetup();
    Object.assign(prisma.platformSetting, { upsert: jest.fn(async () => ({})) });
    await expect(service.setPlatformFeePct(officer, 2)).rejects.toBeInstanceOf(ForbiddenException);
    const admin = user('Super Admin', 'ORG-WPM', 'USR-ADM');
    await expect(service.setPlatformFeePct(admin, 25)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setPlatformFeePct(admin, 2)).resolves.toEqual({ platformFeePct: 2 });
  });
});

describe('investorCashAccount', () => {
  const client = (existing: { organisationId: string; countryNodeId: string } | null) => ({ financialAccount: { findUnique: jest.fn(async () => existing) } }) as unknown as PrismaService;
  it('keeps the short code for the first organisation, and a separate code in another organisation\'s books', async () => {
    expect((await investorCashAccount(client(null), 'USR-U11', 'ORG-FELCRA', 'CN-MYS', 'MYR')).accountCode).toBe('USER-USR-U11-CASH-MYR');
    expect((await investorCashAccount(client({ organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS' }), 'USR-U11', 'ORG-FELCRA', 'CN-MYS', 'MYR')).accountCode).toBe('USER-USR-U11-CASH-MYR');
    expect((await investorCashAccount(client({ organisationId: 'ORG-FELCRA', countryNodeId: 'CN-MYS' }), 'USR-U11', 'ORG-AHG', 'CN-MYS', 'MYR')).accountCode).toBe('USER-USR-U11-ORG-AHG-CASH-MYR');
  });
});
