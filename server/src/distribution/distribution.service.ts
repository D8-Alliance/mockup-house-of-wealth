import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { formatAmount, NotificationService } from '../notifications/notification.service';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/identity.service';
import { FinancialLedgerService, investorCashAccount } from '../financial/financial-ledger.service';
import { PrismaService } from '../prisma.service';
import { assertTenantScope, postingOnBehalfOf, TenantResource, tenantScopeFilter } from '../tenancy/tenant-scope';
import { CreateDistributionDto, DistributionPreviewDto, PoolIncomeDto, RecordPeriodResultDto } from './distribution.dto';
import { detectDocumentType } from '../kyc/kyc.service';
import { createHash } from 'node:crypto';
import { periodOutcome, PriorResult } from './period-result';
import { matchStatement, parseStatementCsv, StatementLine } from './bank-statement-match';
import { EngagementTerms, offerMetrics } from '../asset-partnerships/asset-partnership-rules';
import { InvestorBeneficiary, OwnerTerms, platformFeePct, PLATFORM_FEE_SETTING, quarterOverlap, settlementSplit, SplitResult } from './settlement-split';

/** Earlier period results of a pool that count towards loss offsetting. */
const COUNTED_RESULT = { status: { notIn: ['REJECTED', 'CANCELLED'] } };
/** A result that still holds its period: a rejected or cancelled one does not, so a corrected one can be made. */
const OPEN_RESULT = COUNTED_RESULT;

export const OPERATORS = new Set(['Super Admin', 'Settlement Officer']);

/**
 * Settlement works for the platform across a country: pools belong to their sponsors' organisations and
 * investors to their own, so a Settlement Officer (and a Country Admin) acts on every pool of their country.
 */
const COUNTRY_WIDE = new Set(['Settlement Officer', 'Country Admin']);

export function settlementScopeFilter(actor: AuthenticatedUser): { countryNodeId?: string; organisationId?: string } {
  return COUNTRY_WIDE.has(actor.role) ? { countryNodeId: actor.countryNodeId } : tenantScopeFilter(actor);
}

export function assertSettlementScope(actor: AuthenticatedUser, resource: TenantResource, label: string) {
  if (COUNTRY_WIDE.has(actor.role) && actor.countryNodeId === resource.countryNodeId) return;
  assertTenantScope(actor, resource, label);
}

/** Pool statuses whose investors can receive profit. */
const DISTRIBUTABLE_POOL_STATUSES = ['FULL', 'CLOSED'];
/** Profit distributions whose money has left the pool (or is on its way). */
const PAID_OUT_STATUSES = ['PROCESSING', 'SETTLED', 'PARTIALLY_SETTLED', 'FAILED'];
const round2 = (value: number) => Math.round(value * 100) / 100;
/** Everything a distribution pays out of the pool's income: the shares, and under the split the fee, costs, rent and PDP share. */
export function payoutTotal(distribution: { totalAmount: Prisma.Decimal | number; platformFee?: Prisma.Decimal | number | null; pdpCostRepayment?: Prisma.Decimal | number | null; ownerPayout?: Prisma.Decimal | number | null; pdpProfit?: Prisma.Decimal | number | null }) {
  return round2(Number(distribution.totalAmount) + Number(distribution.platformFee ?? 0) + Number(distribution.pdpCostRepayment ?? 0) + Number(distribution.ownerPayout ?? 0) + Number(distribution.pdpProfit ?? 0));
}
const MAX_PROOF_BYTES = 15 * 1024 * 1024;

/** A pool's part of its project's verified quarterly report, or why it cannot be used. */
type ReportFigures =
  | { periodName: string; problem: string }
  | { periodName: string; problem: null; reportId: string; reportRevenue: number; reportCosts: number; verifiedAt: Date | null; verifiedBy: string | null; poolSharePct: number; grossRevenue: number; eligibleCosts: number };
/** Who a share of a split goes to, and what for. */
export const RECIPIENT_TYPES = ['INVESTOR', 'BENEFICIARY', 'PDP_COSTS', 'PDP_PROFIT', 'OWNER_RENT', 'OWNER_PROFIT'] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];
/** Shares that are an investor's profit: what they keep, and the part they asked to go to their beneficiaries. */
export const INVESTOR_PROFIT_TYPES: RecipientType[] = ['INVESTOR', 'BENEFICIARY'];
/** What each kind of share is, in the books and on the settlement screen. */
const SHARE_LABEL: Record<RecipientType, string> = {
  INVESTOR: 'Beneficiary distribution', BENEFICIARY: "Profit share to an investor's beneficiary", PDP_COSTS: 'Project costs paid back to the PDP',
  PDP_PROFIT: "PDP's share of profit", OWNER_RENT: 'Ijarah rent to the asset owner', OWNER_PROFIT: "Asset owner's Musharakah share of profit",
};
type SplitRow = { recipientType: RecipientType; beneficiaryUserId: string; estateBeneficiaryId?: string; assetEngagementId?: string; destinationId: string | null; amount: number };
type ReadyAccount = { id: string; provider: string; maskedReference: string | null };
type AccountState = { destination: ReadyAccount | null; issue: 'COOLING_OFF' | 'NOT_VERIFIED' | 'NO_ACCOUNT' | null };
const poolIncomeAccount = (pool: { poolId: string; organisationId: string; countryNodeId: string; currency: string }) => ({ accountCode: `POOL-${pool.poolId}-INCOME-${pool.currency}`, accountType: 'INCOME', ownerType: 'POOL', ownerId: pool.poolId, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, currency: pool.currency });
const poolCashAccount = (pool: { poolId: string; organisationId: string; countryNodeId: string; currency: string }) => ({ accountCode: `POOL-${pool.poolId}-CASH-${pool.currency}`, accountType: 'ASSET', ownerType: 'POOL', ownerId: pool.poolId, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, currency: pool.currency });

@Injectable()
export class DistributionService {
  constructor(private readonly prisma: PrismaService, private readonly ledger: FinancialLedgerService, private readonly audit: AuditService, @Optional() private readonly notifications?: NotificationService) {}

