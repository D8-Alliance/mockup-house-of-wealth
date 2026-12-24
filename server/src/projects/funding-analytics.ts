/** Funding analytics of one project for its sponsor (PDP Professional and Apex): no investor names, only amounts. */

export interface AnalyticsOrder { investorUserId: string; amount: number; status: string; relatedParty: boolean; createdAt: Date; settledAt: Date | null }

const BANDS = [
  { label: 'Below 1,000', min: 0, max: 1000 },
  { label: '1,000 to 9,999', min: 1000, max: 10000 },
  { label: '10,000 to 99,999', min: 10000, max: 100000 },
  { label: '100,000 and above', min: 100000, max: Infinity },
];

const day = (date: Date) => date.toISOString().slice(0, 10);
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Raised is investor money Finance has settled; pending is orders placed but not yet paid. Daily progress is
 * the settled amount per day (by settlement date) with the running total, from the first settlement to today.
 */
export function buildFundingAnalytics(orders: AnalyticsOrder[], target: number, now = new Date()) {
  const settled = orders.filter((order) => order.status === 'SETTLED');
  const pending = orders.filter((order) => order.status === 'PENDING');
  const raised = settled.reduce((sum, order) => sum + order.amount, 0);
  const byInvestor = new Map<string, number>();
  for (const order of settled) byInvestor.set(order.investorUserId, (byInvestor.get(order.investorUserId) ?? 0) + order.amount);
  const holdings = [...byInvestor.values()];
  const largest = holdings.length ? Math.max(...holdings) : 0;

  const perDay = new Map<string, number>();
  for (const order of settled) {
    const key = day(order.settledAt ?? order.createdAt);
    perDay.set(key, (perDay.get(key) ?? 0) + order.amount);
  }
  const daily: Array<{ date: string; amount: number; total: number }> = [];
  const first = [...perDay.keys()].sort()[0];
  if (first) {
    let total = 0;
    for (let cursor = new Date(`${first}T00:00:00.000Z`); day(cursor) <= day(now); cursor = new Date(cursor.getTime() + 86400000)) {
      const amount = perDay.get(day(cursor)) ?? 0;
      total += amount;
      daily.push({ date: day(cursor), amount: round(amount), total: round(total) });
    }
  }

  return {
    target: round(target),
    raised: round(raised),
    raisedPct: target > 0 ? round((raised / target) * 100) : 0,
    pending: round(pending.reduce((sum, order) => sum + order.amount, 0)),
    pendingOrders: pending.length,
    investors: holdings.length,
    averageInvestment: holdings.length ? round(raised / holdings.length) : 0,
    largestInvestorPct: raised > 0 ? round((largest / raised) * 100) : 0,
    relatedPartyAmount: round(settled.filter((order) => order.relatedParty).reduce((sum, order) => sum + order.amount, 0)),
    refunded: orders.filter((order) => ['REFUND_DUE', 'REFUNDED'].includes(order.status)).length,
    cancelled: orders.filter((order) => order.status === 'CANCELLED').length,
    bands: BANDS.map((band) => {
      const inBand = holdings.filter((amount) => amount >= band.min && amount < band.max);
      return { label: band.label, investors: inBand.length, amount: round(inBand.reduce((sum, amount) => sum + amount, 0)) };
    }),
    daily,
  };
}
