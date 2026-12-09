import { bestPreparedMatch, cosine, normaliseQuestion, phrasingsOf, reviewBlocker, storedVectors } from './ai-prepared-answers';

describe('prepared answers', () => {
  const zakat = { id: 'zakat', phrasings: ['Apa itu zakat?', 'Explain about zakat'], vectors: [[1, 0, 0], [0.9, 0.1, 0]] };
  const mudarabah = { id: 'mudarabah', phrasings: ['Apa itu mudharabah?'], vectors: [[0, 1, 0]] };

  it('normalises case, punctuation and spacing', () => {
    expect(normaliseQuestion('  Apa ITU   Zakat?! ')).toBe('apa itu zakat');
  });

  it('lists the question then its alternatives, without blanks or repeats', () => {
    expect(phrasingsOf('Apa itu zakat?', ['apa itu zakat', '', 'What is zakat?', 42])).toEqual(['Apa itu zakat?', 'What is zakat?']);
    expect(phrasingsOf('Apa itu zakat?', null)).toEqual(['Apa itu zakat?']);
  });

  it('matches an exact phrasing without embeddings', () => {
    expect(bestPreparedMatch('explain about ZAKAT', null, [mudarabah, zakat])).toEqual({ id: 'zakat', via: 'TEXT', score: 1, matchedPhrasing: 'Explain about zakat' });
    expect(bestPreparedMatch('what is zakat on shares?', null, [zakat])).toBeNull();
  });

  it('matches by embedding only at or above the threshold, closest first', () => {
    const match = bestPreparedMatch('tell me about zakat', [0.95, 0.05, 0], [mudarabah, zakat], 0.9);
    expect(match).toMatchObject({ id: 'zakat', via: 'EMBEDDING' });
    expect(bestPreparedMatch('what is ijarah?', [0, 0, 1], [mudarabah, zakat], 0.9)).toBeNull();
  });

  it('computes cosine similarity and ignores mismatched vectors', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([1, 0], [1, 0, 0])).toBe(0);
  });

  it('reads stored vectors defensively', () => {
    expect(storedVectors([[0.1, 0.2], 'x', []])).toEqual([[0.1, 0.2]]);
    expect(storedVectors(null)).toBeNull();
  });

  describe('review', () => {
    const draft = { status: 'DRAFT', createdBy: 'preparer', groundingStatus: 'GROUNDED', citationCount: 2 };

    it('needs a second person to approve', () => {
      expect(reviewBlocker(draft, 'preparer', 'APPROVED')).toMatch(/cannot approve/);
      expect(reviewBlocker(draft, 'reviewer', 'APPROVED')).toBeNull();
      expect(reviewBlocker(draft, 'preparer', 'REJECTED')).toBeNull();
    });

    it('never approves an answer without sources', () => {
      expect(reviewBlocker({ ...draft, citationCount: 0 }, 'reviewer', 'APPROVED')).toMatch(/not supported/);
      expect(reviewBlocker({ ...draft, groundingStatus: 'UNSUPPORTED' }, 'reviewer', 'APPROVED')).toMatch(/not supported/);
    });

    it('retires only approved answers and decides only drafts', () => {
      expect(reviewBlocker(draft, 'reviewer', 'RETIRED')).toMatch(/Only an approved/);
      expect(reviewBlocker({ ...draft, status: 'APPROVED' }, 'reviewer', 'RETIRED')).toBeNull();
      expect(reviewBlocker({ ...draft, status: 'APPROVED' }, 'reviewer', 'APPROVED')).toMatch(/Only a draft/);
    });
  });
});