  async create(actor: AuthenticatedUser, input: CreateDistributionDto) {
    assertSettlementScope(actor, input, 'Distribution');
    const project = await this.prisma.project.findUnique({ where: { projectId: input.projectId } });
    if (!project) throw new NotFoundException('Project not found.');
    assertSettlementScope(actor, project, 'Project');
    let pool: { poolId: string; projectId: string; status: string; currency: string; organisationId: string; countryNodeId: string } | null = null;
    if (input.poolId) {
      pool = await this.prisma.wealthPool.findUnique({ where: { poolId: input.poolId }, select: { poolId: true, projectId: true, status: true, currency: true, organisationId: true, countryNodeId: true } });
      if (!pool || pool.projectId !== input.projectId) throw new NotFoundException('Pool not found for this project.');
      assertSettlementScope(actor, pool, 'Pool');
      if (pool.organisationId !== input.organisationId || pool.countryNodeId !== input.countryNodeId) throw new BadRequestException('The distribution must be recorded in the pool\'s own organisation and country.');
      if (!DISTRIBUTABLE_POOL_STATUSES.includes(pool.status)) throw new BadRequestException('Distributions require a full or closed pool.');
      if (pool.currency !== input.currency) throw new BadRequestException('Distribution currency does not match the pool.');
    }
    // The profit-sharing ratio comes from the pool's akad, agreed before anyone invested,
    // not from the request. Older pools without akad terms keep the request's ratio.
    const terms = input.poolId ? await this.prisma.poolAkadTerms.findFirst({ where: { poolId: input.poolId }, orderBy: { version: 'desc' } }) : null;
    if (terms && pool) return this.createSplit(actor, input, pool, terms);
    // Under akad terms the revenue and costs come from the project's verified quarterly report, not from the request.
    let report: Extract<ReportFigures, { problem: null }> | null = null;
    if (terms && pool) {
      if (input.year === undefined || input.quarter === undefined) throw new BadRequestException('Choose the quarter: profit is shared from the project\'s verified quarterly performance report.');
      const figures = await this.reportFigures(pool, input.year, input.quarter);
      if (figures.problem !== null) throw new BadRequestException(figures.problem);
      report = figures;
    }
    const periodName = report?.periodName ?? input.periodName;
    const duplicate = await this.prisma.distribution.findFirst({ where: { projectId: input.projectId, poolId: input.poolId, periodName, ...OPEN_RESULT } });
    if (duplicate) throw new BadRequestException('A distribution already exists for this period.');
    const contributions = input.poolId ? await this.prisma.investmentContribution.findMany({ where: { poolId: input.poolId, status: 'POSTED', currency: input.currency }, select: { investorUserId: true, amount: true } }) : [];
    const capitalByInvestor = new Map<string, number>();
    contributions.forEach((item) => capitalByInvestor.set(item.investorUserId, (capitalByInvestor.get(item.investorUserId) || 0) + Number(item.amount)));
    if (input.poolId && !capitalByInvestor.size) throw new BadRequestException('No settled investments are eligible for this distribution.');
    const investorSharePct = terms ? Number(terms.investorProfitSharePct) : input.investorProfitSharePercent ?? 80;
    if (terms && input.investorProfitSharePercent !== undefined && input.investorProfitSharePercent !== investorSharePct) throw new BadRequestException(`This pool's akad fixes the investor profit share at ${investorSharePct}%.`);
    const grossRevenue = report ? report.grossRevenue : input.grossRevenue ?? input.totalAmount;
    const eligibleCosts = report ? report.eligibleCosts : input.eligibleCosts ?? 0;
    const ratioApplied = Boolean(report) || input.grossRevenue !== undefined;
    const outcome = terms ? periodOutcome(await this.priorResults(this.prisma, input.poolId!), grossRevenue - eligibleCosts) : null;
    if (outcome && outcome.distributableNet <= 0) throw new BadRequestException(`Nothing to distribute: this period's result is offset by ${outcome.unrecoveredLoss.toFixed(2)} of unrecovered losses. Record it as a period result instead.`);
    const netProfit = terms ? grossRevenue - eligibleCosts : Math.max(0, grossRevenue - eligibleCosts);
    const sharedNet = outcome ? outcome.distributableNet : netProfit;
    const investorProfit = ratioApplied ? sharedNet * (investorSharePct / 100) : input.totalAmount;
    // The manager's (mudarib's) share under the akad: the PDP keeps it, so it is recorded but not paid from the trust account.
    const managerProfit = ratioApplied ? round2(sharedNet * ((100 - investorSharePct) / 100)) : null;
    const capitalTotal = [...capitalByInvestor.values()].reduce((sum, amount) => sum + amount, 0);
    const allocations = input.allocations.map((allocation) => {
      if (input.poolId && !capitalByInvestor.has(allocation.beneficiaryUserId)) throw new BadRequestException(`Beneficiary ${allocation.beneficiaryUserId} has no settled investment in this pool.`);
      const derivedAmount = input.poolId ? investorProfit * ((capitalByInvestor.get(allocation.beneficiaryUserId) || 0) / capitalTotal) : allocation.amount || 0;
      if (allocation.amount !== undefined && Math.abs(allocation.amount - derivedAmount) > 0.01) throw new BadRequestException(`Allocation for ${allocation.beneficiaryUserId} does not match the server-calculated entitlement.`);
      return { beneficiaryUserId: allocation.beneficiaryUserId, amount: Number((allocation.amount ?? derivedAmount).toFixed(2)) };
    });
    const allocationTotal = allocations.reduce((sum, allocation) => sum + allocation.amount, 0);
    if (!allocations.length || Math.abs(allocationTotal - input.totalAmount) > 0.01) throw new BadRequestException('Distribution allocations must equal the calculated investor profit.');
    if (new Set(allocations.map((allocation) => allocation.beneficiaryUserId)).size !== allocations.length) throw new BadRequestException('A beneficiary may only appear once in a distribution.');
    // A pool's investors are whoever holds settled capital in it (checked above); they sit in their own
    // organisations. Without a pool, the beneficiaries must be active in the distribution's organisation.
    if (!input.poolId) {
      const activeBeneficiaries = await this.prisma.userRoleAssignment.findMany({ where: { userId: { in: allocations.map((allocation) => allocation.beneficiaryUserId) }, organisationId: input.organisationId, countryNodeId: input.countryNodeId, isActive: true }, select: { userId: true }, distinct: ['userId'] });
      if (activeBeneficiaries.length !== allocations.length) throw new BadRequestException('Every beneficiary must belong to the active distribution tenant.');
    }
    if (input.poolId && allocations.length !== capitalByInvestor.size) throw new BadRequestException('Every investor with settled capital in the pool must receive their share.');
    // An investor's payout account belongs to them, in their own organisation; it must be in the same country.
    // An investor without a usable account yet is not left out: their share is held and sent once one is verified.
    const destinations = await this.prisma.payoutDestination.findMany({ where: { id: { in: input.allocations.flatMap((allocation) => (allocation.destinationId ? [allocation.destinationId] : [])) }, countryNodeId: input.countryNodeId, status: 'VERIFIED', ...(input.poolId ? {} : { organisationId: input.organisationId }) } });
    const destinationById = new Map(destinations.map((destination) => [destination.id, destination]));
    for (const allocation of input.allocations) {
      if (!allocation.destinationId) continue;
      const destination = destinationById.get(allocation.destinationId);
      if (!destination || destination.ownerUserId !== allocation.beneficiaryUserId || (destination.cooldownUntil && destination.cooldownUntil > new Date())) throw new BadRequestException(`Payout destination for ${allocation.beneficiaryUserId} is not verified or is still in its cooling-off period.`);
    }
    return this.prisma.$transaction(async (tx) => {
      if (outcome) await this.assertOutcomeUnchanged(tx, input.poolId!, grossRevenue - eligibleCosts, outcome.distributableNet);
      const created = await tx.distribution.create({ data: { kind: 'PROFIT', distributableNet: outcome ? new Prisma.Decimal(outcome.distributableNet) : null, lossOffset: outcome ? new Prisma.Decimal(outcome.lossOffset) : null, projectId: input.projectId, poolId: input.poolId, organisationId: input.organisationId, countryNodeId: input.countryNodeId, totalAmount: new Prisma.Decimal(input.totalAmount), currency: input.currency, periodName, grossRevenue: new Prisma.Decimal(grossRevenue), eligibleCosts: new Prisma.Decimal(eligibleCosts), netProfit: new Prisma.Decimal(netProfit), investorProfit: new Prisma.Decimal(investorProfit), akadTermsId: terms?.id, investorProfitSharePct: ratioApplied ? new Prisma.Decimal(investorSharePct) : null, managerProfit: managerProfit === null ? null : new Prisma.Decimal(managerProfit), performanceReportId: report?.reportId ?? null, poolSharePct: report ? new Prisma.Decimal(report.poolSharePct) : null, status: 'CALCULATED', createdBy: actor.userId } });
      for (const allocation of allocations) await tx.distributionAllocation.create({ data: { distributionId: created.id, beneficiaryUserId: allocation.beneficiaryUserId, destinationId: input.allocations.find((item) => item.beneficiaryUserId === allocation.beneficiaryUserId)!.destinationId ?? null, organisationId: input.organisationId, countryNodeId: input.countryNodeId, amount: new Prisma.Decimal(allocation.amount), currency: input.currency, status: 'PENDING' } });
      await this.audit.recordActor(actor, { action: 'distribution.calculated', resourceType: 'Distribution', resourceId: created.id, organisationId: created.organisationId, countryNodeId: created.countryNodeId, metadata: { projectId: input.projectId, poolId: input.poolId, totalAmount: input.totalAmount, allocationCount: allocations.length, periodName, grossRevenue, eligibleCosts, netProfit, investorProfit, investorProfitSharePct: ratioApplied ? investorSharePct : null, managerProfit, performanceReportId: report?.reportId ?? null, poolSharePct: report?.poolSharePct ?? null, akadTermsId: terms?.id ?? null, lossOffset: outcome?.lossOffset ?? null, distributableNet: outcome?.distributableNet ?? null } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id: created.id }, include: { allocations: true } });
    });
  }

  /**
   * Records a period of a pool under akad terms whose result is not paid out: a loss, or a
   * profit fully absorbed by earlier losses. It goes through the same submit and approval
   * steps, and later profit is offset against it.
   */
  async recordPeriodResult(actor: AuthenticatedUser, input: RecordPeriodResultDto) {
    assertSettlementScope(actor, input, 'Distribution');
    const pool = await this.prisma.wealthPool.findUnique({ where: { poolId: input.poolId }, select: { poolId: true, projectId: true, status: true, currency: true, organisationId: true, countryNodeId: true } });
    if (!pool || pool.projectId !== input.projectId) throw new NotFoundException('Pool not found for this project.');
    assertSettlementScope(actor, pool, 'Pool');
    if (pool.currency !== input.currency) throw new BadRequestException('Currency does not match the pool.');
    const terms = await this.prisma.poolAkadTerms.findFirst({ where: { poolId: input.poolId }, orderBy: { version: 'desc' } });
    if (!terms) throw new BadRequestException('Period results are recorded for pools with akad terms.');
    const report = await this.reportFigures(pool, input.year, input.quarter);
    if (report.problem !== null) throw new BadRequestException(report.problem);
    const periodName = report.periodName;
    if (await this.prisma.distribution.findFirst({ where: { poolId: input.poolId, periodName, ...OPEN_RESULT } })) throw new BadRequestException('A result already exists for this period.');
    // Even with no profit to share, the PDP sent the period's income: the rent and costs are paid from it (there is
    // no fee without profit), so the result still goes through approval and is processed.
    const context = await this.splitFor(this.prisma, pool, report, input.year, input.quarter, Number(terms.investorProfitSharePct));
    const { split } = context;
    if (split.outcome.distributableNet > 0) throw new BadRequestException(`This period has ${split.outcome.distributableNet.toFixed(2)} of profit to share. Create a distribution instead.`);
    if (split.problems.length) throw new BadRequestException(split.problems[0]);
    const kind = split.kind;
    const rows = await this.splitRows(context, pool.countryNodeId, new Map());
    return this.prisma.$transaction(async (tx) => {
      await this.assertOutcomeUnchanged(tx, input.poolId, split.net, 0);
      const created = await tx.distribution.create({ data: { kind, projectId: input.projectId, poolId: input.poolId, organisationId: input.organisationId, countryNodeId: input.countryNodeId, totalAmount: new Prisma.Decimal(0), currency: input.currency, periodName, grossRevenue: new Prisma.Decimal(report.grossRevenue), eligibleCosts: new Prisma.Decimal(report.eligibleCosts), performanceReportId: report.reportId, poolSharePct: new Prisma.Decimal(report.poolSharePct), netProfit: new Prisma.Decimal(split.net), investorProfit: new Prisma.Decimal(0), distributableNet: new Prisma.Decimal(0), lossOffset: new Prisma.Decimal(split.outcome.lossOffset), akadTermsId: terms.id, investorProfitSharePct: terms.investorProfitSharePct, ...this.splitFields(split), status: 'CALCULATED', createdBy: actor.userId } });
      await this.createRows(tx, created, rows);
      await this.audit.recordActor(actor, { action: 'distribution.period_result', resourceType: 'Distribution', resourceId: created.id, organisationId: created.organisationId, countryNodeId: created.countryNodeId, metadata: { kind, poolId: input.poolId, periodName, grossRevenue: report.grossRevenue, eligibleCosts: report.eligibleCosts, performanceReportId: report.reportId, poolSharePct: report.poolSharePct, netResult: split.net, unrecoveredLossBefore: split.outcome.unrecoveredLoss, lossOffset: split.outcome.lossOffset, akadTermsId: terms.id, platformFeePct: split.feePct, platformFee: split.platformFee, pdpCostRepayment: split.pdpCostRepayment, ownerRent: split.ownerRent } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id: created.id }, include: { allocations: true } });
    });
  }

  /** The platform fee the admin set, as a % of the net profit to share. */
  async currentPlatformFeePct() {
    const setting = await this.prisma.platformSetting.findUnique({ where: { key: PLATFORM_FEE_SETTING } });
    return platformFeePct(setting?.value);
  }

  /** The admin changes the platform fee. Distributions already calculated keep the fee they were made with. */
  async setPlatformFeePct(actor: AuthenticatedUser, pct: number) {
    if (actor.role !== 'Super Admin') throw new ForbiddenException('Only a Super Admin changes the platform fee.');
    const value = round2(pct);
    if (!Number.isFinite(value) || value < 0 || value > 20) throw new BadRequestException('The platform fee must be between 0% and 20%.');
    const before = await this.currentPlatformFeePct();
    await this.prisma.platformSetting.upsert({ where: { key: PLATFORM_FEE_SETTING }, create: { key: PLATFORM_FEE_SETTING, value: String(value), updatedBy: actor.userId }, update: { value: String(value), updatedBy: actor.userId } });
    await this.audit.recordActor(actor, { action: 'settlement.platform_fee.update', resourceType: 'PlatformSetting', resourceId: PLATFORM_FEE_SETTING, organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { before, after: value } });
    return { platformFeePct: value };
  }

  /**
   * Everything the settlement split needs for a pool's quarter: settled capital, the investors' profit-share
   * beneficiaries, the project's approved smart contracts with asset owners, the PDP and the platform fee.
   */
  private async splitFor(client: Prisma.TransactionClient | PrismaService, pool: { poolId: string; projectId: string; currency: string }, report: { grossRevenue: number; eligibleCosts: number; poolSharePct: number }, year: number, quarter: number, investorSharePct: number) {
    const [contributions, engagements, project, prior, feePct] = await Promise.all([
      client.investmentContribution.findMany({ where: { poolId: pool.poolId, status: 'POSTED', currency: pool.currency }, select: { investorUserId: true, amount: true } }),
      client.assetEngagement.findMany({ where: { projectId: pool.projectId, status: 'APPROVED' }, select: { id: true, akad: true, terms: true, startDate: true, endDate: true, asset: { select: { ownerUserId: true } } } }),
      client.project.findUniqueOrThrow({ where: { projectId: pool.projectId }, select: { projectSponsorId: true } }),
      this.priorResults(client, pool.poolId),
      this.currentPlatformFeePct(),
    ]);
    const capital = new Map<string, number>();
    contributions.forEach((item) => capital.set(item.investorUserId, (capital.get(item.investorUserId) || 0) + Number(item.amount)));
    const named = capital.size ? await client.estateBeneficiary.findMany({ where: { ownerUserId: { in: [...capital.keys()] }, distributionType: 'Profit Share', allocationPercent: { not: null } }, orderBy: { createdAt: 'asc' }, select: { id: true, ownerUserId: true, name: true, allocationPercent: true } }) : [];
    const beneficiaries = new Map<string, InvestorBeneficiary[]>();
    named.forEach((row) => beneficiaries.set(row.ownerUserId, [...(beneficiaries.get(row.ownerUserId) ?? []), { beneficiaryId: row.id, sharePct: Number(row.allocationPercent) }]));
    const problems: string[] = [];
    const owners: OwnerTerms[] = [];
    for (const engagement of engagements) {
      const overlap = quarterOverlap(year, quarter, engagement.startDate, engagement.endDate);
      if (overlap <= 0) continue;
      const terms = (engagement.terms ?? {}) as EngagementTerms;
      if (terms.currency && terms.currency !== pool.currency) { problems.push(`Smart contract ${engagement.id} is in ${terms.currency} but the pool is in ${pool.currency}.`); continue; }
      if (engagement.akad === 'IJARAH') {
        const monthly = offerMetrics('IJARAH', terms, engagement.startDate, engagement.endDate, null, null).monthlyRent ?? 0;
        // The pool's part of the quarter's rent: the months the contract runs in it, times the pool's share of the project.
        owners.push({ engagementId: engagement.id, ownerUserId: engagement.asset.ownerUserId, akad: 'IJARAH', rent: round2(monthly * 3 * overlap * (report.poolSharePct / 100)) });
      } else if (engagement.akad === 'MUSHARAKAH') {
        owners.push({ engagementId: engagement.id, ownerUserId: engagement.asset.ownerUserId, akad: 'MUSHARAKAH', profitSharePct: terms.profitSharePct ?? 0 });
      }
    }
    const split = settlementSplit({ grossRevenue: report.grossRevenue, eligibleCosts: report.eligibleCosts, feePct, investorSharePct, prior, owners, capital, beneficiaries });
    split.problems.unshift(...problems);
    return { split, sponsorUserId: project.projectSponsorId, beneficiaryNames: new Map(named.map((row) => [row.id, row.name])) };
  }

  /** The split's totals, as stored on the distribution. */
  private splitFields(split: SplitResult) {
    const owner = round2(split.ownerRent.reduce((sum, item) => sum + item.amount, 0) + split.ownerProfit.reduce((sum, item) => sum + item.amount, 0));
    return {
      managerProfit: new Prisma.Decimal(split.managerProfit), platformFeePct: new Prisma.Decimal(split.feePct), platformFee: new Prisma.Decimal(split.platformFee),
      pdpCostRepayment: new Prisma.Decimal(split.pdpCostRepayment), ownerPayout: new Prisma.Decimal(owner), pdpProfit: new Prisma.Decimal(split.pdpProfit),
    };
  }

  /**
   * The verified payout account each payee can be paid into now, or why not. Accounts are the payee's own
   * (for a beneficiary, the one their investor added for them) in the pool's country.
   */
  private async accountStates(client: Prisma.TransactionClient | PrismaService, countryNodeId: string, userIds: string[], beneficiaryIds: string[]) {
    const rows = await client.payoutDestination.findMany({
      where: { countryNodeId, status: { in: ['VERIFIED', 'PENDING_VERIFICATION'] }, OR: [...(userIds.length ? [{ ownerUserId: { in: userIds }, estateBeneficiaryId: null }] : []), ...(beneficiaryIds.length ? [{ estateBeneficiaryId: { in: beneficiaryIds } }] : [])] },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }], select: { id: true, ownerUserId: true, estateBeneficiaryId: true, provider: true, maskedReference: true, status: true, cooldownUntil: true },
    });
    const now = new Date();
    const state = (mine: typeof rows): AccountState => {
      const ready = mine.find((row) => row.status === 'VERIFIED' && (!row.cooldownUntil || row.cooldownUntil <= now));
      return { destination: ready ? { id: ready.id, provider: ready.provider, maskedReference: ready.maskedReference } : null, issue: ready ? null : mine.some((row) => row.status === 'VERIFIED') ? 'COOLING_OFF' : mine.length ? 'NOT_VERIFIED' : 'NO_ACCOUNT' };
    };
    return {
      user: (userId: string) => state(rows.filter((row) => row.ownerUserId === userId && !row.estateBeneficiaryId)),
      beneficiary: (beneficiaryId: string) => state(rows.filter((row) => row.estateBeneficiaryId === beneficiaryId)),
    };
  }

  /**
   * The shares a split pays, each with the account it goes to (or none: it is then held until one is verified).
   * Investors' accounts come from the screen (checked by the caller); everyone else's are looked up here.
   */
  private async splitRows(context: { split: SplitResult; sponsorUserId: string }, countryNodeId: string, investorDestinations: Map<string, string | null>): Promise<SplitRow[]> {
    const { split, sponsorUserId } = context;
    const ownerIds = [...split.ownerRent, ...split.ownerProfit].map((item) => item.ownerUserId);
    const beneficiaryIds = split.investors.flatMap((investor) => investor.beneficiaries.map((item) => item.beneficiaryId));
    const accounts = await this.accountStates(this.prisma, countryNodeId, [sponsorUserId, ...ownerIds], beneficiaryIds);
    const rows: SplitRow[] = [];
    for (const investor of split.investors) {
      rows.push({ recipientType: 'INVESTOR', beneficiaryUserId: investor.userId, destinationId: investorDestinations.get(investor.userId) ?? null, amount: investor.keeps });
      for (const item of investor.beneficiaries) rows.push({ recipientType: 'BENEFICIARY', beneficiaryUserId: investor.userId, estateBeneficiaryId: item.beneficiaryId, destinationId: accounts.beneficiary(item.beneficiaryId).destination?.id ?? null, amount: item.amount });
    }
    const pdpAccount = accounts.user(sponsorUserId).destination?.id ?? null;
    rows.push({ recipientType: 'PDP_COSTS', beneficiaryUserId: sponsorUserId, destinationId: pdpAccount, amount: split.pdpCostRepayment });
    rows.push({ recipientType: 'PDP_PROFIT', beneficiaryUserId: sponsorUserId, destinationId: pdpAccount, amount: split.pdpProfit });
    for (const item of split.ownerRent) rows.push({ recipientType: 'OWNER_RENT', beneficiaryUserId: item.ownerUserId, assetEngagementId: item.engagementId, destinationId: accounts.user(item.ownerUserId).destination?.id ?? null, amount: item.amount });
    for (const item of split.ownerProfit) rows.push({ recipientType: 'OWNER_PROFIT', beneficiaryUserId: item.ownerUserId, assetEngagementId: item.engagementId, destinationId: accounts.user(item.ownerUserId).destination?.id ?? null, amount: item.amount });
    return rows.filter((row) => row.amount > 0);
  }

  private async createRows(tx: Prisma.TransactionClient, distribution: { id: string; organisationId: string; countryNodeId: string; currency: string }, rows: SplitRow[]) {
    for (const row of rows) {
      await tx.distributionAllocation.create({ data: { distributionId: distribution.id, recipientType: row.recipientType, beneficiaryUserId: row.beneficiaryUserId, estateBeneficiaryId: row.estateBeneficiaryId ?? null, assetEngagementId: row.assetEngagementId ?? null, destinationId: row.destinationId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, amount: new Prisma.Decimal(row.amount), currency: distribution.currency, status: 'PENDING' } });
    }
  }

  /**
   * A profit distribution under the settlement split. The investors' shares the screen sends must match the
   * server's; the fee, the PDP's costs and share, the asset owners' rent and share and the beneficiaries' parts
   * are worked out here.
   */
  private async createSplit(actor: AuthenticatedUser, input: CreateDistributionDto, pool: { poolId: string; projectId: string; currency: string; organisationId: string; countryNodeId: string }, terms: { id: string; investorProfitSharePct: Prisma.Decimal }) {
    if (input.year === undefined || input.quarter === undefined) throw new BadRequestException('Choose the quarter: profit is shared from the project\'s verified quarterly performance report.');
    const report = await this.reportFigures(pool, input.year, input.quarter);
    if (report.problem !== null) throw new BadRequestException(report.problem);
    const investorSharePct = Number(terms.investorProfitSharePct);
    if (input.investorProfitSharePercent !== undefined && input.investorProfitSharePercent !== investorSharePct) throw new BadRequestException(`This pool's akad fixes the investor profit share at ${investorSharePct}%.`);
    const periodName = report.periodName;
    if (await this.prisma.distribution.findFirst({ where: { projectId: input.projectId, poolId: pool.poolId, periodName, ...OPEN_RESULT } })) throw new BadRequestException('A distribution already exists for this period.');
    const context = await this.splitFor(this.prisma, pool, report, input.year, input.quarter, investorSharePct);
    const { split } = context;
    if (!split.investors.length) throw new BadRequestException('No settled investments are eligible for this distribution.');
    if (split.problems.length) throw new BadRequestException(split.problems[0]);
    if (split.outcome.distributableNet <= 0) throw new BadRequestException(`Nothing to distribute: this period's result is offset by ${split.outcome.unrecoveredLoss.toFixed(2)} of unrecovered losses. Record it as a period result instead.`);
    const byInvestor = new Map(split.investors.map((investor) => [investor.userId, investor]));
    if (new Set(input.allocations.map((allocation) => allocation.beneficiaryUserId)).size !== input.allocations.length) throw new BadRequestException('A beneficiary may only appear once in a distribution.');
    for (const allocation of input.allocations) {
      const investor = byInvestor.get(allocation.beneficiaryUserId);
      if (!investor) throw new BadRequestException(`Beneficiary ${allocation.beneficiaryUserId} has no settled investment in this pool.`);
      if (allocation.amount !== undefined && Math.abs(allocation.amount - investor.amount) > 0.01) throw new BadRequestException(`Allocation for ${allocation.beneficiaryUserId} does not match the server-calculated entitlement.`);
    }
    if (input.allocations.length !== split.investors.length) throw new BadRequestException('Every investor with settled capital in the pool must receive their share.');
    if (Math.abs(input.totalAmount - split.investorProfit) > 0.01) throw new BadRequestException('Distribution allocations must equal the calculated investor profit.');
    const chosen = input.allocations.flatMap((allocation) => (allocation.destinationId ? [allocation.destinationId] : []));
    const destinations = chosen.length ? await this.prisma.payoutDestination.findMany({ where: { id: { in: chosen }, countryNodeId: input.countryNodeId, status: 'VERIFIED', estateBeneficiaryId: null } }) : [];
    for (const allocation of input.allocations) {
      if (!allocation.destinationId) continue;
      const destination = destinations.find((item) => item.id === allocation.destinationId);
      if (!destination || destination.ownerUserId !== allocation.beneficiaryUserId || (destination.cooldownUntil && destination.cooldownUntil > new Date())) throw new BadRequestException(`Payout destination for ${allocation.beneficiaryUserId} is not verified or is still in its cooling-off period.`);
    }
    const rows = await this.splitRows(context, pool.countryNodeId, new Map(input.allocations.map((allocation) => [allocation.beneficiaryUserId, allocation.destinationId ?? null])));
    return this.prisma.$transaction(async (tx) => {
      await this.assertOutcomeUnchanged(tx, pool.poolId, split.net, split.outcome.distributableNet);
      const created = await tx.distribution.create({ data: { kind: 'PROFIT', distributableNet: new Prisma.Decimal(split.outcome.distributableNet), lossOffset: new Prisma.Decimal(split.outcome.lossOffset), projectId: input.projectId, poolId: pool.poolId, organisationId: input.organisationId, countryNodeId: input.countryNodeId, totalAmount: new Prisma.Decimal(split.investorProfit), currency: input.currency, periodName, grossRevenue: new Prisma.Decimal(report.grossRevenue), eligibleCosts: new Prisma.Decimal(report.eligibleCosts), netProfit: new Prisma.Decimal(split.net), investorProfit: new Prisma.Decimal(split.investorProfit), akadTermsId: terms.id, investorProfitSharePct: new Prisma.Decimal(investorSharePct), performanceReportId: report.reportId, poolSharePct: new Prisma.Decimal(report.poolSharePct), ...this.splitFields(split), status: 'CALCULATED', createdBy: actor.userId } });
      await this.createRows(tx, created, rows);
      await this.audit.recordActor(actor, { action: 'distribution.calculated', resourceType: 'Distribution', resourceId: created.id, organisationId: created.organisationId, countryNodeId: created.countryNodeId, metadata: { projectId: input.projectId, poolId: pool.poolId, periodName, grossRevenue: report.grossRevenue, eligibleCosts: report.eligibleCosts, netProfit: split.net, investorProfit: split.investorProfit, investorProfitSharePct: investorSharePct, managerProfit: split.managerProfit, performanceReportId: report.reportId, poolSharePct: report.poolSharePct, akadTermsId: terms.id, lossOffset: split.outcome.lossOffset, distributableNet: split.outcome.distributableNet, platformFeePct: split.feePct, platformFee: split.platformFee, pdpCostRepayment: split.pdpCostRepayment, pdpProfit: split.pdpProfit, ownerRent: split.ownerRent, ownerProfit: split.ownerProfit, shares: rows.length } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id: created.id }, include: { allocations: true } });
    });
  }

  private async priorResults(client: Prisma.TransactionClient | PrismaService, poolId: string): Promise<PriorResult[]> {
    const rows = await client.distribution.findMany({ where: { poolId, ...COUNTED_RESULT }, select: { kind: true, netProfit: true, distributableNet: true } });
    return rows.map((row) => ({ kind: row.kind, netProfit: Number(row.netProfit ?? 0), distributableNet: row.distributableNet === null ? null : Number(row.distributableNet) }));
  }

  /** Re-checks the offset under a pool lock, so two results recorded at once cannot both use the same history. */
  private async assertOutcomeUnchanged(tx: Prisma.TransactionClient, poolId: string, net: number, expectedDistributable: number) {
    await tx.$queryRaw`SELECT "poolId" FROM "WealthPool" WHERE "poolId" = ${poolId} FOR UPDATE`;
    if (periodOutcome(await this.priorResults(tx, poolId), net).distributableNet !== expectedDistributable) throw new ConflictException('Another period result was recorded for this pool meanwhile. Recalculate and try again.');
  }

  async submit(actor: AuthenticatedUser, id: string) {
    const distribution = await this.get(actor, id);
    if (distribution.status !== 'CALCULATED') throw new BadRequestException('Only calculated distributions can be submitted.');
    return this.transition(actor, distribution, 'PENDING_APPROVAL', 'distribution.submit');
  }

  async approve(actor: AuthenticatedUser, id: string, comment?: string) {
    const distribution = await this.get(actor, id);
    if (distribution.createdBy === actor.userId) throw new ForbiddenException('The distribution creator cannot approve the same distribution.');
    if (distribution.status !== 'PENDING_APPROVAL') throw new BadRequestException('Only distributions pending approval can be approved.');
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.distribution.updateMany({ where: { id, status: 'PENDING_APPROVAL', version: distribution.version }, data: { status: 'APPROVED', approvedBy: actor.userId, approvedAt: new Date(), version: { increment: 1 } } });
      if (!claimed.count) throw new BadRequestException('Distribution changed concurrently.');
      await tx.distributionApproval.create({ data: { distributionId: id, reviewerId: actor.userId, decision: 'APPROVED', comment } });
      await this.audit.recordActor(actor, { action: 'distribution.approve', resourceType: 'Distribution', resourceId: id, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { comment: comment || null } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id }, include: { allocations: true } });
    });
  }

  async reject(actor: AuthenticatedUser, id: string, comment: string) {
    const distribution = await this.get(actor, id);
    if (!comment.trim()) throw new BadRequestException('A rejection comment is required.');
    if (!['CALCULATED', 'PENDING_APPROVAL'].includes(distribution.status)) throw new BadRequestException('This distribution cannot be rejected in its current state.');
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.distribution.updateMany({ where: { id, status: distribution.status, version: distribution.version }, data: { status: 'REJECTED', rejectedBy: actor.userId, rejectedAt: new Date(), version: { increment: 1 } } });
      if (!claimed.count) throw new BadRequestException('Distribution changed concurrently.');
      await tx.distributionApproval.create({ data: { distributionId: id, reviewerId: actor.userId, decision: 'REJECTED', comment } });
      await this.audit.recordActor(actor, { action: 'distribution.reject', resourceType: 'Distribution', resourceId: id, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { comment } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id }, include: { allocations: true } });
    });
  }

  async process(actor: AuthenticatedUser, id: string) {
    const distribution = await this.get(actor, id);
    if (distribution.status !== 'APPROVED') throw new BadRequestException('Only approved distributions can be processed.');
    const split = distribution.platformFeePct !== null && distribution.platformFeePct !== undefined;
    if (distribution.kind !== 'PROFIT' && !split) throw new BadRequestException(`A recorded ${distribution.kind} result has nothing to pay out.`);
    const books = postingOnBehalfOf(actor, distribution);
    // Under the split everything is paid from the period's income: the fee, costs, rent and every share.
    const required = payoutTotal(distribution);
    if (distribution.poolId) {
      const pool = await this.prisma.wealthPool.findUnique({ where: { poolId: distribution.poolId }, select: { poolId: true, organisationId: true, countryNodeId: true, currency: true } });
      const available = pool ? (await this.profitFunds(pool)).available : 0;
      if (available + 0.005 < required) throw new BadRequestException(split
        ? `Record the income the PDP sent for this pool first: ${available.toFixed(2)} of income is available to pay ${required.toFixed(2)} (fee, costs and shares).`
        : `Record the project income received for this pool first: ${available.toFixed(2)} of income is available to pay ${required.toFixed(2)} in profit.`);
    }
    const source = await this.ledger.ensureAccount(books, { accountCode: `POOL-${distribution.poolId || distribution.projectId}-CASH-${distribution.currency}`, accountType: 'ASSET', ownerType: distribution.poolId ? 'POOL' : 'PROJECT', ownerId: distribution.poolId || distribution.projectId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, currency: distribution.currency });
    const sourceBalance = await this.ledger.getBalance(books, source.id);
    if (sourceBalance.balance + 0.005 < required) throw new BadRequestException('Distribution exceeds the available pool balance.');
    const allocations = distribution.allocations;
    // A share whose account is missing, or was suspended (estate case) or removed since it was calculated, is held:
    // it is credited to the payee in the books now, and sent once they have a verified account.
    const payable = (allocation: (typeof allocations)[number]) => Boolean(allocation.destination && allocation.destination.status === 'VERIFIED');
    const held = allocations.filter((allocation) => !payable(allocation));
    const beneficiaries = await Promise.all(allocations.map(async (allocation) => this.ledger.ensureAccount(books, allocation.estateBeneficiaryId
      ? { accountCode: `BENEFICIARY-${allocation.estateBeneficiaryId}-PAYABLE-${distribution.currency}`, accountType: 'ASSET', ownerType: 'BENEFICIARY', ownerId: allocation.estateBeneficiaryId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, currency: distribution.currency }
      : await investorCashAccount(this.prisma, allocation.beneficiaryUserId, distribution.organisationId, distribution.countryNodeId, distribution.currency))));
    const platformFee = Number(distribution.platformFee ?? 0);
    // Same kind of account as an investor's: what the trust account owes the platform, raised by each fee (a debit).
    const feeAccount = platformFee > 0 ? await this.ledger.ensureAccount(books, { accountCode: `ORG-${distribution.organisationId}-PLATFORM-FEE-${distribution.currency}`, accountType: 'ASSET', ownerType: 'PLATFORM', ownerId: 'PLATFORM', organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, currency: distribution.currency }) : null;
    const processed = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.distribution.updateMany({ where: { id, status: 'APPROVED', version: distribution.version }, data: { status: 'PROCESSING', processedAt: new Date(), version: { increment: 1 } } });
      if (!claimed.count) throw new BadRequestException('Distribution changed concurrently.');
      // Only the fee to keep (or nothing at all): no payout to wait for.
      if (!allocations.length) await tx.distribution.update({ where: { id }, data: { status: 'SETTLED', settledAt: new Date() } });
      for (let index = 0; index < allocations.length; index += 1) {
        const allocation = allocations[index];
        const what = SHARE_LABEL[allocation.recipientType as RecipientType] ?? SHARE_LABEL.INVESTOR;
        const ledger = await this.ledger.postInTransaction(tx, books, { transactionType: 'DISTRIBUTION', referenceType: 'DistributionAllocation', referenceId: allocation.id, currency: distribution.currency, description: `${distribution.periodName} ${what}`, idempotencyKey: `distribution:${distribution.id}:${allocation.id}`, entries: [{ accountId: beneficiaries[index].id, direction: 'DEBIT', amount: Number(allocation.amount), description: what }, { accountId: source.id, direction: 'CREDIT', amount: Number(allocation.amount), description: 'Pool distribution' }] });
        await tx.distributionAllocation.update({ where: { id: allocation.id }, data: { ledgerTransactionId: ledger.id, status: 'QUEUED' } });
        if (!payable(allocation)) { await tx.distributionAllocation.update({ where: { id: allocation.id }, data: { status: 'HELD' } }); continue; }
        await tx.payoutInstruction.create({ data: { allocationId: allocation.id, destinationId: allocation.destinationId, beneficiaryUserId: allocation.beneficiaryUserId, destinationHash: allocation.destination?.destinationHash, amount: allocation.amount, currency: distribution.currency, idempotencyKey: `payout:${allocation.id}`, status: 'QUEUED' } });
      }
      if (feeAccount) {
        // The platform's fee, kept by the Settlement Officer from the profit before it is shared.
        await this.ledger.postInTransaction(tx, books, { transactionType: 'PLATFORM_FEE', referenceType: 'Distribution', referenceId: id, currency: distribution.currency, description: `${distribution.periodName} platform fee (${Number(distribution.platformFeePct)}% of the profit)`, idempotencyKey: `platform-fee:${id}`, entries: [{ accountId: feeAccount.id, direction: 'DEBIT', amount: platformFee, description: 'Platform fee' }, { accountId: source.id, direction: 'CREDIT', amount: platformFee, description: 'Platform fee from the pool income' }] });
      }
      const managerProfit = Number(distribution.managerProfit ?? 0);
      // Before the split the PDP kept the manager's share; under the split it is paid out as shares above.
      if (managerProfit > 0 && distribution.poolId && !split) {
        // A memorandum entry: the manager's share under the akad, kept by the PDP outside the trust account. No cash moves.
        const [shareAccount, retainedAccount] = await Promise.all([
          this.ledger.ensureAccount(books, { accountCode: `POOL-${distribution.poolId}-MANAGER-SHARE-${distribution.currency}`, accountType: 'EQUITY', ownerType: 'POOL', ownerId: distribution.poolId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, currency: distribution.currency }),
          this.ledger.ensureAccount(books, { accountCode: `ORG-${distribution.organisationId}-MANAGER-PROFIT-RETAINED-${distribution.currency}`, accountType: 'LIABILITY', ownerType: 'ORGANISATION', ownerId: distribution.organisationId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, currency: distribution.currency }),
        ]);
        await this.ledger.postInTransaction(tx, books, { transactionType: 'MANAGER_PROFIT_SHARE', referenceType: 'Distribution', referenceId: id, currency: distribution.currency, description: `${distribution.periodName} manager's share under the akad (kept by the PDP)`, idempotencyKey: `manager-share:${id}`, entries: [{ accountId: shareAccount.id, direction: 'DEBIT', amount: managerProfit, description: 'Manager (mudarib) share of profit' }, { accountId: retainedAccount.id, direction: 'CREDIT', amount: managerProfit, description: 'Kept by the PDP outside the trust account' }] });
      }
      await this.audit.recordActor(actor, { action: 'distribution.process', resourceType: 'Distribution', resourceId: id, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { allocationCount: allocations.length, heldCount: held.length, managerProfit: managerProfit || null, platformFee: platformFee || null, payoutProvider: 'MANUAL_BANK_FILE' } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id }, include: { allocations: { include: { payoutInstruction: true } } } });
    });
    const heldOwn = held.filter((allocation) => !allocation.estateBeneficiaryId);
    if (heldOwn.length) {
      await this.notifications?.notifyUsers([...new Set(heldOwn.map((allocation) => allocation.beneficiaryUserId))], {
        type: 'DISTRIBUTION', title: 'Your payment is waiting for a bank account',
        message: `Your payment from ${distribution.periodName} is credited to you and is waiting for a verified bank account. Add or check your payout account in Profile; it is sent once the account is verified.`,
        resourceType: 'Distribution', resourceId: id, dedupeKey: `distribution-held:${id}`,
      });
    }
    const heldForBeneficiaries = held.filter((allocation) => allocation.estateBeneficiaryId);
    if (heldForBeneficiaries.length) {
      await this.notifications?.notifyUsers([...new Set(heldForBeneficiaries.map((allocation) => allocation.beneficiaryUserId))], {
        type: 'DISTRIBUTION', title: "A beneficiary's share is waiting for a bank account",
        message: `Part of your profit from ${distribution.periodName} goes to a beneficiary you named, who has no verified bank account yet. Add their account in Beneficiaries; it is sent once the account is verified.`,
        resourceType: 'Distribution', resourceId: id, dedupeKey: `distribution-held-beneficiary:${id}`,
      });
    }
    return processed;
  }

  async submitPayout(actor: AuthenticatedUser, payoutId: string, providerReference: string) {
    const payout = await this.getPayout(actor, payoutId);
    if (payout.status !== 'QUEUED') throw new BadRequestException('Only queued payouts can be submitted.');
    await this.assertDestinationUsable(payout.destinationId);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.payoutInstruction.updateMany({ where: { id: payoutId, status: 'QUEUED' }, data: { status: 'SUBMITTED', providerReference, submittedAt: new Date(), submittedBy: actor.userId } });
      if (!updated.count) throw new BadRequestException('Payout changed concurrently.');
      await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { status: 'SUBMITTED' } });
      await this.audit.recordActor(actor, { action: 'payout.submit', resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: payout.allocation.distribution.organisationId, countryNodeId: payout.allocation.distribution.countryNodeId, metadata: { provider: payout.provider, providerReference } }, tx);
      return tx.payoutInstruction.findUniqueOrThrow({ where: { id: payoutId } });
    });
  }

  /**
   * Confirms a payout reached the investor. It needs evidence: the bank's proof of payment, or the bank statement line
   * it was matched to. And it is confirmed by a different officer from the one who marked it sent.
   */
  async settlePayout(actor: AuthenticatedUser, payoutId: string, evidence: { proof?: Express.Multer.File; statement?: { line: number; description?: string; statementName?: string } } = {}) {
    const payout = await this.getPayout(actor, payoutId);
    if (payout.status !== 'SUBMITTED') throw new BadRequestException('Only submitted payouts can be settled.');
    if (payout.submittedBy && payout.submittedBy === actor.userId) throw new ForbiddenException('You marked this payout as sent, so another settlement officer must confirm the money arrived.');
    let settlementProofId: string | null = null;
    let settlementNote: string | null = null;
    if (evidence.statement) {
      settlementNote = `Bank statement${evidence.statement.statementName ? ` ${evidence.statement.statementName}` : ''}, line ${evidence.statement.line}${evidence.statement.description ? `: ${evidence.statement.description}` : ''}`.slice(0, 500);
    } else if (evidence.proof) {
      settlementProofId = await this.storeSettlementProof(actor, payout.allocation.distribution.countryNodeId, evidence.proof);
    } else {
      throw new BadRequestException('Attach the bank\'s proof that the money was paid (the transfer confirmation or the statement page), or settle it from the bank statement.');
    }
    const settled = await this.prisma.$transaction(async (tx) => {
      // Conditional on SUBMITTED so a provider webhook handled at the same moment cannot also change it.
      const claimed = await tx.payoutInstruction.updateMany({ where: { id: payoutId, status: 'SUBMITTED' }, data: { status: 'SETTLED', settledAt: new Date(), settledBy: actor.userId, settlementProofId, settlementNote } });
      if (!claimed.count) throw new BadRequestException('Payout changed concurrently.');
      const distribution = await this.completeSettlement(tx, payout);
      await this.audit.recordActor(actor, { action: 'payout.settle', resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { distributionId: distribution.id, distributionStatus: distribution.status, sentBy: payout.submittedBy, settlementProofId, settlementNote } }, tx);
      return distribution;
    });
    await this.notifySettled(payout);
    return settled;
  }

  /** After a payout is settled: its allocation follows, and the distribution is settled once every payout is. */
  private async completeSettlement(tx: Prisma.TransactionClient, payout: { allocationId: string; allocation: { distributionId: string } }) {
    await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { status: 'SETTLED' } });
    const [pending, held] = await Promise.all([
      tx.payoutInstruction.count({ where: { allocation: { distributionId: payout.allocation.distributionId }, status: { not: 'SETTLED' } } }),
      tx.distributionAllocation.count({ where: { distributionId: payout.allocation.distributionId, status: 'HELD' } }),
    ]);
    return pending === 0 && held === 0
      ? tx.distribution.update({ where: { id: payout.allocation.distributionId }, data: { status: 'SETTLED', settledAt: new Date(), version: { increment: 1 } } })
      : tx.distribution.findUniqueOrThrow({ where: { id: payout.allocation.distributionId } });
  }

  private async notifySettled(payout: { id: string; allocation: { beneficiaryUserId: string; amount: Prisma.Decimal; currency: string; distribution: { periodName: string } } }) {
    await this.notifications?.notifyUsers([payout.allocation.beneficiaryUserId], {
      type: 'DISTRIBUTION', title: 'Profit paid to your bank account',
      message: `${formatAmount(payout.allocation.amount, payout.allocation.currency)} from ${payout.allocation.distribution.periodName} was paid to your verified bank account.`,
      resourceType: 'PayoutInstruction', resourceId: payout.id, dedupeKey: `payout-settled:${payout.id}`,
    });
  }

  /** Stores the bank's proof of payment once; a bulk transfer's one confirmation can cover several payouts. */
  private async storeSettlementProof(actor: AuthenticatedUser, countryNodeId: string, file: Express.Multer.File) {
    if (file.size > MAX_PROOF_BYTES) throw new BadRequestException('The proof file is larger than 15 MB.');
    const mimeType = detectDocumentType(file.buffer);
    if (!mimeType) throw new BadRequestException('The proof is not a valid PDF, JPG or PNG.');
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await this.prisma.payoutSettlementProof.findFirst({ where: { countryNodeId, sha256 }, select: { id: true } });
    if (existing) return existing.id;
    const created = await this.prisma.payoutSettlementProof.create({ data: { countryNodeId, fileName: file.originalname.slice(0, 200), mimeType, fileSize: file.size, fileContent: new Uint8Array(file.buffer), sha256, uploadedBy: actor.userId }, select: { id: true } });
    return created.id;
  }

  async downloadSettlementProof(actor: AuthenticatedUser, payoutId: string) {
    const payout = await this.getPayout(actor, payoutId);
    if (!payout.settlementProofId) throw new NotFoundException('This payout was settled without a proof file (from the bank statement or by the payment provider).');
    const proof = await this.prisma.payoutSettlementProof.findUniqueOrThrow({ where: { id: payout.settlementProofId }, select: { fileName: true, mimeType: true, fileContent: true } });
    await this.audit.recordActor(actor, { action: 'payout.proof_opened', resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: payout.allocation.distribution.organisationId, countryNodeId: payout.allocation.distribution.countryNodeId });
    return proof;
  }

  /** Sends a held share once the investor (or their estate) has a verified account past its cooling-off. */
  async releaseHeldAllocation(actor: AuthenticatedUser, allocationId: string) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators send held shares.');
    const allocation = await this.prisma.distributionAllocation.findUnique({ where: { id: allocationId }, include: { distribution: true } });
    if (!allocation) throw new NotFoundException('Share not found.');
    assertSettlementScope(actor, allocation.distribution, 'Distribution');
    if (allocation.status !== 'HELD') throw new BadRequestException('Only a held share can be sent.');
    return this.prisma.$transaction(async (tx) => {
      const destination = await this.readyDestination(tx, { ownerUserId: allocation.beneficiaryUserId, estateBeneficiaryId: allocation.estateBeneficiaryId }, allocation.distribution.countryNodeId);
      if (!destination) throw new BadRequestException(allocation.estateBeneficiaryId ? 'The beneficiary has no verified payout account past its 48-hour wait yet. Send it once one is verified.' : 'The investor has no verified payout account past its 48-hour wait yet. Send it once one is verified.');
      const claimed = await tx.distributionAllocation.updateMany({ where: { id: allocationId, status: 'HELD' }, data: { status: 'QUEUED', destinationId: destination.id } });
      if (!claimed.count) throw new BadRequestException('This share changed meanwhile. Reload to see it.');
      await tx.payoutInstruction.create({ data: { allocationId, destinationId: destination.id, beneficiaryUserId: allocation.beneficiaryUserId, destinationHash: destination.destinationHash, amount: allocation.amount, currency: allocation.currency, idempotencyKey: `payout:${allocationId}`, status: 'QUEUED' } });
      await this.audit.recordActor(actor, { action: 'distribution.held_released', resourceType: 'DistributionAllocation', resourceId: allocationId, organisationId: allocation.distribution.organisationId, countryNodeId: allocation.distribution.countryNodeId, metadata: { distributionId: allocation.distributionId, destinationId: destination.id } }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id: allocation.distributionId }, include: { allocations: { include: { payoutInstruction: true } } } });
    });
  }

  /** A payout is sent only to an account that is still verified: not one suspended for an estate case or removed by its owner. */
  private async assertDestinationUsable(destinationId: string | null) {
    if (!destinationId) return;
    const destination = await this.prisma.payoutDestination.findUnique({ where: { id: destinationId }, select: { status: true } });
    if (destination?.status !== 'VERIFIED') throw new BadRequestException('This payout account is no longer verified (suspended for an estate case, or removed by its owner). Mark the payout failed, then send it again once the investor or estate has a verified account.');
  }

  /** The payee's account to send a payout to now: verified, past its cooling-off, default first. A beneficiary's is their own. */
  private async readyDestination(tx: Prisma.TransactionClient, payee: { ownerUserId: string; estateBeneficiaryId: string | null }, countryNodeId: string) {
    const accounts = await tx.payoutDestination.findMany({ where: { ...(payee.estateBeneficiaryId ? { estateBeneficiaryId: payee.estateBeneficiaryId } : { ownerUserId: payee.ownerUserId, estateBeneficiaryId: null }), countryNodeId, status: 'VERIFIED' }, orderBy: [{ isDefault: 'desc' }, { verifiedAt: 'desc' }] });
    const now = new Date();
    return accounts.find((account) => !account.cooldownUntil || account.cooldownUntil <= now) ?? null;
  }

  async failPayout(actor: AuthenticatedUser, payoutId: string, reason: string) {
    const payout = await this.getPayout(actor, payoutId);
    if (!reason.trim()) throw new BadRequestException('Payout failure reason is required.');
    if (!['QUEUED', 'SUBMITTED'].includes(payout.status)) throw new BadRequestException('Only queued or submitted payouts can fail.');
    const failed = await this.prisma.$transaction(async (tx) => {
      if (!(await this.markFailedInTransaction(tx, actor, payout, reason))) throw new BadRequestException('Payout changed concurrently.');
      const distribution = await tx.distribution.update({ where: { id: payout.allocation.distributionId }, data: { status: 'FAILED', version: { increment: 1 } } });
      await this.audit.recordActor(actor, { action: 'payout.fail', resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { reason } }, tx);
      return distribution;
    });
    await this.notifications?.notifyUsers([payout.allocation.beneficiaryUserId], {
      type: 'DISTRIBUTION', title: 'Profit payout did not go through',
      message: `The payout of ${formatAmount(payout.allocation.amount, payout.allocation.currency)} from ${payout.allocation.distribution.periodName} failed: ${reason.trim()}. Check your payout bank account in Profile; settlement can send it again once it is corrected.`,
      resourceType: 'PayoutInstruction', resourceId: payoutId, dedupeKey: `payout-failed:${payoutId}:${Date.now()}`,
    });
    return failed;
  }

  /**
   * The one way a payout becomes FAILED (manual action or provider webhook). The status claim
   * (only from QUEUED or SUBMITTED) decides who reverses the ledger posting, so a payout is never
   * reversed twice and a settled payout is never reversed here. Returns false when nothing was claimed.
   */
  private async markFailedInTransaction(tx: Prisma.TransactionClient, actor: AuthenticatedUser, payout: { id: string; allocationId: string }, reason: string): Promise<boolean> {
    const claimed = await tx.payoutInstruction.updateMany({ where: { id: payout.id, status: { in: ['QUEUED', 'SUBMITTED'] } }, data: { status: 'FAILED', failureReason: reason } });
    if (!claimed.count) return false;
    // Read inside the transaction: a retry may have replaced the posting since the payout was loaded.
    const allocation = await tx.distributionAllocation.findUniqueOrThrow({ where: { id: payout.allocationId } });
    if (allocation.ledgerTransactionId) await this.ledger.reverseInTransaction(tx, postingOnBehalfOf(actor, await tx.distribution.findUniqueOrThrow({ where: { id: allocation.distributionId }, select: { organisationId: true, countryNodeId: true } })), allocation.ledgerTransactionId, `payout-failure:${payout.id}:${allocation.ledgerTransactionId}`, `Payout failure reversal for ${payout.id}`);
    await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { status: 'FAILED' } });
    return true;
  }

  async retryPayout(actor: AuthenticatedUser, payoutId: string) {
    const payout = await this.getPayout(actor, payoutId);
    if (!['FAILED', 'REVERSED'].includes(payout.status)) throw new BadRequestException('Only failed or reversed payouts can be sent again.');
    const reversedId = payout.allocation.ledgerTransactionId;
    // The failure reversed the pool-to-beneficiary posting; a retry must post it again before paying out.
    const original = reversedId ? await this.prisma.ledgerTransaction.findUnique({ where: { id: reversedId }, include: { entries: true } }) : null;
    const sourceEntry = original?.entries.find((entry) => entry.direction === 'CREDIT');
    if (sourceEntry) {
      const balance = await this.ledger.getBalance(postingOnBehalfOf(actor, payout.allocation.distribution), sourceEntry.accountId);
      if (balance.balance + 0.005 < Number(payout.amount)) throw new BadRequestException('The pool no longer has enough balance to retry this payout.');
    }
    return this.prisma.$transaction(async (tx) => {
      // The old account may have been suspended (estate case) or removed: send to the beneficiary's current verified account.
      const current = payout.destinationId ? await tx.payoutDestination.findUnique({ where: { id: payout.destinationId } }) : null;
      const destination = !current ? null : current.status === 'VERIFIED' ? current : await this.readyDestination(tx, { ownerUserId: payout.beneficiaryUserId, estateBeneficiaryId: payout.allocation.estateBeneficiaryId }, payout.allocation.distribution.countryNodeId);
      if (current && !destination) throw new BadRequestException('The beneficiary has no verified payout account past its cooling-off period yet. Send it again once one is verified.');
      const claimed = await tx.payoutInstruction.updateMany({ where: { id: payoutId, status: payout.status }, data: { status: 'QUEUED', providerReference: null, failureReason: null, submittedAt: null, settledAt: null, ...(destination ? { destinationId: destination.id, destinationHash: destination.destinationHash } : {}) } });
      if (!claimed.count) throw new BadRequestException('Payout changed concurrently.');
      if (destination && destination.id !== payout.destinationId) await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { destinationId: destination.id } });
      let ledgerTransactionId = reversedId;
      if (original) {
        const reposted = await this.ledger.postInTransaction(tx, postingOnBehalfOf(actor, payout.allocation.distribution), {
          transactionType: 'DISTRIBUTION',
          referenceType: 'DistributionAllocation',
          referenceId: payout.allocationId,
          currency: original.currency,
          description: `Payout retry for ${payoutId}`,
          // Chained to the reversed posting, so every fail/retry cycle gets its own key.
          idempotencyKey: `payout-retry:${payoutId}:${original.id}`,
          entries: original.entries.map((entry) => ({ accountId: entry.accountId, direction: entry.direction as 'DEBIT' | 'CREDIT', amount: Number(entry.amount), description: entry.description ?? 'Payout retry' })),
        });
        ledgerTransactionId = reposted.id;
      }
      await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { status: 'QUEUED', ledgerTransactionId } });
      const distribution = await tx.distribution.update({ where: { id: payout.allocation.distributionId }, data: { status: 'PROCESSING', version: { increment: 1 } } });
      await this.audit.recordActor(actor, { action: 'payout.retry', resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { fromStatus: payout.status, reversedLedgerTransactionId: reversedId, ledgerTransactionId, destinationId: destination?.id ?? payout.destinationId } }, tx);
      return tx.payoutInstruction.findUniqueOrThrow({ where: { id: payoutId } });
    });
  }

  async reversePayout(actor: AuthenticatedUser, payoutId: string, reason: string) {
    const payout = await this.getPayout(actor, payoutId);
    if (payout.status !== 'SETTLED') throw new BadRequestException('Only settled payouts can be reversed.');
    if (!reason.trim()) throw new BadRequestException('Payout reversal reason is required.');
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payoutInstruction.updateMany({ where: { id: payoutId, status: 'SETTLED' }, data: { status: 'REVERSED', failureReason: reason } });
      if (!claimed.count) throw new BadRequestException('Payout changed concurrently.');
      const allocation = await tx.distributionAllocation.findUniqueOrThrow({ where: { id: payout.allocationId } });
      if (allocation.ledgerTransactionId) await this.ledger.reverseInTransaction(tx, postingOnBehalfOf(actor, payout.allocation.distribution), allocation.ledgerTransactionId, `payout-reversal:${payoutId}:${allocation.ledgerTransactionId}`, `Payout reversal for ${payoutId}`);
      await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { status: 'REVERSED' } });
      const distribution = await tx.distribution.update({ where: { id: payout.allocation.distributionId }, data: { status: 'PARTIALLY_SETTLED', version: { increment: 1 } } });
      await this.audit.recordActor(actor, { action: 'payout.reverse', resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId, metadata: { reason } }, tx);
      return distribution;
    });
  }

  async reconcilePayouts(actor: AuthenticatedUser) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators can reconcile payouts.');
    const payouts = await this.prisma.payoutInstruction.findMany({ where: { status: { in: ['SUBMITTED', 'FAILED'] }, allocation: { distribution: settlementScopeFilter(actor) } }, include: { allocation: { include: { distribution: true } } }, orderBy: { createdAt: 'asc' }, take: 500 });
    return { inspected: payouts.length, payouts: payouts.map((payout) => ({ id: payout.id, status: payout.status, provider: payout.provider, providerReference: payout.providerReference, amount: payout.amount, currency: payout.currency, distributionId: payout.allocation.distributionId, createdAt: payout.createdAt })) };
  }

  /**
   * Pairs a bank statement's outgoing lines with payouts already sent (SUBMITTED) in that currency. Read only:
   * the officer reviews the pairs and confirms the ones to settle with settleFromStatement.
   */
  async matchBankStatement(actor: AuthenticatedUser, input: { csv: string; currency: string }) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators can match bank statements.');
    let lines: StatementLine[];
    try { lines = parseStatementCsv(input.csv); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'The statement could not be read.'); }
    if (lines.length > 5000) throw new BadRequestException('The statement has too many lines. Export one month at a time.');
    const currency = input.currency.toUpperCase();
    const payouts = await this.prisma.payoutInstruction.findMany({ where: { status: 'SUBMITTED', currency, allocation: { distribution: settlementScopeFilter(actor) } }, include: { allocation: { include: { distribution: { select: { periodName: true } } } } }, orderBy: { submittedAt: 'asc' }, take: 2000 });
    const result = matchStatement(lines, payouts.map((payout) => ({ id: payout.id, amount: Number(payout.amount), currency: payout.currency, providerReference: payout.providerReference })));
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(payouts.map((payout) => payout.beneficiaryUserId))] } }, select: { id: true, name: true } });
    const info = new Map(payouts.map((payout) => [payout.id, {
      id: payout.id, amount: Number(payout.amount), currency: payout.currency, providerReference: payout.providerReference, periodName: payout.allocation.distribution.periodName,
      beneficiaryName: users.find((user) => user.id === payout.beneficiaryUserId)?.name ?? null, submittedAt: payout.submittedAt?.toISOString() ?? null,
    }]));
    await this.audit.recordActor(actor, { action: 'payout.statement_matched', resourceType: 'PayoutInstruction', resourceId: 'BANK_STATEMENT', organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { currency, lines: lines.length, submitted: payouts.length, matched: result.matches.length, mismatched: result.mismatches.length, ambiguous: result.ambiguous.length } });
    return {
      currency, lineCount: lines.length, submittedCount: payouts.length,
      matches: result.matches.map((match) => ({ ...match, payout: info.get(match.payoutId)! })),
      mismatches: result.mismatches.map((item) => ({ ...item, payout: info.get(item.payoutId)! })),
      ambiguous: result.ambiguous.map((item) => ({ ...item, payouts: item.payoutIds.map((id) => info.get(id)!) })),
      unmatchedLines: result.unmatchedLines,
      unmatchedPayouts: result.unmatchedPayoutIds.map((id) => info.get(id)!),
    };
  }

  /** Settles the payouts the officer confirmed from a statement, one by one; a payout that cannot be settled is reported, not fatal. */
  async settleFromStatement(actor: AuthenticatedUser, input: { items: Array<{ payoutId: string; line: number; description?: string }>; statementName?: string }) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators can settle payouts.');
    const ids = input.items.map((item) => item.payoutId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each payout can be confirmed once.');
    const settled: string[] = [];
    const failed: Array<{ payoutId: string; reason: string }> = [];
    for (const item of input.items) {
      try {
        await this.settlePayout(actor, item.payoutId, { statement: { line: item.line, description: item.description, statementName: input.statementName } });
        settled.push(item.payoutId);
      } catch (error) {
        failed.push({ payoutId: item.payoutId, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    await this.audit.recordActor(actor, { action: 'payout.statement_settled', resourceType: 'PayoutInstruction', resourceId: 'BANK_STATEMENT', organisationId: actor.organisationId, countryNodeId: actor.countryNodeId, metadata: { statementName: input.statementName ?? null, settled: input.items.filter((item) => settled.includes(item.payoutId)).map((item) => ({ payoutId: item.payoutId, line: item.line, description: item.description ?? null })), failed } });
    return { settled, failed };
  }

  async handleProviderWebhook(provider: string, eventId: string, payoutId: string, eventType: string, status: string, providerReference: string | undefined, payload: Record<string, unknown>) {
    const payout = await this.prisma.payoutInstruction.findUnique({ where: { id: payoutId }, include: { allocation: { include: { distribution: true } } } });
    if (!payout) throw new NotFoundException('Payout instruction not found.');
    const systemActor: AuthenticatedUser = { userId: 'SYSTEM-PAYOUT-WEBHOOK', idpSubjectId: 'SYSTEM-PAYOUT-WEBHOOK', email: 'payout-webhook@internal', name: 'Payout Webhook', role: 'Settlement Officer', countryNodeId: payout.allocation.distribution.countryNodeId, organisationId: payout.allocation.distribution.organisationId, assignedRoles: ['Settlement Officer'] };
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.payoutProviderEvent.findUnique({ where: { provider_providerEventId: { provider, providerEventId: eventId } } });
      if (existing) return { idempotent: true, status: payout.status, payoutId };
      await tx.payoutProviderEvent.create({ data: { provider, providerEventId: eventId, payoutInstructionId: payoutId, eventType, payload: payload as Prisma.InputJsonObject } });
      if (providerReference && payout.providerReference && providerReference !== payout.providerReference) throw new BadRequestException('Provider payout reference does not match the stored reference.');
      // Every change is a conditional claim on the current status. Anything that does not fit the
      // payout's state (e.g. FAILED after it was settled, SETTLED after it failed and was reversed)
      // is recorded and audited for an operator, but never moves money automatically.
      let applied = false;
      if (status === 'FAILED') {
        applied = await this.markFailedInTransaction(tx, systemActor, payout, String(payload.reason || 'Provider reported payout failure.'));
      } else if (status === 'SETTLED') {
        applied = (await tx.payoutInstruction.updateMany({ where: { id: payoutId, status: { in: ['QUEUED', 'SUBMITTED'] } }, data: { status: 'SETTLED', providerReference: providerReference || payout.providerReference, settledAt: new Date() } })).count === 1;
        if (applied) await this.completeSettlement(tx, payout);
      } else if (status === 'SUBMITTED') {
        applied = (await tx.payoutInstruction.updateMany({ where: { id: payoutId, status: 'QUEUED' }, data: { status: 'SUBMITTED', providerReference: providerReference || payout.providerReference, submittedAt: new Date() } })).count === 1;
        if (applied) await tx.distributionAllocation.update({ where: { id: payout.allocationId }, data: { status: 'SUBMITTED' } });
      }
      await tx.payoutProviderEvent.update({ where: { provider_providerEventId: { provider, providerEventId: eventId } }, data: { processedAt: new Date() } });
      await this.audit.recordActor(systemActor, { action: `payout.webhook.${status.toLowerCase()}`, resourceType: 'PayoutInstruction', resourceId: payoutId, organisationId: payout.allocation.distribution.organisationId, countryNodeId: payout.allocation.distribution.countryNodeId, metadata: { provider, eventId, eventType, providerReference: providerReference || null, applied, payoutStatusBefore: payout.status } }, tx);
      return { idempotent: false, status: applied ? status : payout.status, applied, payoutId };
    });
    if (result.applied && status === 'SETTLED') await this.notifySettled(payout);
    return result;
  }

  /** Distributions in scope, with the pool's and each investor's name and the masked payout account, for the settlement screen. */
  async list(actor: AuthenticatedUser) {
    const rows = await this.prisma.distribution.findMany({ where: settlementScopeFilter(actor), orderBy: { createdAt: 'desc' }, include: { allocations: { include: { payoutInstruction: true, destination: { select: { provider: true, maskedReference: true, accountHolder: true } } } }, approvals: true }, take: 100 });
    const poolIds = [...new Set(rows.map((row) => row.poolId).filter((id): id is string => Boolean(id)))];
    const userIds = [...new Set(rows.flatMap((row) => [row.createdBy, ...(row.approvedBy ? [row.approvedBy] : []), ...row.allocations.map((allocation) => allocation.beneficiaryUserId)]))];
    const beneficiaryIds = [...new Set(rows.flatMap((row) => row.allocations.flatMap((allocation) => (allocation.estateBeneficiaryId ? [allocation.estateBeneficiaryId] : []))))];
    const [pools, users, named] = await Promise.all([
      poolIds.length ? this.prisma.wealthPool.findMany({ where: { poolId: { in: poolIds } }, select: { poolId: true, poolName: true } }) : [],
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
      beneficiaryIds.length ? this.prisma.estateBeneficiary.findMany({ where: { id: { in: beneficiaryIds } }, select: { id: true, name: true } }) : [],
    ]);
    const poolName = new Map(pools.map((pool) => [pool.poolId, pool.poolName]));
    const userName = new Map(users.map((user) => [user.id, user.name]));
    const beneficiaryName = new Map(named.map((row) => [row.id, row.name]));
    return rows.map((row) => ({
      ...row,
      poolName: row.poolId ? poolName.get(row.poolId) ?? null : null,
      createdByName: userName.get(row.createdBy) ?? null,
      approvedByName: row.approvedBy ? userName.get(row.approvedBy) ?? null : null,
      // The creator cannot approve their own distribution; the screen hides the button for them.
      canApprove: row.status === 'PENDING_APPROVAL' && row.createdBy !== actor.userId && OPERATORS.has(actor.role),
      allocations: row.allocations.map((allocation) => ({
        ...allocation, beneficiaryName: userName.get(allocation.beneficiaryUserId) ?? null,
        // A beneficiary's share is paid to the person the investor named, not to the investor.
        estateBeneficiaryName: allocation.estateBeneficiaryId ? beneficiaryName.get(allocation.estateBeneficiaryId) ?? null : null,
        // The officer who marked a payout sent cannot also confirm the money arrived.
        payoutInstruction: allocation.payoutInstruction ? { ...allocation.payoutInstruction, canSettle: allocation.payoutInstruction.status === 'SUBMITTED' && allocation.payoutInstruction.submittedBy !== actor.userId, hasProof: Boolean(allocation.payoutInstruction.settlementProofId) } : null,
      })),
    }));
  }

  /**
   * Pools of the actor's scope that can share profit (full or closed, under akad terms), with their settled
   * capital, the project income recorded for them and how much of it is still available to pay out.
   */
  async settlementPools(actor: AuthenticatedUser) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators see the pools to settle.');
    const pools = await this.prisma.wealthPool.findMany({ where: { ...settlementScopeFilter(actor), status: { in: DISTRIBUTABLE_POOL_STATUSES }, project: { archivedAt: null } }, orderBy: { poolName: 'asc' }, select: { poolId: true, poolName: true, projectId: true, organisationId: true, countryNodeId: true, currency: true, status: true, investmentStructure: true, project: { select: { projectName: true } } } });
    return Promise.all(pools.map(async (pool) => {
      const [terms, contributions, funds, last, pendingIncome] = await Promise.all([
        this.prisma.poolAkadTerms.findFirst({ where: { poolId: pool.poolId }, orderBy: { version: 'desc' }, select: { akadType: true, investorProfitSharePct: true } }),
        this.prisma.investmentContribution.findMany({ where: { poolId: pool.poolId, status: 'POSTED', currency: pool.currency }, select: { investorUserId: true, amount: true } }),
        this.profitFunds(pool),
        this.prisma.distribution.findFirst({ where: { poolId: pool.poolId, ...COUNTED_RESULT }, orderBy: { createdAt: 'desc' }, select: { periodName: true, kind: true, status: true } }),
        this.prisma.poolIncomeReceipt.aggregate({ where: { poolId: pool.poolId, status: 'PENDING' }, _sum: { amount: true }, _count: true }),
      ]);
      return {
        poolId: pool.poolId, poolName: pool.poolName, projectId: pool.projectId, projectName: pool.project.projectName, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId,
        currency: pool.currency, status: pool.status, akad: terms?.akadType ?? pool.investmentStructure, investorProfitSharePct: terms ? Number(terms.investorProfitSharePct) : null,
        capital: round2(contributions.reduce((sum, item) => sum + Number(item.amount), 0)), investors: new Set(contributions.map((item) => item.investorUserId)).size,
        ...funds, lastPeriod: last,
        // Recorded but not yet confirmed by a second operator: not available to pay profit from.
        incomePending: round2(Number(pendingIncome._sum.amount ?? 0)), incomePendingCount: pendingIncome._count,
      };
    }));
  }

  /**
   * What a period would share, worked out by the server: net result, earlier losses recovered first, the
   * investors' share under the akad, and each investor's part by capital with their default verified payout
   * account. Nothing is saved; the screen sends the same figures to create the distribution.
   */
  async preview(actor: AuthenticatedUser, input: DistributionPreviewDto) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators prepare distributions.');
    const pool = await this.prisma.wealthPool.findUnique({ where: { poolId: input.poolId }, select: { poolId: true, poolName: true, projectId: true, organisationId: true, countryNodeId: true, currency: true, status: true } });
    if (!pool) throw new NotFoundException('Pool not found.');
    assertSettlementScope(actor, pool, 'Pool');
    const terms = await this.prisma.poolAkadTerms.findFirst({ where: { poolId: pool.poolId }, orderBy: { version: 'desc' } });
    if (!terms) throw new BadRequestException('Profit is shared only for pools with akad terms.');
    const report = await this.reportFigures(pool, input.year, input.quarter);
    const grossRevenue = report.problem === null ? report.grossRevenue : 0;
    const eligibleCosts = report.problem === null ? report.eligibleCosts : 0;
    const sharePct = Number(terms.investorProfitSharePct);
    const context = await this.splitFor(this.prisma, pool, { grossRevenue, eligibleCosts, poolSharePct: report.problem === null ? report.poolSharePct : 0 }, input.year, input.quarter, sharePct);
    const { split, sponsorUserId, beneficiaryNames } = context;
    const ids = split.investors.map((investor) => investor.userId);
    const ownerIds = [...new Set([...split.ownerRent, ...split.ownerProfit].map((item) => item.ownerUserId))];
    const beneficiaryIds = split.investors.flatMap((investor) => investor.beneficiaries.map((item) => item.beneficiaryId));
    const [users, accounts] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...ids, sponsorUserId, ...ownerIds] } }, select: { id: true, name: true } }),
      this.accountStates(this.prisma, pool.countryNodeId, [...ids, sponsorUserId, ...ownerIds], beneficiaryIds),
    ]);
    const nameOf = (userId: string) => users.find((user) => user.id === userId)?.name ?? userId;
    const capitalTotal = split.investors.reduce((sum, investor) => sum + investor.capital, 0);
    const investors = split.investors.map((investor) => ({
      userId: investor.userId, name: nameOf(investor.userId), capital: investor.capital,
      sharePct: capitalTotal ? Math.round((investor.capital / capitalTotal) * 10000) / 100 : 0,
      amount: investor.amount, keeps: investor.keeps, ...accounts.user(investor.userId),
      beneficiaries: investor.beneficiaries.map((item) => ({ ...item, name: beneficiaryNames.get(item.beneficiaryId) ?? item.beneficiaryId, ...accounts.beneficiary(item.beneficiaryId) })),
    }));
    const pdp = { userId: sponsorUserId, name: nameOf(sponsorUserId), costs: split.pdpCostRepayment, profit: split.pdpProfit, ...accounts.user(sponsorUserId) };
    const owners = [
      ...split.ownerRent.map((item) => ({ kind: 'RENT' as const, engagementId: item.engagementId, userId: item.ownerUserId, name: nameOf(item.ownerUserId), sharePct: null, amount: item.amount, ...accounts.user(item.ownerUserId) })),
      ...split.ownerProfit.map((item) => ({ kind: 'PROFIT' as const, engagementId: item.engagementId, userId: item.ownerUserId, name: nameOf(item.ownerUserId), sharePct: item.sharePct, amount: item.amount, ...accounts.user(item.ownerUserId) })),
    ];
    const duplicate = await this.prisma.distribution.findFirst({ where: { poolId: pool.poolId, periodName: report.periodName, ...OPEN_RESULT }, select: { id: true } });
    const verifier = report.problem === null && report.verifiedBy ? await this.prisma.user.findUnique({ where: { id: report.verifiedBy }, select: { name: true } }) : null;
    const paying = split.kind === 'PROFIT';
    const heldCount = [
      ...(paying ? investors.flatMap((investor) => [...(investor.keeps > 0 ? [investor.issue] : []), ...investor.beneficiaries.filter((item) => item.amount > 0).map((item) => item.issue)]) : []),
      ...((split.pdpCostRepayment > 0 || split.pdpProfit > 0) ? [pdp.issue] : []),
      ...owners.filter((owner) => owner.amount > 0).map((owner) => owner.issue),
    ].filter(Boolean).length;
    return {
      pool: { poolId: pool.poolId, poolName: pool.poolName, projectId: pool.projectId, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, currency: pool.currency, status: pool.status },
      periodName: report.periodName, year: input.year, quarter: input.quarter, grossRevenue, eligibleCosts, netResult: split.net,
      report: report.problem === null ? { id: report.reportId, revenue: report.reportRevenue, costs: report.reportCosts, verifiedAt: report.verifiedAt, verifiedByName: verifier?.name ?? null, poolSharePct: report.poolSharePct } : null,
      unrecoveredLossBefore: split.outcome.unrecoveredLoss, lossOffset: split.outcome.lossOffset, distributableNet: split.outcome.distributableNet,
      investorProfitSharePct: sharePct, investorProfit: split.investorProfit,
      // The amount the distribution is created for: the investors' parts as rounded, so they add up exactly.
      totalAmount: split.investorProfit,
      kind: split.kind,
      investors, funds: await this.profitFunds(pool),
      // Payees without a usable account are still included: their share is held and sent once their account is verified.
      heldCount,
      managerSharePct: round2(100 - sharePct), managerProfit: split.managerProfit,
      // The settlement split: the fee kept from the profit, the PDP's costs and share, the asset owners' rent and share.
      platformFeePct: split.feePct, platformFee: split.platformFee, pdp, owners, payoutTotal: split.payoutTotal,
      problems: [
        ...(report.problem !== null ? [report.problem] : []),
        ...(!DISTRIBUTABLE_POOL_STATUSES.includes(pool.status) ? ['The pool must be full or closed before profit is shared.'] : []),
        ...(!ids.length ? ['No investor has settled capital in this pool.'] : []),
        ...(duplicate ? ['A result already exists for this period.'] : []),
        ...split.problems,
      ],
    };
  }

  /**
   * The pool's part of its project's verified quarterly performance report. The PDP fills the report and an
   * auditor from another organisation verifies it; the pool's share is its settled capital out of all the
   * project's pools' settled capital, so with one pool it takes the whole report.
   */
  private async reportFigures(pool: { poolId: string; projectId: string; currency: string }, year: number, quarter: number): Promise<ReportFigures> {
    const periodName = `${year}-Q${quarter}`;
    const report = await this.prisma.projectPerformanceReport.findUnique({ where: { projectId_year_quarter: { projectId: pool.projectId, year, quarter } } });
    if (!report) return { periodName, problem: `The project has no performance report for Q${quarter} ${year} yet. The project's organisation fills it once the quarter has ended, and an auditor verifies it.` };
    if (report.status !== 'VERIFIED') {
      const where = report.status === 'SUBMITTED' ? 'is waiting for the auditor' : report.status === 'RETURNED' ? 'was returned to the project for changes' : 'is still a draft';
      return { periodName, problem: `The Q${quarter} ${year} performance report ${where}. Profit is shared only from a verified report.` };
    }
    if (report.currency !== pool.currency) return { periodName, problem: `The Q${quarter} ${year} report is in ${report.currency} but the pool is in ${pool.currency}.` };
    const pools = await this.prisma.wealthPool.findMany({ where: { projectId: pool.projectId }, select: { poolId: true } });
    const capital = await this.prisma.investmentContribution.groupBy({ by: ['poolId'], where: { poolId: { in: pools.map((item) => item.poolId) }, status: 'POSTED', currency: pool.currency }, _sum: { amount: true } });
    const total = capital.reduce((sum, row) => sum + Number(row._sum.amount ?? 0), 0);
    const mine = Number(capital.find((row) => row.poolId === pool.poolId)?._sum.amount ?? 0);
    if (!total || !mine) return { periodName, problem: 'No investor has settled capital in this pool, so it has no share of the project\'s results.' };
    const share = mine / total;
    const reportRevenue = Number(report.revenueActual);
    const reportCosts = Number(report.costActual);
    return {
      periodName, problem: null, reportId: report.id, reportRevenue, reportCosts, verifiedAt: report.verifiedAt, verifiedBy: report.verifiedBy,
      poolSharePct: Math.round(share * 1000000) / 10000, grossRevenue: round2(reportRevenue * share), eligibleCosts: round2(reportCosts * share),
    };
  }

  /**
   * Records project income received into the trust account for a pool, with the bank's proof (statement page or
   * credit advice). It waits for a second settlement operator to check the proof; only then is it posted and can
   * profit be paid from it.
   */
  async recordPoolIncome(actor: AuthenticatedUser, input: PoolIncomeDto, file?: Express.Multer.File) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators record income received.');
    const pool = await this.prisma.wealthPool.findUnique({ where: { poolId: input.poolId }, select: { poolId: true, poolName: true, organisationId: true, countryNodeId: true, currency: true } });
    if (!pool) throw new NotFoundException('Pool not found.');
    assertSettlementScope(actor, pool, 'Pool');
    const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
    if (receivedAt > new Date()) throw new BadRequestException('The date received cannot be in the future.');
    if (!file) throw new BadRequestException('Attach the bank\'s proof of the money received: the statement page or the credit advice (PDF, JPG or PNG).');
    if (file.size > MAX_PROOF_BYTES) throw new BadRequestException('The proof file is larger than 15 MB.');
    const mimeType = detectDocumentType(file.buffer);
    if (!mimeType) throw new BadRequestException('The proof is not a valid PDF, JPG or PNG.');
    const reference = input.reference.trim().toUpperCase();
    if (await this.prisma.ledgerTransaction.findUnique({ where: { idempotencyKey: `pool-income:${pool.poolId}:${reference}` }, select: { id: true } })) throw new ConflictException(`Income with reference ${reference} is already recorded for this pool.`);
    if (await this.prisma.poolIncomeReceipt.findFirst({ where: { poolId: pool.poolId, reference, status: { not: 'REJECTED' } }, select: { id: true } })) throw new ConflictException(`Income with reference ${reference} is already recorded for this pool.`);
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const reused = await this.prisma.poolIncomeReceipt.findFirst({ where: { sha256, status: { not: 'REJECTED' } }, select: { reference: true } });
    if (reused) throw new ConflictException(`This proof file is already attached to income ${reused.reference}. Each receipt needs its own proof.`);
    const receipt = await this.prisma.poolIncomeReceipt.create({
      data: { poolId: pool.poolId, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, currency: pool.currency, amount: new Prisma.Decimal(input.amount), reference, receivedAt, note: input.note?.trim() ?? '', fileName: file.originalname.slice(0, 200), mimeType, fileSize: file.size, fileContent: new Uint8Array(file.buffer), sha256, recordedBy: actor.userId },
      select: { id: true },
    });
    await this.audit.recordActor(actor, { action: 'distribution.pool_income_recorded', resourceType: 'PoolIncomeReceipt', resourceId: receipt.id, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, metadata: { poolId: pool.poolId, amount: input.amount, currency: pool.currency, reference, receivedAt: receivedAt.toISOString(), sha256 } });
    await this.notifications?.notifyRoles(['Settlement_Officer'], { countryNodeId: pool.countryNodeId }, {
      type: 'SETTLEMENT', title: 'Pool income to confirm',
      message: `${pool.poolName}: ${formatAmount(input.amount, pool.currency)} received (reference ${reference}) is waiting for a second Settlement Officer to check the bank's proof.`,
      resourceType: 'PoolIncomeReceipt', resourceId: receipt.id, dedupeKey: `pool-income-recorded:${receipt.id}`,
    }, actor.userId);
    return { receiptId: receipt.id, poolId: pool.poolId, ...(await this.profitFunds(pool)) };
  }

  /** A second settlement operator checks the proof and confirms the income: it is posted to the pool's books. */
  async confirmPoolIncome(actor: AuthenticatedUser, id: string) {
    const receipt = await this.incomeReceipt(actor, id);
    if (receipt.recordedBy === actor.userId) throw new ForbiddenException('You recorded this income, so another Settlement Officer must check the proof and confirm it.');
    if (receipt.status !== 'PENDING') throw new BadRequestException('This income was already confirmed or rejected.');
    const pool = await this.prisma.wealthPool.findUniqueOrThrow({ where: { poolId: receipt.poolId }, select: { poolId: true, organisationId: true, countryNodeId: true, currency: true } });
    const books = postingOnBehalfOf(actor, pool);
    const [cash, income] = await Promise.all([this.ledger.ensureAccount(books, poolCashAccount(pool)), this.ledger.ensureAccount(books, poolIncomeAccount(pool))]);
    const amount = Number(receipt.amount);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.poolIncomeReceipt.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CONFIRMED', confirmedBy: actor.userId, confirmedAt: new Date() } });
      if (!claimed.count) throw new BadRequestException('Someone already decided this income. Reload to see it.');
      const posted = await this.ledger.postInTransaction(tx, books, {
        transactionType: 'POOL_INCOME', referenceType: 'PoolIncomeReceipt', referenceId: id, currency: receipt.currency, idempotencyKey: `pool-income:${receipt.poolId}:${receipt.reference}`,
        description: `Project income received ${receipt.receivedAt.toISOString().slice(0, 10)}, ref ${receipt.reference}${receipt.note ? `: ${receipt.note}` : ''}`,
        entries: [{ accountId: cash.id, direction: 'DEBIT', amount, description: 'Project income into the trust account' }, { accountId: income.id, direction: 'CREDIT', amount, description: 'Pool income' }],
      });
      await tx.poolIncomeReceipt.update({ where: { id }, data: { ledgerTransactionId: posted.id } });
      await this.audit.recordActor(actor, { action: 'distribution.pool_income', resourceType: 'PoolIncomeReceipt', resourceId: id, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, metadata: { poolId: pool.poolId, amount, currency: receipt.currency, reference: receipt.reference, recordedBy: receipt.recordedBy, ledgerTransactionId: posted.id } }, tx);
    });
    return { receiptId: id, poolId: pool.poolId, ...(await this.profitFunds(pool)) };
  }

  /** The proof does not show the money (wrong amount, reference or account): the income is not posted. */
  async rejectPoolIncome(actor: AuthenticatedUser, id: string, reason: string) {
    const receipt = await this.incomeReceipt(actor, id);
    if (receipt.status !== 'PENDING') throw new BadRequestException('This income was already confirmed or rejected.');
    const claimed = await this.prisma.poolIncomeReceipt.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', rejectedBy: actor.userId, rejectedAt: new Date(), rejectionReason: reason.trim() } });
    if (!claimed.count) throw new BadRequestException('Someone already decided this income. Reload to see it.');
    await this.audit.recordActor(actor, { action: 'distribution.pool_income_rejected', resourceType: 'PoolIncomeReceipt', resourceId: id, organisationId: receipt.organisationId, countryNodeId: receipt.countryNodeId, metadata: { poolId: receipt.poolId, reference: receipt.reference, reason: reason.trim() } });
    if (receipt.recordedBy !== actor.userId) {
      await this.notifications?.notifyUsers([receipt.recordedBy], {
        type: 'SETTLEMENT', title: 'Pool income not confirmed',
        message: `Income ${receipt.reference} of ${formatAmount(receipt.amount, receipt.currency)} was not confirmed: ${reason.trim()}. Record it again with the right figures and proof.`,
        resourceType: 'PoolIncomeReceipt', resourceId: id, dedupeKey: `pool-income-rejected:${id}`,
      });
    }
    return { receiptId: id, status: 'REJECTED' };
  }

  /** Income records of the operator's scope, newest first, without the files. */
  async listPoolIncome(actor: AuthenticatedUser, poolId?: string) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators see income records.');
    const rows = await this.prisma.poolIncomeReceipt.findMany({
      where: { ...settlementScopeFilter(actor), ...(poolId ? { poolId } : {}) }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, poolId: true, currency: true, amount: true, reference: true, receivedAt: true, note: true, fileName: true, mimeType: true, fileSize: true, sha256: true, status: true, recordedBy: true, confirmedBy: true, confirmedAt: true, rejectedBy: true, rejectedAt: true, rejectionReason: true, createdAt: true },
    });
    const userIds = [...new Set(rows.flatMap((row) => [row.recordedBy, row.confirmedBy, row.rejectedBy].filter((value): value is string => Boolean(value))))];
    const poolIds = [...new Set(rows.map((row) => row.poolId))];
    const [users, pools] = await Promise.all([
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
      poolIds.length ? this.prisma.wealthPool.findMany({ where: { poolId: { in: poolIds } }, select: { poolId: true, poolName: true } }) : [],
    ]);
    const name = new Map(users.map((user) => [user.id, user.name]));
    const poolName = new Map(pools.map((pool) => [pool.poolId, pool.poolName]));
    return rows.map((row) => ({
      ...row, poolName: poolName.get(row.poolId) ?? null, recordedByName: name.get(row.recordedBy) ?? null,
      confirmedByName: row.confirmedBy ? name.get(row.confirmedBy) ?? null : null, rejectedByName: row.rejectedBy ? name.get(row.rejectedBy) ?? null : null,
      canConfirm: row.status === 'PENDING' && row.recordedBy !== actor.userId,
    }));
  }

  async downloadIncomeProof(actor: AuthenticatedUser, id: string) {
    const receipt = await this.incomeReceipt(actor, id);
    await this.audit.recordActor(actor, { action: 'distribution.pool_income_proof_opened', resourceType: 'PoolIncomeReceipt', resourceId: id, organisationId: receipt.organisationId, countryNodeId: receipt.countryNodeId });
    return { fileName: receipt.fileName, mimeType: receipt.mimeType, fileContent: receipt.fileContent };
  }

  private async incomeReceipt(actor: AuthenticatedUser, id: string) {
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators handle income records.');
    const receipt = await this.prisma.poolIncomeReceipt.findUnique({ where: { id } });
    if (!receipt) throw new NotFoundException('Income record not found.');
    assertSettlementScope(actor, receipt, 'Income record');
    return receipt;
  }

  /** Project income recorded for a pool, profit already paid out of it, and what is left to pay. */
  private async profitFunds(pool: { poolId: string; currency: string }) {
    const [credits, debits, paid] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({ where: { account: { accountCode: `POOL-${pool.poolId}-INCOME-${pool.currency}` }, direction: 'CREDIT' }, _sum: { amount: true } }),
      this.prisma.ledgerEntry.aggregate({ where: { account: { accountCode: `POOL-${pool.poolId}-INCOME-${pool.currency}` }, direction: 'DEBIT' }, _sum: { amount: true } }),
      // Under the split a loss or absorbed period pays too (rent and costs), so every kind counts.
      this.prisma.distribution.aggregate({ where: { poolId: pool.poolId, OR: [{ kind: 'PROFIT' }, { platformFeePct: { not: null } }], status: { in: PAID_OUT_STATUSES } }, _sum: { totalAmount: true, platformFee: true, pdpCostRepayment: true, ownerPayout: true, pdpProfit: true } }),
    ]);
    const income = round2(Number(credits._sum.amount ?? 0) - Number(debits._sum.amount ?? 0));
    const paidOut = payoutTotal({ ...paid._sum, totalAmount: paid._sum.totalAmount ?? 0 });
    return { incomeRecorded: income, profitPaidOut: paidOut, available: round2(income - paidOut) };
  }

  private async get(actor: AuthenticatedUser, id: string) {
    const distribution = await this.prisma.distribution.findUnique({ where: { id }, include: { allocations: { include: { destination: true } }, approvals: true } });
    if (!distribution) throw new NotFoundException('Distribution not found.');
    assertSettlementScope(actor, distribution, 'Distribution');
    return distribution;
  }

  private async getPayout(actor: AuthenticatedUser, id: string) {
    const payout = await this.prisma.payoutInstruction.findUnique({ where: { id }, include: { allocation: { include: { distribution: true } } } });
    if (!payout) throw new NotFoundException('Payout instruction not found.');
    assertSettlementScope(actor, payout.allocation.distribution, 'Payout instruction');
    if (!OPERATORS.has(actor.role)) throw new ForbiddenException('Only settlement operators can manage payouts.');
    return payout;
  }

  private async transition(actor: AuthenticatedUser, distribution: { id: string; status: string; version: number; organisationId: string; countryNodeId: string }, status: string, action: string) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.distribution.updateMany({ where: { id: distribution.id, status: distribution.status, version: distribution.version }, data: { status, version: { increment: 1 } } });
      if (!updated.count) throw new BadRequestException('Distribution changed concurrently.');
      await this.audit.recordActor(actor, { action, resourceType: 'Distribution', resourceId: distribution.id, organisationId: distribution.organisationId, countryNodeId: distribution.countryNodeId }, tx);
      return tx.distribution.findUniqueOrThrow({ where: { id: distribution.id }, include: { allocations: true } });
    });
  }
}
