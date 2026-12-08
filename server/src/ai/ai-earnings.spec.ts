import { earningsAnswer, EarningsFacts } from './ai-earnings';
import { detectFactListIntent } from './ai-fact-lists';

describe('earnings questions', () => {
  it('sends "how much profit" questions to the asker\'s own income, for each role', () => {
    expect(detectFactListIntent('berapa jumlah profit saya?', 'Retail Investor')).toBe('MY_EARNINGS');
    expect(detectFactListIntent('berapa jumlah profit saya?', 'Asset Owner')).toBe('MY_EARNINGS');
    expect(detectFactListIntent('How much have I earned?', 'Project Sponsor')).toBe('MY_EARNINGS');
    expect(detectFactListIntent('pendapatan sewa saya', 'Asset Manager')).toBe('MY_EARNINGS');
  });

  it('keeps record lists and concept questions apart', () => {
    expect(detectFactListIntent('asset yang ada profit', 'Asset Owner')).toBe('MY_ASSETS');
    expect(detectFactListIntent('senaraikan projek yang menguntungkan', 'Retail Investor')).toBe('OPEN_POOLS');
    expect(detectFactListIntent('How is profit shared in Mudarabah?', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('berapa jumlah profit saya?', 'Shariah Reviewer')).toBeNull();
  });
});

describe('earningsAnswer', () => {
  const base: EarningsFacts = { role: 'INVESTOR', year: 2026, distributions: [], rent: [], projects: [] };

  it('gives an investor their distributed profit, paid and unpaid, and capital, with the no-promise note', () => {
    const { answer, facts } = earningsAnswer({ ...base, distributions: [
      { poolId: 'P1', poolName: 'Ladang Durian', currency: 'MYR', invested: 10000, earned: 800, earnedThisYear: 300, paid: 500 },
      { poolId: 'P2', poolName: 'Solar', currency: 'MYR', invested: 5000, earned: 0, earnedThisYear: 0, paid: 0 },
    ] }, 'ms');
    expect(facts.kind).toBe('MY_EARNINGS');
    expect(facts.items[0].kind).toBe('SUMMARY');
    expect(answer).toContain('Keuntungan diagihkan: MYR 800');
    expect(answer).toContain('Tahun 2026: MYR 300');
    expect(answer).toContain('Belum dibayar ke bank: MYR 300');
    expect(answer).toContain('Modal dilaburkan: MYR 15,000');
    expect(answer).toContain('bukan jaminan');
  });

  it('says so when nothing has been distributed yet', () => {
    const { answer, facts } = earningsAnswer(base, 'en');
    expect(facts.items).toHaveLength(0);
    expect(answer).toContain('No profit has been distributed to you yet.');
  });

  it('gives an asset owner gross rent, overdue bills and current rent, and says it is not net profit', () => {
    const { answer } = earningsAnswer({ ...base, role: 'ASSET_OWNER', rent: [
      { assetId: 'A1', assetName: 'Kedai Tingkat 6', currency: 'MYR', received: 12000, receivedThisYear: 9000, awaitingConfirmation: 3000, overdue: 3000, overdueCount: 1, activeLeases: 2, monthlyRent: 3000 },
      { assetId: 'A2', assetName: 'Tanah Lot 12', currency: 'MYR', received: 0, receivedThisYear: 0, awaitingConfirmation: 0, overdue: 0, overdueCount: 0, activeLeases: 0, monthlyRent: 0 },
    ] }, 'ms');
    expect(answer).toContain('Sewa diterima: MYR 12,000');
    expect(answer).toContain('Tertunggak: MYR 3,000 (1 bil)');
    expect(answer).toContain('Sewa bulanan semasa: MYR 3,000 (2 sewaan aktif)');
    expect(answer).toContain('bukan untung bersih');
    expect(answer).not.toContain('Tanah Lot 12');
  });

  it('gives a sponsor funds raised and reported results per project', () => {
    const { answer } = earningsAnswer({ ...base, role: 'SPONSOR', projects: [
      { projectId: 'PRJ-1', projectName: 'Phase 2 Oil Palm', currency: 'MYR', raised: 250000, periods: 3, lossPeriods: 1, netProfit: 40000, distributedToInvestors: 24000 },
    ] }, 'en');
    expect(answer).toContain('Funds raised: MYR 250,000');
    expect(answer).toContain('Approved distribution periods: 3 (1 loss)');
    expect(answer).toContain('Distributed to investors: MYR 24,000');
  });
});
