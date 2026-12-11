import { assetsAnswer, detectFactListIntent, detectLanguage, openPoolsAnswer, projectsAnswer } from './ai-fact-lists';
import { membershipAnswer } from './ai-membership';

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

describe('asset matches for owners', () => {
  const { assetMatchesAnswer, detectFactListIntent } = jest.requireActual('./ai-fact-lists') as typeof import('./ai-fact-lists');

  it.each([
    'padankan aset saya dengan projek yang open',
    'match my asset with open projects',
    'projek mana yang sesuai untuk aset saya?',
    'aset saya sesuai untuk projek apa',
    'which projects need my assets?',
    'senaraikan projek yang perlukan aset',
  ])('an owner asking "%s" gets project needs, not their asset list', (question) => {
    expect(detectFactListIntent(question, 'Asset Owner')).toBe('ASSET_MATCHES');
  });

  it('still lists the owner\'s own assets when no project is mentioned', () => {
    expect(detectFactListIntent('senaraikan aset saya', 'Asset Owner')).toBe('MY_ASSETS');
    expect(detectFactListIntent('padankan aset dengan projek', 'Retail Investor')).not.toBe('ASSET_MATCHES');
  });

  const need = (id: string, assetType: string, extra: Partial<import('./ai-fact-lists').NeedFact> = {}) => ({ id, title: `Need ${id}`, projectName: 'Ladang', pdpName: 'FELCRA', assetType, quantity: 1, startDate: null, endDate: null, location: '', preferredAkad: 'EITHER', myOfferStatus: null, ...extra });

  it('puts needs a verified asset can answer first, then those needing verification, offered, and unmatched', () => {
    const result = assetMatchesAnswer(
      [need('N1', 'VEHICLE'), need('N2', 'LAND'), need('N3', 'EQUIPMENT'), need('N4', 'BUILDING', { myOfferStatus: 'PROPOSED' })],
      [
        { id: 'A1', name: 'Tanah Lot 5', assetType: 'LAND', status: 'VERIFIED', intendedUse: 'IJARAH' },
        { id: 'A2', name: 'Excavator', assetType: 'MACHINERY', status: 'SUBMITTED', intendedUse: 'UNDECIDED' },
        { id: 'A3', name: 'Rumah kedai', assetType: 'BUILDING', status: 'VERIFIED', intendedUse: 'IJARAH' },
        { id: 'A4', name: 'Lori lama', assetType: 'VEHICLE', status: 'REJECTED', intendedUse: 'IJARAH' },
      ],
      'ms',
    );
    expect(result.facts.items.map((item) => [item.id, item.status])).toEqual([
      ['N2', 'Sepadan'], ['N3', 'Sahkan aset dahulu'], ['N4', 'Sudah ditawarkan'], ['N1', 'Tiada aset sepadan'],
    ]);
    expect(result.answer).toContain('1 sepadan dengan aset anda yang sudah disahkan');
    expect(result.facts.items[1].fields).toContainEqual({ label: 'Aset anda yang sepadan', value: 'Excavator (menunggu pengesahan)' });
  });

  it('notes a verified asset marked for another contract than the project prefers', () => {
    const result = assetMatchesAnswer([need('N1', 'LAND', { preferredAkad: 'MUSHARAKAH' })], [{ id: 'A1', name: 'Tanah', assetType: 'LAND', status: 'VERIFIED', intendedUse: 'IJARAH' }], 'en');
    expect(result.facts.items[0].fields).toContainEqual({ label: 'Contract note', value: 'Tanah is marked for IJARAH' });
  });

  it('says when no project is looking for assets', () => {
    expect(assetMatchesAnswer([], [], 'ms').answer).toMatch(/Tiada projek yang sedang mencari aset/);
  });
});

