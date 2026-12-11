import { isPageSummaryQuestion, pageSummaryAnswer, pageWorkSections } from './ai-page-summary';
import { workQueueAnswer } from './ai-work-queue';

describe('summarize this page', () => {
  it('recognises the question in English and Malay', () => {
    for (const question of ['Summarize this page', 'summarise the current screen', 'What is this page?', 'Explain this page please', 'Ringkaskan halaman ini', 'apa halaman ni?', 'Terangkan skrin ini']) {
      expect(isPageSummaryQuestion(question)).toBe(true);
    }
    for (const question of ['What must be disclosed about Zakah?', 'Ada apa untuk disemak?', 'Summarize FAS 39', 'Apakah itu Ijarah?']) {
      expect(isPageSummaryQuestion(question)).toBe(false);
    }
  });

  it('lists only the asker\'s queues decided on the page', () => {
    expect(pageWorkSections('leasing', 'Legal Officer')).toEqual(['LEASES']);
    expect(pageWorkSections('leasing', 'Investor')).toEqual([]);
    expect(pageWorkSections('financials', 'Settlement Officer')).toEqual(expect.arrayContaining(['ORDERS']));
    expect(pageWorkSections('profile', 'Super Admin')).toEqual([]);
  });

  it('says what the page is for and what waits there', () => {
    const asOf = new Date('2026-12-11T00:00:00Z');
    const queue = workQueueAnswer([{ section: 'LEASES', total: 1, tasks: [{ id: 'L1', ref: 'LSE-001', since: new Date('2026-12-09T00:00:00Z'), fields: [] }] }], [], 'ms', null, asOf);
    const answer = pageSummaryAnswer('leasing', queue, 'ms', asOf);
    expect(answer.answer).toMatch(/^Anda di halaman Sewaan\. Sewaan terus \(Ijarah\)/);
    expect(answer.answer).toContain('LSE-001');
    expect(answer.facts.items.map((item) => item.title)).toEqual(['LSE-001']);
  });

  it('describes the page alone when nothing waits there, and admits it cannot see an unknown screen', () => {
    expect(pageSummaryAnswer('wallet', null, 'en').answer).toMatch(/^You are on Wallet\./);
    expect(pageSummaryAnswer('wallet', null, 'en').facts.items).toEqual([]);
    expect(pageSummaryAnswer(null, null, 'en').answer).toMatch(/^I cannot see the screen/);
  });
});
