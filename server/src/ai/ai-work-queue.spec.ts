import { detectFactListIntent } from './ai-fact-lists';
import { isPlatformQuestion } from './ai-platform-guide';
import { isWorkQueueQuestion, olderThanDays, requestedSections, workQueueAnswer, workSectionsFor } from './ai-work-queue';

describe('workSectionsFor', () => {
  it('gives each reviewer the queues they decide', () => {
    expect(workSectionsFor('KYC Officer')).toEqual(['KYC', 'ADDRESS']);
    expect(workSectionsFor('Legal Officer')).toEqual(['ASSETS', 'PARTNERSHIPS', 'AGREEMENTS', 'LEASES']);
    expect(workSectionsFor('Finance Officer')).toEqual(['FEASIBILITY', 'CAPITAL', 'TRANCHES', 'ORDERS']);
    expect(workSectionsFor('Risk Officer')).toEqual(['FEASIBILITY', 'TAKAFUL']);
    expect(workSectionsFor('Shariah Reviewer')).toEqual(['FEASIBILITY', 'PARTNERSHIPS', 'AGREEMENTS', 'SHARIAH_BOARD', 'LEASES']);
    expect(workSectionsFor('Shariah Committee')).toEqual(['FEASIBILITY', 'PARTNERSHIPS', 'AGREEMENTS', 'SHARIAH_BOARD', 'LEASES']);
    expect(workSectionsFor('KYB Officer')).toEqual(['KYB']);
    expect(workSectionsFor('Auditor')).toEqual(['REPORTS']);
    expect(workSectionsFor('Settlement Officer')).toEqual(['ORDERS', 'PAYOUT_ACCOUNTS', 'DISTRIBUTIONS', 'PAYOUTS']);
    expect(workSectionsFor('Country Admin')).toEqual(['FEASIBILITY', 'KYC', 'ADDRESS', 'KYB', 'ASSETS', 'PARTNERSHIPS', 'CAPITAL', 'TAKAFUL', 'TRANCHES', 'LEASES']);
    expect(workSectionsFor('Asset Owner')).toEqual(['COLLECTIONS']);
    expect(workSectionsFor('Retail Investor')).toEqual([]);
  });
});

describe('asset owners: rent collection only when named', () => {
  it.each(['Ada kes kutipan sewa yang menunggu?', 'Show my rent collection cases', 'Senaraikan sewa tertunggak'])('"%s" lists their collection cases', (question) => {
    expect(detectFactListIntent(question, 'Asset Owner')).toBe('MY_WORK_QUEUE');
  });

  it.each(['senarai aset saya', 'Ada aset saya yang menunggu pengesahan?', 'Which projects need my assets?'])('"%s" keeps its earlier answer', (question) => {
    expect(detectFactListIntent(question, 'Asset Owner')).not.toBe('MY_WORK_QUEUE');
  });
});

describe('isWorkQueueQuestion', () => {
  it.each([
    ['Legal Officer', 'Ada aset yang perlu disahkan?'],
    ['KYC Officer', 'Paparkan permohonan KYC'],
    ['KYC Officer', 'Show pending KYC applications'],
    ['Finance Officer', 'Ada apa untuk disemak dalam Capital and Takaful?'],
    ['Risk Officer', 'Any takaful policies waiting for me?'],
    ['Settlement Officer', 'Tugas settlement apa yang ada?'],
    ['Super Admin', 'What do I need to review?'],
    ['Country Admin', 'apa yang perlu saya semak hari ini?'],
    ['KYC Officer', 'Ada KYC yang menunggu lebih 3 hari?'],
    ['Shariah Reviewer', 'Ada apa untuk disemak?'],
    ['Shariah Committee', 'Investment Committee review apa yang menunggu saya?'],
    ['Legal Officer', 'Ada perkongsian aset untuk diluluskan?'],
    ['Legal Officer', 'Show agreements waiting for legal review'],
    ['Finance Officer', 'Ada tranche untuk diluluskan?'],
    ['Auditor', 'Laporan prestasi yang menunggu'],
    ['KYB Officer', 'Senaraikan permohonan PDP'],
  ])('%s: "%s" is answered from the queues', (role, question) => {
    expect(isWorkQueueQuestion(question, role)).toBe(true);
    expect(detectFactListIntent(question, role)).toBe('MY_WORK_QUEUE');
  });

  it.each([
    ['Finance Officer', 'What are the responsibilities of a Finance Officer?'],
    ['Finance Officer', 'How do I review proof of the sponsor capital pledge?'],
    ['KYC Officer', 'Apakah maklumat yang perlu disemak sebelum meluluskan KYC?'],
    ['Risk Officer', 'As a Risk Officer, what happens if a takaful policy is missing?'],
    ['Retail Investor', 'Ada pesanan saya yang menunggu?'],
    ['Legal Officer', 'What is Ijarah?'],
  ])('%s: "%s" is not a queue question', (role, question) => {
    expect(isWorkQueueQuestion(question, role)).toBe(false);
  });

  it('leaves guidance questions to the platform guides', () => {
    expect(isPlatformQuestion('How do I review proof of the sponsor capital pledge?')).toBe(true);
  });
});

