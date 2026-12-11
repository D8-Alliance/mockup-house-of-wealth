import { FactAnswer, FactItem, FactLanguage, money, render } from './ai-fact-lists';
import { namedRows } from './ai-fact-filters';

/**
 * "Berapa jumlah profit saya?": the asker's own income, from the database. Investors get the profit
 * distributed to them; asset owners the rent received (gross: the system records no costs, so it is not net
 * profit); sponsors the funds raised and what each project reported and distributed. No model, no credits.
 */
export type EarningsRole = 'INVESTOR' | 'ASSET_OWNER' | 'SPONSOR';

/** Profit distributed to this user from one pool, and what they put in. */
export interface PoolEarning { poolId: string; poolName: string; currency: string; invested: number; earned: number; earnedThisYear: number; paid: number }
/** Rent from one asset: paid and confirmed (PAID), this year, waiting for Accounts (RECORDED), overdue (DUE past its date). */
export interface AssetRent { assetId: string; assetName: string; currency: string; received: number; receivedThisYear: number; awaitingConfirmation: number; overdue: number; overdueCount: number; activeLeases: number; monthlyRent: number }
/** One sponsored project: funds raised, and the approved distribution periods. */
export interface ProjectEarning { projectId: string; projectName: string; currency: string; raised: number; periods: number; lossPeriods: number; netProfit: number; distributedToInvestors: number }

export interface EarningsFacts { role: EarningsRole; year: number; distributions: PoolEarning[]; rent: AssetRent[]; projects: ProjectEarning[] }

const TEXT = {
  ms: {
    investorTitle: 'Keuntungan anda daripada pool yang anda labur:',
    ownerTitle: 'Pendapatan sewa daripada aset anda:',
    sponsorTitle: 'Dana dan keputusan projek anda:',
    total: 'Jumlah keseluruhan',
    profitEarned: 'Keuntungan diagihkan', thisYear: (year: number) => `Tahun ${year}`, paid: 'Sudah dibayar ke bank', unpaid: 'Belum dibayar ke bank', invested: 'Modal dilaburkan',
    rentReceived: 'Sewa diterima', awaiting: 'Menunggu pengesahan Akaun', overdue: 'Tertunggak', bills: 'bil', monthly: 'Sewa bulanan semasa', leases: 'sewaan aktif', poolProfit: 'Agihan keuntungan pool kepada anda',
    raised: 'Dana terkumpul', periods: 'Tempoh agihan diluluskan', loss: 'rugi', netProfit: 'Untung bersih dilaporkan', distributed: 'Diagihkan kepada pelabur',
    noInvestor: 'Belum ada keuntungan diagihkan kepada anda.',
    noOwner: 'Belum ada sewa direkodkan bagi aset anda.',
    noSponsor: 'Anda belum ada projek dalam sistem.',
    investorNote: 'Keuntungan diagihkan ialah bahagian anda daripada agihan yang sudah diluluskan, ikut akad. Ia bukan jaminan keuntungan akan datang. Untuk penyata rasmi, lihat Penyata.',
    ownerNote: 'Sewa diterima ialah hasil kasar yang sudah dibayar dan disahkan, sebelum kos (penyelenggaraan, cukai, insurans). Sistem tidak merekod kos aset, jadi angka ini bukan untung bersih.',
    sponsorNote: 'Angka daripada agihan yang sudah diluluskan. Untung bersih ialah hasil tolak kos layak seperti yang dilaporkan dalam setiap agihan. Bahagian penaja bergantung pada akad; semak dengan Kewangan.',
  },
  en: {
    investorTitle: 'Your profit from the pools you invested in:',
    ownerTitle: 'Rental income from your assets:',
    sponsorTitle: 'Funds and results of your projects:',
    total: 'Overall total',
    profitEarned: 'Profit distributed', thisYear: (year: number) => `In ${year}`, paid: 'Paid to your bank', unpaid: 'Not yet paid to your bank', invested: 'Capital invested',
    rentReceived: 'Rent received', awaiting: 'Waiting for Accounts to confirm', overdue: 'Overdue', bills: 'bill(s)', monthly: 'Current monthly rent', leases: 'active lease(s)', poolProfit: 'Pool profit distributed to you',
    raised: 'Funds raised', periods: 'Approved distribution periods', loss: 'loss', netProfit: 'Net profit reported', distributed: 'Distributed to investors',
    noInvestor: 'No profit has been distributed to you yet.',
    noOwner: 'No rent has been recorded for your assets yet.',
    noSponsor: 'You have no projects in the system yet.',
    investorNote: 'Profit distributed is your share of approved distributions, under the contract. It does not promise future profit. For official figures, see Statements.',
    ownerNote: 'Rent received is gross income paid and confirmed, before costs (maintenance, tax, insurance). The system does not record asset costs, so this is not net profit.',
    sponsorNote: 'Figures are from approved distributions. Net profit is revenue less eligible costs as reported in each distribution. The sponsor\'s share depends on the contract; check with Finance.',
  },
};

/** "MYR 1,000", or "MYR 1,000 + USD 50" when rows are in more than one currency. */
function total<T extends { currency: string }>(rows: T[], pick: (row: T) => number): string {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(row.currency, (sums.get(row.currency) ?? 0) + pick(row));
  if (!sums.size) return money('MYR', 0);
  return [...sums].map(([currency, amount]) => money(currency, amount)).join(' + ');
}