describe('membership and AI credits', () => {
  const facts = {
    planName: 'Professional', lifecycleStatus: 'ACTIVE', billingInterval: 'monthly', currentPeriodEnd: new Date('2027-01-09T00:00:00Z'), daysRemaining: 30,
    graceEndsAt: new Date('2027-01-16T00:00:00Z'), pendingPayments: 0, creditExempt: false, availableCredits: 546, allowanceRemaining: 46, paidCredits: 500, resetDate: new Date('2027-01-09T00:00:00Z'),
  };

  it('answers questions about the asker\'s membership or credits for any role', () => {
    expect(detectFactListIntent('bila AI membership saya akan expired?', 'Asset Owner')).toBe('MY_MEMBERSHIP');
    expect(detectFactListIntent('berapa baki kredit AI saya', 'Retail Investor')).toBe('MY_MEMBERSHIP');
    expect(detectFactListIntent('When does my plan expire?', 'Project Sponsor')).toBe('MY_MEMBERSHIP');
    expect(detectFactListIntent('how many credits do I have left', 'Country Admin')).toBe('MY_MEMBERSHIP');
    expect(detectFactListIntent('bila AI membership expired?', 'Asset Owner')).toBe('MY_MEMBERSHIP');
    expect(detectFactListIntent('bila membership tamat', 'Retail Investor')).toBe('MY_MEMBERSHIP');
    expect(detectFactListIntent('baki kredit AI', 'Project Sponsor')).toBe('MY_MEMBERSHIP');
  });

  it('leaves standards questions and project plans alone', () => {
    expect(detectFactListIntent('when does a partner membership end under FAS 4?', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('status pelan projek saya', 'Project Sponsor')).toBe('MY_PROJECTS');
    expect(detectFactListIntent('when is credit sale price due', 'Retail Investor')).toBeNull();
    expect(detectFactListIntent('bila risiko kredit berlaku', 'Retail Investor')).toBeNull();
  });

  it('gives the end date, the grace period and the credits from the database', () => {
    const { answer, facts: list } = membershipAnswer(facts, 'ms');
    expect(list.kind).toBe('MY_MEMBERSHIP');
    expect(answer).toMatch(/Pelan: Professional/);
    expect(answer).toMatch(/Tempoh semasa tamat: 2027-01-09 \(30 hari lagi\)/);
    expect(answer).toMatch(/Tempoh tangguh hingga: 2027-01-16/);
    expect(answer).toMatch(/Kredit AI tersedia: 546/);
    expect(answer).toMatch(/500 \(tidak luput\)/);
  });

  it('says the Free plan does not expire', () => {
    const { answer } = membershipAnswer({ ...facts, planName: 'Free', lifecycleStatus: 'FREE', graceEndsAt: null, paidCredits: 0 }, 'en');
    expect(answer).not.toMatch(/Current period ends/);
    expect(answer).toMatch(/does not expire/);
  });
});

describe('fixes from the role-based test of 11 December', () => {
  it('leaves guidance questions to the knowledge base instead of listing records', () => {
    expect(detectFactListIntent('What information should I provide if I need to update an asset record?', 'Asset Owner')).toBeNull();
    expect(detectFactListIntent('What information should be available to the Shariah Committee before we review a project?', 'Project Sponsor')).toBeNull();
    expect(detectFactListIntent('Apakah maklumat projek yang perlu saya semak sebelum membuat keputusan atau memberikan kelulusan?', 'Project Sponsor')).toBeNull();
  });

  it('still answers list and earnings questions from the database', () => {
    expect(detectFactListIntent('List only verified assets', 'Asset Owner')).toBe('MY_ASSETS');
    expect(detectFactListIntent('How much have rental from menara hidayah earned?', 'Asset Owner')).toBe('MY_EARNINGS');
    expect(detectFactListIntent('How much have I earned for Durian Musang King?', 'Project Sponsor')).toBe('MY_EARNINGS');
    expect(detectFactListIntent('which projects need my assets?', 'Asset Owner')).toBe('ASSET_MATCHES');
  });
});
