import { periodOutcome, PeriodOutcome, PriorResult } from './period-result';

/**
 * The settlement split. The PDP sends all of a period's income to the Settlement Officer, who:
 *   1. pays Ijarah rent to the asset owner, then pays the rest of the period's verified costs back to the PDP;
 *   2. keeps the platform fee: a % of the net profit to share (income less costs, after earlier losses are
 *      recovered), set by the admin and shown in the terms and conditions. No profit, no fee;
 *   3. shares what is left of that profit under the pool's akad:
 *      the investors' share by capital, and the manager's share between the asset owner (their Musharakah
 *      profit share in the smart contract) and the PDP;
 *   4. pays part of an investor's profit to the beneficiaries they named for a profit share.
 * Every amount is rounded to the cent and the parts add up exactly.
 */

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The platform fee when the admin has not set one: 1.5% of the net profit to share. */
export const DEFAULT_PLATFORM_FEE_PCT = 1.5;
export const PLATFORM_FEE_SETTING = 'settlement.platform_fee_pct';
export const MAX_PLATFORM_FEE_PCT = 20;

/** Reads the stored setting; anything missing or out of range falls back to the default. */
export function platformFeePct(stored: string | null | undefined): number {
  const value = stored === null || stored === undefined ? NaN : Number(stored);
  return Number.isFinite(value) && value >= 0 && value <= MAX_PLATFORM_FEE_PCT ? round2(value) : DEFAULT_PLATFORM_FEE_PCT;
}

export interface OwnerTerms {
  engagementId: string;
  ownerUserId: string;
  akad: 'IJARAH' | 'MUSHARAKAH';
  /** Ijarah: rent due for this pool's part of the period. */
  rent?: number;
  /** Musharakah: the owner's % of the manager's share. */
  profitSharePct?: number;
}

export interface InvestorBeneficiary {
  beneficiaryId: string;
  /** % of the investor's profit. */
  sharePct: number;
}

export interface SplitInput {
  grossRevenue: number;
  eligibleCosts: number;
  feePct: number;
  investorSharePct: number;
  prior: PriorResult[];
  owners: OwnerTerms[];
  /** Settled capital per investor. */
  capital: Map<string, number>;
  /** Profit-share beneficiaries per investor. */
  beneficiaries: Map<string, InvestorBeneficiary[]>;
}

export interface InvestorSplit {
  userId: string;
  capital: number;
  /** The investor's whole share, before any part goes to their beneficiaries. */
  amount: number;
  /** What the investor keeps. */
  keeps: number;
  beneficiaries: Array<{ beneficiaryId: string; sharePct: number; amount: number }>;
}

export interface SplitResult {
  feePct: number;
  platformFee: number;
  ownerRent: Array<{ engagementId: string; ownerUserId: string; amount: number }>;
  pdpCostRepayment: number;
  /** Income less costs (before the fee). */
  net: number;
  outcome: PeriodOutcome;
  kind: 'PROFIT' | 'LOSS' | 'ABSORBED';
  investorProfit: number;
  managerProfit: number;
  ownerProfit: Array<{ engagementId: string; ownerUserId: string; sharePct: number; amount: number }>;
  pdpProfit: number;
  investors: InvestorSplit[];
  /** Everything paid out of the period's income (the loss recovery stays in the pool). */
  payoutTotal: number;
  problems: string[];
}

