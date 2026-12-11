import { focusEarnings } from './ai-earnings';
import { assetStatusFilter, namedRows, namesRecord } from './ai-fact-filters';
import { assetsAnswer } from './ai-fact-lists';

describe('asset status filter', () => {
  it('reads which statuses the question asks for', () => {
    expect(assetStatusFilter('List only verified assets')?.statuses).toEqual(['VERIFIED']);
    expect(assetStatusFilter('senarai aset yang belum disahkan')?.statuses).toEqual(['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED']);
    expect(assetStatusFilter('show my unverified assets')?.statuses).toEqual(['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED']);
    expect(assetStatusFilter('aset yang ditolak')?.statuses).toEqual(['REJECTED']);
    expect(assetStatusFilter('List my assets')).toBeNull();
  });

  it('names the filter in the answer, and says when none match', () => {
    const asset = { id: 'A1', name: 'Menara Hidayah', assetType: 'BUILDING', status: 'VERIFIED', estimatedValue: 1, currency: 'MYR', intendedUse: 'LEASE', offeredToPdp: false, activeLeases: 0, monthlyRent: 0, rentReceived: 0 };
    expect(assetsAnswer([asset], 'en', new Date(), 'verified').answer).toMatch(/^Your assets that are verified \(1\):/);
    expect(assetsAnswer([], 'ms', new Date(), 'disahkan').answer).toBe('Tiada aset anda yang disahkan.');
  });
});

describe('named records', () => {
  it('finds the record the question names', () => {
    expect(namesRecord('How much have rental from menara hidayah earned?', 'Menara Hidayah')).toBe(true);
    expect(namesRecord('How much have I earned for Durian Musang King?', 'Ladang Durian Musang King Raub')).toBe(true);
    expect(namesRecord('How much have I earned?', 'Menara Hidayah')).toBe(false);
    // One generic word in common is not enough.
    expect(namesRecord('how much from my project?', 'Project Alpha')).toBe(false);
  });

  it('returns null when no record is named, so the answer covers all', () => {
    expect(namedRows('How much have I earned?', [{ name: 'A' }], (row) => row.name)).toBeNull();
  });

  it('narrows earnings to the named asset', () => {
    const rent = (assetId: string, assetName: string, received: number) => ({ assetId, assetName, currency: 'MYR', received, receivedThisYear: received, awaitingConfirmation: 0, overdue: 0, overdueCount: 0, activeLeases: 1, monthlyRent: 100 });
    const facts = { role: 'ASSET_OWNER' as const, year: 2026, distributions: [], projects: [], rent: [rent('A1', 'Menara Hidayah', 5000), rent('A2', 'Jentolak Komatsu', 800)] };
    expect(focusEarnings(facts, 'How much have rental from menara hidayah earned?').rent.map((row) => row.assetId)).toEqual(['A1']);
    expect(focusEarnings(facts, 'How much have I earned?')).toBe(facts);
  });
});
