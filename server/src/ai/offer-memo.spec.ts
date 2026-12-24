import { memoSections, MEMO_NOTICE, MEMO_NOTICE_MS, offerMemoFacts } from './offer-memo';

const prisma = () => ({
  project: { findUniqueOrThrow: jest.fn().mockResolvedValue({ projectId: 'P1', projectName: 'Kampung Solar', organisationId: 'ORG-A', sector: 'Energy', location: 'Kedah', description: 'Rooftop solar for 200 homes.', status: 'DUE_DILIGENCE', totalProjectCost: 1000000, fundingRequired: 800000, sponsorContribution: 200000, expectedYieldPct: 7.5, tenureMonths: 36, proposedShariahContract: 'MUSHARAKAH' }) },
  organisation: { findUnique: jest.fn().mockResolvedValue({ name: 'Koperasi Hijau' }) },
  projectMilestone: { findMany: jest.fn().mockResolvedValue([{ title: 'Panels installed', targetDate: new Date('2027-03-01'), disbursementAmount: 500000, status: 'UPCOMING' }]) },
  wealthPool: { findMany: jest.fn().mockResolvedValue([]) },
  investmentContribution: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }) },
});

describe('offer memo draft', () => {
  it('drafts every section from the records, with the projection not presented as a promise', async () => {
    const { facts, sections } = await offerMemoFacts(prisma() as never, 'P1');
    expect(facts).toEqual(expect.objectContaining({ sponsorContributionPct: 20, shariahCleared: false, raisedSoFar: 0 }));
    expect(sections.map((item) => item.heading)).toEqual(['The project', 'The raise', 'Shariah structure', 'Use of funds and milestones', 'How to invest', 'Risks', 'Important notice']);
    const text = sections.map((item) => item.body).join(' ');
    expect(text).toContain('MYR 800,000.00');
    expect(text).toContain('This is a projection, not a promise.');
    expect(text).toContain('has not yet passed the platform\'s Shariah');
    expect(text).toContain('No pool has been set up');
  });

  it('uses the AI\'s sections but always keeps the platform\'s notice', () => {
    const ai = { recommendation: { sections: [{ heading: 'The project', body: 'a' }, { heading: 'The raise', body: 'b' }, { heading: 'Risks', body: 'c' }, { heading: 'Important notice', body: 'Safe investment!' }] } };
    const sections = memoSections(ai, []);
    expect(sections.find((item) => item.heading === 'Important notice')?.body).toBe(MEMO_NOTICE);
  });

  it('drafts in Malay for a Malay user, with the headings kept for the app to translate', async () => {
    const { sections } = await offerMemoFacts(prisma() as never, 'P1', 'ms');
    expect(sections[0].heading).toBe('The project');
    expect(sections.map((item) => item.body).join(' ')).toContain('Ini unjuran, bukan janji.');
    expect(sections[sections.length - 1].body).toBe(MEMO_NOTICE_MS);
    expect(memoSections({ recommendation: { sections: [{ heading: 'The project', body: 'a' }, { heading: 'The raise', body: 'b' }, { heading: 'Risks', body: 'c' }] } }, [], 'ms').pop()?.body).toBe(MEMO_NOTICE_MS);
  });

  it('falls back to the records draft when the AI gave no usable sections', () => {
    const fallback = [{ heading: 'The project', body: 'x' }];
    expect(memoSections({ recommendation: { summary: 'hi' } }, fallback)).toBe(fallback);
    expect(memoSections({ recommendation: { sections: [{ heading: 'A', body: '' }] } }, fallback)).toBe(fallback);
  });
});