export function settlementSplit(input: SplitInput): SplitResult {
  const problems: string[] = [];
  const gross = round2(input.grossRevenue);
  const costs = round2(input.eligibleCosts);
  // Rent and costs are paid only from what the income covers: in a bad period the PDP bears the rest.
  let left = gross;
  const ownerRent = input.owners.filter((owner) => owner.akad === 'IJARAH' && (owner.rent ?? 0) > 0).map((owner) => {
    const amount = round2(Math.min(owner.rent!, left));
    left = round2(left - amount);
    return { engagementId: owner.engagementId, ownerUserId: owner.ownerUserId, amount };
  });
  const rentTotal = round2(ownerRent.reduce((sum, item) => sum + item.amount, 0));
  if (rentTotal > costs + 0.005) problems.push(`The Ijarah rent (${rentTotal.toFixed(2)}) is more than the period's verified costs (${costs.toFixed(2)}). The rent the PDP owes the owner is a project cost: check the performance report.`);
  const pdpCostRepayment = round2(Math.min(Math.max(0, costs - rentTotal), left));
  const net = round2(gross - costs);
  const outcome = periodOutcome(input.prior, net);
  const kind = net < 0 ? 'LOSS' : outcome.distributableNet <= 0 ? 'ABSORBED' : 'PROFIT';
  // The fee comes off the profit to share, before the akad split; earlier losses are recovered first.
  const platformFee = round2(outcome.distributableNet * (input.feePct / 100));
  const shared = round2(outcome.distributableNet - platformFee);

  const investorProfitRaw = shared * (input.investorSharePct / 100);
  const capitalTotal = [...input.capital.values()].reduce((sum, amount) => sum + amount, 0);
  const investors: InvestorSplit[] = [...input.capital.entries()].map(([userId, capital]) => {
    const amount = capitalTotal ? round2(investorProfitRaw * (capital / capitalTotal)) : 0;
    const named = input.beneficiaries.get(userId) ?? [];
    const namedPct = named.reduce((sum, item) => sum + item.sharePct, 0);
    if (namedPct > 100.001) problems.push(`An investor's profit-share beneficiaries add up to ${round2(namedPct)}%, more than 100%.`);
    const beneficiaries = namedPct > 100.001 ? [] : named.filter((item) => item.sharePct > 0).map((item) => ({ ...item, amount: round2(amount * (item.sharePct / 100)) }));
    const given = round2(beneficiaries.reduce((sum, item) => sum + item.amount, 0));
    return { userId, capital: round2(capital), amount, keeps: round2(amount - given), beneficiaries };
  }).sort((a, b) => b.capital - a.capital);
  const investorProfit = round2(investors.reduce((sum, investor) => sum + investor.amount, 0));

  // The manager's share is what is left of the shared profit, so the parts add up to it exactly.
  const managerProfit = round2(shared - investorProfit);
  const musharakah = input.owners.filter((owner) => owner.akad === 'MUSHARAKAH' && (owner.profitSharePct ?? 0) > 0);
  const ownerPctTotal = musharakah.reduce((sum, owner) => sum + owner.profitSharePct!, 0);
  if (ownerPctTotal > 100.001) problems.push(`The asset owners' Musharakah profit shares add up to ${round2(ownerPctTotal)}%, more than 100%.`);
  const ownerProfit = ownerPctTotal > 100.001 ? [] : musharakah.map((owner) => ({ engagementId: owner.engagementId, ownerUserId: owner.ownerUserId, sharePct: owner.profitSharePct!, amount: round2(managerProfit * (owner.profitSharePct! / 100)) }));
  const pdpProfit = round2(managerProfit - ownerProfit.reduce((sum, item) => sum + item.amount, 0));

  const payoutTotal = round2(platformFee + rentTotal + pdpCostRepayment + investorProfit + managerProfit);
  return { feePct: input.feePct, platformFee, ownerRent, pdpCostRepayment, net, outcome, kind, investorProfit, managerProfit, ownerProfit, pdpProfit, investors, payoutTotal, problems };
}

/** The part of a quarter a smart contract runs in, from 0 to 1. */
export function quarterOverlap(year: number, quarter: number, start: Date, end: Date): number {
  const qStart = Date.UTC(year, (quarter - 1) * 3, 1);
  const qEnd = Date.UTC(year, quarter * 3, 1);
  const overlap = Math.min(qEnd, end.getTime()) - Math.max(qStart, start.getTime());
  return overlap > 0 ? Math.min(1, overlap / (qEnd - qStart)) : 0;
}