export function earningsAnswer(facts: EarningsFacts, language: FactLanguage, asOf = new Date()): FactAnswer {
  const t = TEXT[language];
  const { year } = facts;
  const items: FactItem[] = [];
  let title: string;
  let note: string;
  let empty: string | null = null;

  if (facts.role === 'INVESTOR') {
    title = t.investorTitle;
    note = t.investorNote;
    const pools = [...facts.distributions].sort((a, b) => b.earned - a.earned || a.poolName.localeCompare(b.poolName));
    if (!pools.some((pool) => pool.earned > 0)) empty = t.noInvestor;
    items.push({
      id: 'TOTAL', kind: 'SUMMARY', title: t.total, status: '',
      fields: [
        { label: t.profitEarned, value: total(pools, (pool) => pool.earned) },
        { label: t.thisYear(year), value: total(pools, (pool) => pool.earnedThisYear) },
        { label: t.paid, value: total(pools, (pool) => pool.paid) },
        { label: t.unpaid, value: total(pools, (pool) => pool.earned - pool.paid) },
        { label: t.invested, value: total(pools, (pool) => pool.invested) },
      ],
    });
    for (const pool of pools) {
      items.push({ id: pool.poolId, kind: 'POOL', title: pool.poolName, status: '', fields: [
        { label: t.invested, value: money(pool.currency, pool.invested) },
        { label: t.profitEarned, value: money(pool.currency, pool.earned) },
        { label: t.paid, value: money(pool.currency, pool.paid) },
      ] });
    }
  } else if (facts.role === 'ASSET_OWNER') {
    title = t.ownerTitle;
    note = t.ownerNote;
    const assets = [...facts.rent].sort((a, b) => b.received - a.received || a.assetName.localeCompare(b.assetName));
    if (!assets.some((asset) => asset.received > 0 || asset.activeLeases > 0)) empty = t.noOwner;
    const overdueCount = assets.reduce((sum, asset) => sum + asset.overdueCount, 0);
    const activeLeases = assets.reduce((sum, asset) => sum + asset.activeLeases, 0);
    const fields = [
      { label: t.rentReceived, value: total(assets, (asset) => asset.received) },
      { label: t.thisYear(year), value: total(assets, (asset) => asset.receivedThisYear) },
      { label: t.awaiting, value: total(assets, (asset) => asset.awaitingConfirmation) },
      { label: t.overdue, value: `${total(assets, (asset) => asset.overdue)} (${overdueCount} ${t.bills})` },
      { label: t.monthly, value: `${total(assets, (asset) => asset.monthlyRent)} (${activeLeases} ${t.leases})` },
    ];
    // An owner may also hold a share in a pool (e.g. an asset put into a partnership).
    if (facts.distributions.some((pool) => pool.earned > 0)) fields.push({ label: t.poolProfit, value: total(facts.distributions, (pool) => pool.earned) });
    items.push({ id: 'TOTAL', kind: 'SUMMARY', title: t.total, status: '', fields });
    for (const asset of assets.filter((row) => row.received > 0 || row.activeLeases > 0 || row.overdueCount > 0)) {
      items.push({ id: asset.assetId, kind: 'ASSET', title: asset.assetName, status: '', fields: [
        { label: t.rentReceived, value: money(asset.currency, asset.received) },
        { label: t.thisYear(year), value: money(asset.currency, asset.receivedThisYear) },
        ...(asset.overdueCount ? [{ label: t.overdue, value: `${money(asset.currency, asset.overdue)} (${asset.overdueCount} ${t.bills})` }] : []),
        { label: t.monthly, value: `${money(asset.currency, asset.monthlyRent)} (${asset.activeLeases} ${t.leases})` },
      ] });
    }
  } else {
    title = t.sponsorTitle;
    note = t.sponsorNote;
    const projects = [...facts.projects].sort((a, b) => b.raised - a.raised || a.projectName.localeCompare(b.projectName));
    if (!projects.length) empty = t.noSponsor;
    items.push({
      id: 'TOTAL', kind: 'SUMMARY', title: t.total, status: '',
      fields: [
        { label: t.raised, value: total(projects, (project) => project.raised) },
        { label: t.netProfit, value: total(projects, (project) => project.netProfit) },
        { label: t.distributed, value: total(projects, (project) => project.distributedToInvestors) },
      ],
    });
    for (const project of projects) {
      items.push({ id: project.projectId, kind: 'PROJECT', title: project.projectName, status: '', fields: [
        { label: t.raised, value: money(project.currency, project.raised) },
        { label: t.periods, value: project.lossPeriods ? `${project.periods} (${project.lossPeriods} ${t.loss})` : String(project.periods) },
        { label: t.netProfit, value: money(project.currency, project.netProfit) },
        { label: t.distributed, value: money(project.currency, project.distributedToInvestors) },
      ] });
    }
  }

  const answer = empty ? `${empty}\n\n${note}` : render(title, items, note);
  return { answer, facts: { kind: 'MY_EARNINGS', items: empty ? [] : items, asOf: asOf.toISOString() } };
}

/**
 * "How much has Menara Hidayah earned?", "berapa untung Durian Musang King?": only the assets, projects or pools the
 * question names, so the total is theirs. When it names none, the facts are returned as they are.
 */
export function focusEarnings(facts: EarningsFacts, message: string): EarningsFacts {
  const rent = namedRows(message, facts.rent, (row) => row.assetName);
  const projects = namedRows(message, facts.projects, (row) => row.projectName);
  const distributions = namedRows(message, facts.distributions, (row) => row.poolName);
  if (!rent && !projects && !distributions) return facts;
  return { ...facts, rent: rent ?? [], projects: projects ?? [], distributions: distributions ?? [] };
}