describe('requestedSections and olderThanDays', () => {
  it('keeps the queues named, and reports those outside the role', () => {
    expect(requestedSections('Ada apa dalam Capital and Takaful?', 'Finance Officer')).toEqual({ sections: ['CAPITAL'], notMine: ['TAKAFUL'] });
    expect(requestedSections('tugas settlement apa yang ada', 'Settlement Officer').sections).toEqual(['ORDERS', 'PAYOUT_ACCOUNTS', 'DISTRIBUTIONS', 'PAYOUTS']);
    expect(requestedSections('what is waiting for me?', 'Legal Officer')).toEqual({ sections: ['ASSETS', 'PARTNERSHIPS', 'AGREEMENTS', 'LEASES'], notMine: [] });
    expect(requestedSections('ada sewaan untuk diluluskan?', 'Shariah Reviewer').sections).toEqual(['LEASES']);
    expect(requestedSections('Shariah board reviews pending', 'Shariah Committee').sections).toEqual(['SHARIAH_BOARD']);
    expect(requestedSections('Ada perkongsian aset untuk diluluskan?', 'Legal Officer').sections).toEqual(['PARTNERSHIPS']);
    expect(requestedSections('asset partnerships pending', 'Shariah Reviewer').sections).toEqual(['PARTNERSHIPS']);
    expect(requestedSections('ada tranche untuk diluluskan', 'Country Admin').sections).toEqual(['TRANCHES']);
  });

  it('reads an age limit', () => {
    expect(olderThanDays('KYC yang menunggu lebih 3 hari')).toBe(3);
    expect(olderThanDays('assets waiting more than 10 days')).toBe(10);
    expect(olderThanDays('assets waiting')).toBeNull();
  });
});

describe('workQueueAnswer', () => {
  const asOf = new Date('2026-12-11T00:00:00Z');

  it('lists the oldest items with how long they waited, the rest as a count, and the empty queues', () => {
    const answer = workQueueAnswer([
      { section: 'KYC', total: 6, tasks: [{ id: 'k1', ref: 'KYC-2026-AAAA', since: new Date('2026-12-08T00:00:00Z'), fields: [['Document', 'MYKAD']] }] },
      { section: 'ADDRESS', total: 0, tasks: [] },
    ], [], 'en', null, asOf);
    expect(answer.facts.kind).toBe('MY_WORK_QUEUE');
    expect(answer.facts.items.map((item) => item.id)).toEqual(['k1', 'KYC-more']);
    expect(answer.facts.items[0]).toMatchObject({ kind: 'TASK', title: 'KYC-2026-AAAA', status: '3 days' });
    expect(answer.facts.items[0].fields).toContainEqual({ label: 'Where', value: 'Admin Center › KYC Verification' });
    // Each card, and the "more" card, opens the KYC queue on the website.
    expect(answer.facts.items.map((item) => item.open)).toEqual([{ page: 'kyc-review', label: 'Open screen' }, { page: 'kyc-review', label: 'Open screen' }]);
    expect(answer.facts.items[1].title).toContain('and 5 more');
    expect(answer.answer).toContain('Work waiting for your decision (6)');
    expect(answer.answer).toContain('Nothing is waiting for your decision in: Address changes to review.');
  });

  it('says so in Malay when nothing waits, and names queues outside the role', () => {
    const answer = workQueueAnswer([{ section: 'CAPITAL', total: 0, tasks: [] }], ['TAKAFUL'], 'ms', 3, asOf);
    expect(answer.facts.items).toEqual([]);
    expect(answer.answer).toContain('Tiada apa yang menunggu keputusan anda dalam: Modal penaja untuk disemak (menunggu lebih 3 hari).');
    expect(answer.answer).toContain('Polisi takaful untuk disahkan: bukan diputuskan oleh peranan anda');
  });
});
