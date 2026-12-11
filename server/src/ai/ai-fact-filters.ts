/**
 * Narrowing a fact list to what the question asks for: "list only verified assets", "how much has Menara Hidayah
 * earned?", "berapa untung Durian Musang King?". Without these the answer listed everything or the overall total.
 */
import type { FactLanguage } from './ai-fact-lists';

export interface AssetStatusFilter { statuses: string[]; label: { ms: string; en: string } }

// Checked in order: "not verified" and "belum disahkan" before "verified".
const ASSET_STATUS_FILTERS: Array<[RegExp, AssetStatusFilter]> = [
  [/\b(unverified|not\s+(yet\s+)?verified|belum\s+(di)?sah\w*|tidak\s+(di)?sah\w*|pending|menunggu|under\s+review|dalam\s+semakan|submitted|dihantar)\b/i,
    { statuses: ['DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED'], label: { ms: 'belum disahkan', en: 'not yet verified' } }],
  [/\b(rejected|ditolak)\b/i, { statuses: ['REJECTED'], label: { ms: 'ditolak', en: 'rejected' } }],
  [/\b(drafts?|draf)\b/i, { statuses: ['DRAFT'], label: { ms: 'masih draf', en: 'still drafts' } }],
  [/\b(verified|(telah|sudah)?\s*disahkan|sah)\b/i, { statuses: ['VERIFIED'], label: { ms: 'disahkan', en: 'verified' } }],
];

/** The asset statuses the question limits the list to, or null for all. */
export function assetStatusFilter(message: string): AssetStatusFilter | null {
  return ASSET_STATUS_FILTERS.find(([pattern]) => pattern.test(message))?.[1] ?? null;
}

export const filterLabel = (filter: AssetStatusFilter | null, language: FactLanguage) => (filter ? filter.label[language] : null);

// Words in record names that say nothing about which record is meant.
const GENERIC = new Set(['the', 'and', 'dan', 'of', 'for', 'untuk', 'di', 'at', 'project', 'projek', 'asset', 'aset', 'pool', 'ladang', 'sdn', 'bhd', 'berhad', 'phase', 'fasa', 'my', 'saya']);
const words = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** Whether the question names this record: its whole name, or (for a longer name) two of its distinctive words. */
export function namesRecord(message: string, name: string): boolean {
  const asked = ` ${words(message).join(' ')} `;
  const nameWords = words(name);
  if (!nameWords.length) return false;
  if (asked.includes(` ${nameWords.join(' ')} `)) return true;
  const distinctive = nameWords.filter((word) => word.length >= 3 && !GENERIC.has(word));
  const askedWords = new Set(words(message));
  const found = distinctive.filter((word) => askedWords.has(word)).length;
  return distinctive.length === 1 ? found === 1 && distinctive[0].length >= 5 : found >= 2;
}

/** The rows the question names; null when it names none of them (then the answer covers all). */
export function namedRows<T>(message: string, rows: T[], name: (row: T) => string): T[] | null {
  const named = rows.filter((row) => namesRecord(message, name(row)));
  return named.length ? named : null;
}
