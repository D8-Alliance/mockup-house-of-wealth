/**
 * Two checks before a knowledge-base question reaches the model:
 * - the reply language: the sources are in English, so a Malay question was often answered in English (and a
 *   Malay conversation pulled English questions into Malay). The language is decided here and sent explicitly.
 * - the standard asked about: "According to AAOIFI FAS 16..." was answered from FAS 1 when FAS 16 was not among
 *   the sources. A named standard is looked for first; when the knowledge base has none of it, the chat says so.
 */
import { GroundedAnswer, noSourcesAnswer } from './ai-citations';

export type ChatLanguage = 'ms' | 'en';

const MALAY = new Set(['apa', 'apakah', 'bagaimana', 'bagaimanakah', 'adakah', 'berapa', 'bila', 'bilakah', 'kenapa', 'mengapa', 'mana', 'manakah', 'siapa',
  'saya', 'kami', 'kita', 'anda', 'awak', 'aku', 'yang', 'dan', 'atau', 'untuk', 'dengan', 'dalam', 'kepada', 'daripada', 'pada', 'ini', 'itu', 'ialah', 'adalah',
  'tidak', 'tiada', 'bukan', 'boleh', 'perlu', 'patut', 'sebelum', 'selepas', 'telah', 'sudah', 'belum', 'akan', 'ada', 'oleh', 'juga', 'sahaja', 'tentang', 'mengenai',
  'semak', 'menyemak', 'maklumat', 'permohonan', 'projek', 'aset', 'dokumen', 'terangkan', 'jelaskan', 'senaraikan', 'tunjukkan', 'dinyatakan', 'piawaian', 'apabila', 'jika', 'kalau']);
const ENGLISH = new Set(['what', 'which', 'how', 'why', 'when', 'where', 'who', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'can', 'could', 'should', 'would', 'will',
  'the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'with', 'about', 'and', 'or', 'not', 'my', 'i', 'me', 'we', 'our', 'you', 'your', 'this', 'that', 'these', 'those',
  'before', 'after', 'there', 'any', 'have', 'has', 'need', 'explain', 'describe', 'according', 'cover', 'covers', 'standard', 'information', 'review', 'check']);

/** The language to answer in: the one most of the question's common words belong to; English on a tie. */
export function questionLanguage(question: string): ChatLanguage {
  const words = question.toLowerCase().match(/\p{L}+/gu) ?? [];
  let malay = 0;
  let english = 0;
  for (const word of words) {
    if (MALAY.has(word)) malay += 1;
    if (ENGLISH.has(word)) english += 1;
  }
  return malay > english ? 'ms' : 'en';
}

/** The instruction added to the model's prompt. */
export function replyLanguageInstruction(language: ChatLanguage): string {
  return language === 'ms'
    ? 'Write the "answer" and "limitations" in Bahasa Melayu (Malay), even though the sources are in English. Keep each citation quote exactly as it is in the source.'
    : 'Write the "answer" and "limitations" in English. Keep each citation quote exactly as it is in the source.';
}

// AAOIFI families: Financial Accounting (FAS), Shariah (SS), Governance (GS), Auditing (AAS), Ethics (ES).
const STANDARD = /\b(FAS|SS|GS|AAS|ES)\s*(?:no\.?\s*)?-?\s*(\d{1,3})\b/gi;

/** The standards a text names, normalised as "FAS 16". */
export function namedStandards(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(STANDARD)) found.add(`${match[1].toUpperCase()} ${Number(match[2])}`);
  return [...found];
}

/** Whether a source (its title, then its opening text) is the given standard, e.g. "FAS 16" and not "FAS 1". */
export function sourceIsStandard(source: { title: string; content?: string }, standard: string): boolean {
  if (namedStandards(source.title).includes(standard)) return true;
  return namedStandards((source.content ?? '').slice(0, 300)).includes(standard);
}

/** The answer when the knowledge base has none of the standards the question names: no model, no credits. */
export function standardsMissingAnswer(standards: string[], language: ChatLanguage): GroundedAnswer {
  const names = standards.join(', ');
  const base = noSourcesAnswer();
  return {
    ...base,
    answer: language === 'ms'
      ? `${names} tiada dalam pangkalan pengetahuan yang diluluskan, jadi saya tidak dapat memberi jawapan bersumber mengenainya. Saya tidak menjawab daripada piawaian lain supaya jawapan tidak tersilap piawaian. Minta pengurus pangkalan pengetahuan menambah dan meluluskan ${names}, atau tanya tentang piawaian yang ada.`
      : `${names} is not in the approved knowledge base, so I cannot give a sourced answer about it. I do not answer from another standard, so that the answer is not about the wrong one. Ask a knowledge-base manager to add and approve ${names}, or ask about a standard that is available.`,
    limitations: [language === 'ms' ? `${names} tiada dalam pangkalan pengetahuan.` : `${names} is not in the knowledge base.`],
  };
}

/** The general "nothing matched" answer, in the question's language. */
export function localisedNoSources(language: ChatLanguage): GroundedAnswer {
  const base = noSourcesAnswer();
  if (language === 'en') return base;
  return {
    ...base,
    answer: 'Pangkalan pengetahuan yang diluluskan tidak mengandungi maklumat yang berkaitan dengan soalan ini, jadi saya tidak dapat memberi jawapan bersumber. Cuba tanya dengan cara lain, atau minta pengurus pangkalan pengetahuan menambah dan meluluskan rujukan yang berkaitan.',
    limitations: ['Tiada sumber pangkalan pengetahuan yang diluluskan sepadan dengan soalan ini.'],
  };
}
