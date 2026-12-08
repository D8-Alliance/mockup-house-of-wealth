/**
 * Prepared answers: a knowledge-base answer generated once by the model, approved by a second person, then served
 * by the chat at once (no model, no credits) to questions that match it. On a CPU model a sourced answer takes from
 * 15 s to two minutes; common questions ("apa itu zakat?") should not wait for that every time.
 *
 * A question matches when it is the same as the prepared question or one of its alternatives (ignoring case and
 * punctuation), or when its embedding is close enough to one of theirs.
 */
import type { GroundedCitation, GroundingStatus } from './ai-citations';

export const PREPARED_STATUSES = ['DRAFT', 'APPROVED', 'REJECTED', 'RETIRED'] as const;
export type PreparedStatus = (typeof PREPARED_STATUSES)[number];
export const PREPARED_DECISIONS = ['APPROVED', 'REJECTED', 'RETIRED'] as const;
export type PreparedDecision = (typeof PREPARED_DECISIONS)[number];

/** Super Admin, AI Administrator and Country Admin prepare and approve answers, as they manage the knowledge base. */
export const PREPARED_ANSWER_MANAGERS = ['Super Admin', 'AI Administrator', 'Country Admin'];

/** A citation as it was when the answer was prepared; copied into AiCitation each time the answer is served. */
export interface PreparedCitation {
  marker: number;
  sourceLabel: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  sourceType: string;
  scope: string;
  pageStart: number | null;
  pageEnd: number | null;
  paragraphRefs: string[];
  quote: string | null;
  quoteVerified: boolean;
  excerpt: string;
  retrievalScore: number | null;
}

export function toPreparedCitations(citations: GroundedCitation[]): PreparedCitation[] {
  return citations.map((citation) => ({
    marker: citation.marker,
    sourceLabel: citation.label,
    chunkId: citation.source.id,
    documentId: citation.source.documentId,
    documentTitle: citation.source.title,
    sourceType: citation.source.sourceType,
    scope: citation.source.scope,
    pageStart: citation.source.pageStart ?? null,
    pageEnd: citation.source.pageEnd ?? null,
    paragraphRefs: citation.source.paragraphRefs ?? [],
    quote: citation.quote,
    quoteVerified: citation.quoteVerified,
    excerpt: citation.source.content,
    retrievalScore: citation.source.score ?? null,
  }));
}

/** Lower case, letters and digits only, single spaces: "Apa itu Zakat?" and "apa itu zakat" are the same question. */
export function normaliseQuestion(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** The phrasings a prepared answer is matched on: the question, then its alternatives, without blanks or repeats. */
export function phrasingsOf(question: string, alternatives: unknown): string[] {
  const extra = Array.isArray(alternatives) ? alternatives.filter((item): item is string => typeof item === 'string') : [];
  const seen = new Set<string>();
  return [question, ...extra].map((item) => item.trim()).filter((item) => {
    const key = normaliseQuestion(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

/** Default similarity needed for an embedding match; AI_PREPARED_MATCH_THRESHOLD overrides it. */
export const DEFAULT_MATCH_THRESHOLD = 0.86;
export function matchThreshold(): number {
  const value = Number(process.env.AI_PREPARED_MATCH_THRESHOLD);
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : DEFAULT_MATCH_THRESHOLD;
}

export interface PreparedCandidate {
  id: string;
  phrasings: string[];
  vectors: number[][] | null;
}

export interface PreparedMatch {
  id: string;
  via: 'TEXT' | 'EMBEDDING';
  score: number;
  matchedPhrasing: string;
}

/**
 * The best prepared answer for a message: an exact phrasing wins outright; otherwise the closest embedding at or
 * above the threshold. Candidates are in order of preference, so ties go to the first.
 */
export function bestPreparedMatch(message: string, messageVector: number[] | null, candidates: PreparedCandidate[], threshold = matchThreshold()): PreparedMatch | null {
  const key = normaliseQuestion(message);
  if (!key) return null;
  for (const candidate of candidates) {
    const phrasing = candidate.phrasings.find((item) => normaliseQuestion(item) === key);
    if (phrasing) return { id: candidate.id, via: 'TEXT', score: 1, matchedPhrasing: phrasing };
  }
  if (!messageVector) return null;
  let best: PreparedMatch | null = null;
  for (const candidate of candidates) {
    (candidate.vectors ?? []).forEach((vector, index) => {
      const score = cosine(messageVector, vector);
      if (score >= threshold && (!best || score > best.score)) best = { id: candidate.id, via: 'EMBEDDING', score, matchedPhrasing: candidate.phrasings[index] ?? candidate.phrasings[0] };
    });
  }
  return best;
}

/** Reads stored vectors defensively: anything malformed counts as no vectors (text matching still works). */
export function storedVectors(value: unknown): number[][] | null {
  if (!Array.isArray(value)) return null;
  const vectors = value.filter((item): item is number[] => Array.isArray(item) && item.length > 0 && item.every((n) => typeof n === 'number'));
  return vectors.length ? vectors : null;
}

/**
 * Why a decision cannot be taken, or null. Two-person rule as for knowledge-base documents: the person who
 * prepared an answer does not approve it. An answer without sources is never approved.
 */
export function reviewBlocker(answer: { status: string; createdBy: string; groundingStatus: string; citationCount: number }, actorId: string, decision: PreparedDecision): string | null {
  if (decision === 'RETIRED') return answer.status === 'APPROVED' ? null : 'Only an approved answer can be retired.';
  if (answer.status !== 'DRAFT') return 'Only a draft answer can be approved or rejected.';
  if (decision === 'REJECTED') return null;
  if (answer.createdBy === actorId) return 'The person who prepared an answer cannot approve it; another knowledge-base manager must.';
  if (!answer.citationCount || (answer.groundingStatus as GroundingStatus) === 'NO_SOURCES' || answer.groundingStatus === 'UNSUPPORTED') return 'An answer that is not supported by cited sources cannot be approved. Prepare it again or add the documents it needs.';
  return null;
}
