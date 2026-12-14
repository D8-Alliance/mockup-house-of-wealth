import { guideForRole, guideTitle, isPlatformQuestion, namedGuides, platformGuideMissingAnswer, rankGuideSources } from './ai-platform-guide';

describe('isPlatformQuestion', () => {
  it.each([
    'What are the responsibilities of a Finance Officer?',
    'What does a Legal Officer do?',
    'Apakah tanggungjawab Pegawai Kewangan?',
    'Sebagai Shariah Reviewer, apa yang perlu saya semak?',
    'As a Risk Officer, what happens when takaful is missing?',
    'Where can I check the sponsor capital proof?',
    'Di mana saya boleh semak permohonan KYC?',
    'How do I register an asset in Wealth Pooling?',
    'Bagaimana cara guna dashboard ini?',
    'Where is My reviews?',
  ])('routes "%s" to the platform guides', (question) => {
    expect(isPlatformQuestion(question)).toBe(true);
  });

  it.each([
    'What is Mudarabah?',
    'According to FAS 16, how is a foreign currency transaction recorded?',
    'Can an investor lose capital in Mudarabah?',
    'How is profit shared between investors in Musharakah?',
    'Apa itu zakat perniagaan?',
    'Is the conventional banking system riba-based?',
  ])('leaves "%s" to the general knowledge base', (question) => {
    expect(isPlatformQuestion(question)).toBe(false);
  });
});

describe('namedGuides and guideForRole', () => {
  it('finds the roles named in English and Malay', () => {
    expect(namedGuides('What does a Finance Officer do?')).toEqual(['Finance Officer']);
    expect(namedGuides('tanggungjawab pegawai undang-undang dan juruaudit')).toEqual(['Legal Officer', 'Auditor']);
    expect(namedGuides('Investment Committee review')).toEqual(['Shariah Committee']);
    expect(namedGuides('what is a shariah reviewer responsible for')).toEqual(['Shariah Reviewer']);
  });

  it('maps signed-in roles to their guide', () => {
    expect(guideForRole('Retail_Investor')).toBe('Investor');
    expect(guideForRole('Project_Manager')).toBe('Project Sponsor');
    expect(guideForRole('Treasury_Officer')).toBe('Finance Officer');
    expect(guideForRole('Guest')).toBeNull();
    // The signed-in user's role has spaces.
    expect(guideForRole('Finance Officer')).toBe('Finance Officer');
    expect(guideForRole('Retail Investor')).toBe('Investor');
    expect(guideForRole('Estate Officer')).toBe('Estate Officer');
    expect(guideForRole('AI Administrator')).toBe('AI Administrator');
    expect(namedGuides('Apa tugas Pegawai Pusaka?')).toEqual(['Estate Officer']);
    expect(namedGuides('what does customer support do')).toEqual(['Customer Support']);
  });
});

describe('rankGuideSources', () => {
  const finance = { id: 'f1', title: guideTitle('Finance Officer') };
  const legal = { id: 'l1', title: guideTitle('Legal Officer') };
  const country = { id: 'c1', title: guideTitle('Country Admin') };

  it('keeps only the named roles\' guides when they matched', () => {
    expect(rankGuideSources([legal, finance, country, finance], ['Finance Officer'], 'Country Admin', 4)).toEqual([finance]);
  });

  it('puts the asker\'s guide first when no role is named', () => {
    expect(rankGuideSources([legal, country, finance], [], 'Finance Officer', 2)).toEqual([finance, legal]);
  });

  it('falls back to every guide when the named role has none', () => {
    expect(rankGuideSources([legal, country], ['Auditor'], null, 4)).toEqual([legal, country]);
  });
});

describe('platformGuideMissingAnswer', () => {
  it('answers in the question\'s language without sources', () => {
    expect(platformGuideMissingAnswer('ms').answer).toContain('panduan platform');
    expect(platformGuideMissingAnswer('en').answer).toContain('platform guide');
    expect(platformGuideMissingAnswer('en').citations).toEqual([]);
  });
});
