import { localisedNoSources, namedStandards, questionLanguage, replyLanguageInstruction, sourceIsStandard, standardsMissingAnswer } from './ai-chat-language';

describe('reply language (tested questions of 11 December)', () => {
  it.each([
    'Apakah tanggungjawab utama Super Admin dalam sistem Wealth Pooling?',
    'Bagaimanakah saya boleh menyemak kemajuan dan status projek yang saya taja?',
    'Apakah yang dinyatakan oleh AAOIFI FAS 30 tentang kemerosotan nilai dan kerugian kredit, dan apakah skopnya?',
    'Permohonan KYC tiada dokumen atau butirannya tidak sepadan. Apakah yang perlu saya lakukan sebelum meluluskannya?',
    'Adakah AAOIFI FAS 37 menerangkan kebenaran pentadbiran pengguna dalam aplikasi web?',
  ])('answers "%s" in Malay', (question) => {
    expect(questionLanguage(question)).toBe('ms');
  });

  it.each([
    'Is there any assets that needs to be verified?',
    'What should I review as a Shariah Reviewer before I send my review forward?',
    'According to AAOIFI FAS 16, how are foreign-currency transactions generally recognised?',
  ])('answers "%s" in English', (question) => {
    expect(questionLanguage(question)).toBe('en');
  });

  it('tells the model which language to write in', () => {
    expect(replyLanguageInstruction('ms')).toMatch(/Bahasa Melayu/);
    expect(replyLanguageInstruction('en')).toMatch(/in English/);
  });

  it('says "nothing matched" in the question\'s language', () => {
    expect(localisedNoSources('ms').answer).toMatch(/^Pangkalan pengetahuan/);
    expect(localisedNoSources('en').answer).toMatch(/^The approved knowledge base/);
  });
});

describe('named standards', () => {
  it('reads the standards a question names', () => {
    expect(namedStandards('According to AAOIFI FAS 16, how are...')).toEqual(['FAS 16']);
    expect(namedStandards('Compare FAS-30 and fas no. 1, and GS 3')).toEqual(['FAS 30', 'FAS 1', 'GS 3']);
    expect(namedStandards('What makes an investment Shariah-compliant?')).toEqual([]);
  });

  it('does not take FAS 1 for FAS 16', () => {
    expect(sourceIsStandard({ title: 'FAS 1 General Presentation and Disclosures' }, 'FAS 16')).toBe(false);
    expect(sourceIsStandard({ title: 'FAS 16 Foreign Currency Transactions' }, 'FAS 16')).toBe(true);
    expect(sourceIsStandard({ title: 'AAOIFI standard', content: 'Financial Accounting Standard FAS 16 ...' }, 'FAS 16')).toBe(true);
  });

  it('says plainly when the knowledge base lacks the standard', () => {
    const answer = standardsMissingAnswer(['FAS 37'], 'ms');
    expect(answer.answer).toMatch(/^FAS 37 tiada dalam pangkalan pengetahuan/);
    expect(answer.groundingStatus).toBe('NO_SOURCES');
    expect(answer.citations).toEqual([]);
  });
});
