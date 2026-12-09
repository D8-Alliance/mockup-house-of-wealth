import { assetsAnswer, detectFactListIntent, detectLanguage, openPoolsAnswer, projectsAnswer } from './ai-fact-lists';

describe('detectFactListIntent', () => {
  it('sends an investor asking for available pools to the open-pool list', () => {
    expect(detectFactListIntent('senaraikan projek yang available dan menguntungkan', 'Retail Investor')).toBe('OPEN_POOLS');
    expect(detectFactListIntent('Which pools are open?', 'HNWI Investor')).toBe('OPEN_POOLS');
  });

  it('sends a sponsor to their projects and an asset owner to their assets', () => {
    expect(detectFactListIntent('senaraikan projek saya', 'Project Sponsor')).toBe('MY_PROJECTS');
    expect(detectFactListIntent('Show the status of my projects', 'Project Manager')).toBe('MY_PROJECTS');
    expect(detectFactListIntent('senarai aset saya', 'Asset Owner')).toBe('MY_ASSETS');
  });

  it('treats a short phrase naming the records as a request for them', () => {
    expect(detectFactListIntent('asset yang ada profit', 'Asset Owner')).toBe('MY_ASSETS');
    expect(detectFactListIntent('projek yang untung', 'Retail Investor')).toBe('OPEN_POOLS');
    expect(detectFactListIntent('projek FELCRA', 'Project Sponsor')).toBe('MY_PROJECTS');
  });

  it('leaves knowledge questions and other roles to the knowledge base', () => {
    expect(detectFactListIntent('Explain Musharakah profit and loss sharing', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('What is Istisna\'a?', 'Project Sponsor')).toBeNull();
    expect(detectFactListIntent('senaraikan projek yang dibuka', 'Shariah Reviewer')).toBeNull();
    expect(detectFactListIntent('senarai aset saya', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('Apakah risiko pelaburan saya?', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('Bagaimana projek musharakah berfungsi?', 'Project Sponsor')).toBeNull();
    expect(detectFactListIntent('How is zakat on investments calculated?', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('What makes an investment Shariah-compliant?', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('Apakah aset yang sesuai untuk Ijarah?', 'Asset Owner')).toBeNull();
  });
});

describe('fact answers', () => {
  const pool = (poolId: string, ret: number) => ({ poolId, poolName: `Pool ${poolId}`, projectName: 'Ladang Durian', investmentStructure: 'MUSHARAKAH', currency: 'MYR', indicativeExpectedReturn: ret, targetAmount: 500000, raisedAmount: 120000, closesAt: new Date('2027-01-31T00:00:00Z') });

  it('lists open pools by indicative return with exact figures and the not-guaranteed note', () => {
    const { answer, facts } = openPoolsAnswer([pool('A', 6), pool('B', 8.5)], 'ms');
    expect(facts.items.map((item) => item.id)).toEqual(['B', 'A']);
    expect(answer).toContain('8.50%');
    expect(answer).toContain('MYR 120,000 daripada MYR 500,000 (24%)');
    expect(answer).toContain('2027-01-31');
    expect(answer).toContain('tidak dijamin');
    expect(answer).not.toMatch(/menguntungkan|profitable|recommend/i);
  });

  it('says so when no pool is open, still with the note', () => {
    const { answer, facts } = openPoolsAnswer([], 'en');
    expect(facts.items).toHaveLength(0);
    expect(answer).toContain('No pools are open');
    expect(answer).toContain('not guaranteed');
  });

  it('lists a sponsor\'s projects with their pools and an owner\'s assets', () => {
    const projects = projectsAnswer([{ projectId: 'p1', projectCode: 'PRJ-1', projectName: 'Ladang Durian', status: 'APPROVED', fundingRequired: 500000, currency: 'MYR', suspended: true, pools: [{ poolId: 'A', poolName: 'Pool A', status: 'OPEN', raisedAmount: 1000 }] }], 'en');
    expect(projects.facts.items[0].status).toBe('SUSPENDED');
    expect(projects.answer).toContain('Pool A [OPEN] raised MYR 1,000');
    const assets = assetsAnswer([{ id: 'ASSET-MY-1', name: 'Tanah Lot 12', assetType: 'LAND', status: 'VERIFIED', estimatedValue: 250000, currency: 'MYR', intendedUse: 'IJARAH', offeredToPdp: true, activeLeases: 0, monthlyRent: 0, rentReceived: 0 }, { id: 'ASSET-MY-2', name: 'Kedai Tingkat 6', assetType: 'BUILDING', status: 'VERIFIED', estimatedValue: 900000, currency: 'MYR', intendedUse: 'IJARAH', offeredToPdp: false, activeLeases: 2, monthlyRent: 3000, rentReceived: 12000 }], 'ms');
    expect(assets.facts.items.map((item) => item.id)).toEqual(['ASSET-MY-2', 'ASSET-MY-1']);
    expect(assets.answer).toContain('Sewaan aktif: 2 (sewa bulanan MYR 3,000)');
    expect(assets.answer).toContain('Sewa diterima: MYR 12,000');
    expect(assets.answer).toContain('bukan untung bersih');
    expect(assets.answer).toContain('Nilai anggaran: MYR 250,000');
    expect(assets.answer).toContain('Ditawarkan kepada PDP: Ya');
  });

  it('answers in Malay when the question is Malay', () => {
    expect(detectLanguage('senaraikan projek yang available')).toBe('ms');
    expect(detectLanguage('Which pools are open?')).toBe('en');
  });
});
