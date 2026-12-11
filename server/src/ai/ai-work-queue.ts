/**
 * "Ada aset yang perlu disahkan?", "paparkan permohonan KYC", "what is waiting in Capital and Takaful?": a reviewer
 * asking what waits for them is answered from the work queues in the database, with the same roles and scope as
 * the screens, without the model or credits (role-based test of 11 December 2026, phase 4).
 */
import { LEGAL_REVIEWERS, SHARIAH_REVIEWERS } from '../asset-partnerships/asset-partnerships.service';
import { ASSET_OWNER_ROLES, ASSET_REVIEWER_ROLES } from '../assets/assets.service';
import { CAPITAL_REVIEWER_ROLES, TAKAFUL_REVIEWER_ROLES } from '../capital-takaful/capital-takaful.service';
import { LEGAL_ROLES, SHARIAH_ROLES } from '../contract-intelligence/agreement-review-rules';
import { OPERATORS } from '../distribution/distribution.service';
import { SETTLEMENT_ROLES } from '../investments/investments.service';
import { APPROVERS as TRANCHE_QUEUE_ROLES } from '../funding/funding.controller';
import { KYC_REVIEWER_ROLES } from '../kyc/kyc-workflow';
import { KYB_REVIEWER_ROLES } from '../organisation-kyb/organisation-kyb.service';
import { REPORT_VERIFIER_ROLES } from '../performance-reports/performance-reports.service';
import { EVIDENCE_VERIFIER_ROLES, FEASIBILITY_REVIEWER_ROLES } from './project-feasibility.dto';
import type { FactAnswer, FactItem, FactLanguage } from './ai-fact-lists';

/** Injection token of the agreement service, registered by the contract-intelligence module. */
export const AGREEMENT_QUEUE = 'AGREEMENT_QUEUE';

export type WorkSection = 'FEASIBILITY' | 'KYC' | 'ADDRESS' | 'KYB' | 'ASSETS' | 'PARTNERSHIPS' | 'AGREEMENTS' | 'CAPITAL' | 'TAKAFUL' | 'TRANCHES' | 'ORDERS' | 'PAYOUT_ACCOUNTS' | 'DISTRIBUTIONS' | 'PAYOUTS' | 'REPORTS' | 'SHARIAH_BOARD' | 'LEASES' | 'COLLECTIONS';

// Feasibility stages (not the sponsor's DRAFT) and evidence verification; the Super Admin has no stage of its own.
const FEASIBILITY_ROLES = new Set([...Object.entries(FEASIBILITY_REVIEWER_ROLES).filter(([stage]) => stage !== 'DRAFT').flatMap(([, roles]) => roles), ...EVIDENCE_VERIFIER_ROLES.filter((role) => role !== 'Super Admin')]);

/** Who decides each queue: the same role lists the services check. */
const SECTION_ROLES: Record<WorkSection, ReadonlySet<string>> = {
  FEASIBILITY: FEASIBILITY_ROLES,
  KYC: new Set<string>(KYC_REVIEWER_ROLES),
  ADDRESS: new Set<string>(KYC_REVIEWER_ROLES),
  KYB: new Set(KYB_REVIEWER_ROLES),
  ASSETS: ASSET_REVIEWER_ROLES,
  PARTNERSHIPS: new Set([...LEGAL_REVIEWERS, ...SHARIAH_REVIEWERS]),
  AGREEMENTS: new Set<string>([...LEGAL_ROLES, ...SHARIAH_ROLES]),
  CAPITAL: new Set(CAPITAL_REVIEWER_ROLES),
  TAKAFUL: new Set(TAKAFUL_REVIEWER_ROLES),
  TRANCHES: new Set<string>(TRANCHE_QUEUE_ROLES),
  ORDERS: SETTLEMENT_ROLES,
  PAYOUT_ACCOUNTS: OPERATORS,
  DISTRIBUTIONS: OPERATORS,
  PAYOUTS: OPERATORS,
  REPORTS: new Set(REPORT_VERIFIER_ROLES),
  // As ShariahService.centralMalaysia and decide (the Malaysia node only).
  SHARIAH_BOARD: new Set(['Super Admin', 'Shariah Advisor', 'Shariah Reviewer', 'Shariah Committee']),
  // Direct leases (Ijarah) wait for a Legal and a Shariah approval, like partnerships.
  LEASES: new Set([...LEGAL_REVIEWERS, ...SHARIAH_REVIEWERS]),
  // Rent collection is the owner's own team (its COLLECTION and LEGAL duties), not a platform reviewer.
  COLLECTIONS: ASSET_OWNER_ROLES,
};

// Queues of the asker's own business rather than a review: answered only when the question names them.
const OWN_BUSINESS_SECTIONS: ReadonlySet<WorkSection> = new Set(['COLLECTIONS']);
const SECTIONS = Object.keys(SECTION_ROLES) as WorkSection[];

/** How a question names each queue (English or Malay). "Settlement" names all four settlement queues. */
const SECTION_WORDS: Record<WorkSection, RegExp> = {
  FEASIBILITY: /\b(feasibility|kebolehlaksanaan|projek|project|projects|investment\s+committee|final\s+decision|keputusan\s+akhir|evidence|bukti\s+projek)\b/i,
  KYC: /\bkyc\b|\bidenti(ty|ti)\b/i,
  ADDRESS: /\b(alamat|address)\b/i,
  KYB: /\b(kyb|pdp|organisasi|organi[sz]ations?|syarikat|compan(y|ies))\b/i,
  ASSETS: /\b(aset|asset|assets)\b/i,
  PARTNERSHIPS: /\b(partnerships?|perkongsian|engagements?)\b/i,
  AGREEMENTS: /\b(agreements?|perjanjian|kontrak|contracts?)\b/i,
  CAPITAL: /\b(capital|modal)\b/i,
  TAKAFUL: /\b(takaful|insurans|insurance)\b/i,
  TRANCHES: /\b(tranches?|fund(ing)?\s+release|release\s+of\s+funds|pengeluaran\s+dana|keluarkan\s+dana|funding\s+requests?)\b/i,
  ORDERS: /\b(orders?|pesanan|settlement|settle\w*|investor\s+payments?|bayaran\s+pelabur|transfers?|pindahan)\b/i,
  PAYOUT_ACCOUNTS: /\b(settlement|payout\s+accounts?|akaun\s+(bayaran|bank)|bank\s+accounts?)\b/i,
  DISTRIBUTIONS: /\b(settlement|distributions?|agihan|profit\s+distribution)\b/i,
  PAYOUTS: /\b(settlement|payouts?|bayaran\s+keluar)\b/i,
  REPORTS: /\b(reports?|laporan|prestasi|performance)\b/i,
  SHARIAH_BOARD: /\b(shariah\s+board|lembaga\s+shariah|shariah\s+reviews?|semakan\s+shariah|central)\b/i,
  LEASES: /\b(leases?|sewaan|ijarah|penyewa|tenants?)\b/i,
  COLLECTIONS: /\b(kutipan|collections?|tunggakan|arrears|overdue|tertunggak|unpaid\s+rent|sewa\s+(belum|tidak)\s+dibayar|legal\s+pack)\b/i,
};

// "Asset partnership" names the partnership queue, not asset verification.
const subjectText = (message: string) => message.replace(/\basset\s+partnerships?\b|\bperkongsian\s+aset\b/gi, ' partnership ');

// Something waiting for a decision.
const QUEUE_STATE = /\b(pending|menunggu|awaiting|waiting|outstanding|queue|barisan|inbox|belum\s+(di)?(semak|sahkan|luluskan|proses)|perlu\s+(di)?(semak|sahkan|luluskan|proses|bayar)|perlu\s+(saya|kami)\s+(semak|sahkan|luluskan|proses)|untuk\s+(di)?(semak|sahkan|luluskan|proses|bayar)|to\s+(review|verify|check|approve|confirm|settle|process|pay|decide))\b/i;
// "Tugas settlement apa yang ada?": tasks the asker has now, not the duties of a role.
const TASK_WORDS = /\b(tugas|tasks?|kerja|work)\b/i;
const ANY_WORDS = /\b(ada|any|berapa|how\s+many|apa\s+(sahaja|saja)|what('?s|\s+is)?|my|saya|i|me|today|hari\s+ini)\b/i;
const LIST_WORDS = /\b(senarai\w*|list|show|tunjuk\w*|papar\w*|lihat|view)\b/i;
// Guidance about the work, answered from the platform guides: "what should I check before approving KYC?"
const GUIDE_WORDS = /\b(responsibilit\w*|tanggungjawab|peranan|role|duties|should|patut\w*|harus|bagaimana|macam\s+mana|cara|langkah|steps?|why|kenapa|mengapa|explain|terangkan|jelaskan|sebelum|before|apakah\s+maklumat|what\s+information)\b|\bhow\b(?!\s+many)/i;

/** The queues a role decides. */
export function workSectionsFor(role: string): WorkSection[] {
  return SECTIONS.filter((section) => SECTION_ROLES[section].has(role));
}

/** Whether a reviewer asks what waits for them. */
export function isWorkQueueQuestion(message: string, role: string): boolean {
  const mine = workSectionsFor(role);
  if (!mine.length) return false;
  const text = message.trim();
  if (!text || GUIDE_WORDS.test(text)) return false;
  // An asset owner's "senarai aset saya" stays their asset list: only a named collection queue is answered here.
  if (mine.every((section) => OWN_BUSINESS_SECTIONS.has(section))) {
    return mine.some((section) => SECTION_WORDS[section].test(text)) && (QUEUE_STATE.test(text) || ANY_WORDS.test(text) || LIST_WORDS.test(text));
  }
  const subject = SECTIONS.some((section) => SECTION_WORDS[section].test(subjectText(text)));
  if (QUEUE_STATE.test(text) && (subject || ANY_WORDS.test(text))) return true;
  if (TASK_WORDS.test(text) && ANY_WORDS.test(text)) return true;
  // A bare list request needs a queue named by more than "project": "senaraikan projek yang dibuka" is not a queue.
  const queueNamed = SECTIONS.some((section) => SECTION_WORDS[section].test(subjectText(text).replace(/\b(projek|project|projects)\b/gi, ' ')));
  return LIST_WORDS.test(text) && queueNamed && text.split(/\s+/).length <= 10;
}

/** The queues a question asks about: those it names, or every queue of the role; and those it names outside the role. */
export function requestedSections(message: string, role: string): { sections: WorkSection[]; notMine: WorkSection[] } {
  const mine = workSectionsFor(role);
  const named = SECTIONS.filter((section) => SECTION_WORDS[section].test(subjectText(message)));
  if (!named.length) return { sections: mine, notMine: [] };
  return { sections: named.filter((section) => mine.includes(section)), notMine: named.filter((section) => !mine.includes(section)) };
}

/** "Menunggu lebih 3 hari", "waiting more than 5 days": only older items. */
export function olderThanDays(message: string): number | null {
  const match = message.match(/\b(?:lebih(?:\s+dari(?:pada)?)?|more\s+than|over|exceeding|melebihi)\s+(\d{1,3})\s*(?:hari|days?)\b/i);
  return match ? Number(match[1]) : null;
}

export interface WorkTask { id: string; ref: string; since: Date | null; fields: Array<[string, string]>; state?: string }
export interface WorkQueueSection { section: WorkSection; total: number; tasks: WorkTask[] }

const TEXT = {
  en: {
    title: (n: number) => `Work waiting for your decision (${n}), oldest first:`,
    nothing: 'Nothing is waiting for your decision in',
    notMine: (names: string) => `${names}: not decided by your role, so not listed.`,
    more: (n: number) => `and ${n} more`,
    where: 'Where',
    waiting: (days: number) => (days < 1 ? 'today' : days === 1 ? '1 day' : `${days} days`),
    olderThan: (days: number) => ` (waiting more than ${days} days)`,
    note: 'From the system\'s queues at the time of this answer. Only items you may decide are listed: never your own, nor your own organisation\'s where the rule forbids it. Decide each one on its screen.',
    section: {
      FEASIBILITY: ['Project reviews to decide', 'AI Wealth Engine › Project Feasibility'],
      KYC: ['KYC applications to review', 'Admin Center › KYC Verification'],
      KYB: ['Organisations to verify (KYB, PDP)', 'Admin Center › Organisation Verification'],
      PARTNERSHIPS: ['Asset partnerships to approve', 'Asset Partnerships'],
      AGREEMENTS: ['Agreements to review', 'Contracts'],
      TRANCHES: ['Tranche releases', 'Dashboard › Funding requests (or Admin Center › Settlement Clearing)'],
      REPORTS: ['Performance reports to verify', 'Documents'],
      SHARIAH_BOARD: ['Shariah board reviews (Malaysia)', 'AI Wealth Engine › Shariah Board Reviews'],
      LEASES: ['Direct leases to approve', 'Leasing › To review'],
      COLLECTIONS: ['Rent collection cases', 'Leasing › Collection'],
      ADDRESS: ['Address changes to review', 'Admin Center › KYC Verification › Address Changes'],
      ASSETS: ['Assets to verify', 'Assets (status Submitted)'],
      CAPITAL: ['Sponsor capital to check', 'Dashboard › Capital and takaful to check'],
      TAKAFUL: ['Takaful policies to verify', 'Dashboard › Capital and takaful to check'],
      ORDERS: ['Investor payments to confirm', 'Financials › Settlement'],
      PAYOUT_ACCOUNTS: ['Payout accounts to verify', 'Admin Center › Payout Account Verification'],
      DISTRIBUTIONS: ['Profit distributions to move on', 'Financials › Profit distribution'],
      PAYOUTS: ['Payouts to send or confirm', 'Financials › Profit distribution › Pay out / Bank statement'],
    } as Record<WorkSection, [string, string]>,
  },
  ms: {
    title: (n: number) => `Kerja yang menunggu keputusan anda (${n}), yang paling lama dahulu:`,
    nothing: 'Tiada apa yang menunggu keputusan anda dalam',
    notMine: (names: string) => `${names}: bukan diputuskan oleh peranan anda, jadi tidak disenaraikan.`,
    more: (n: number) => `dan ${n} lagi`,
    where: 'Di mana',
    waiting: (days: number) => (days < 1 ? 'hari ini' : `${days} hari`),
    olderThan: (days: number) => ` (menunggu lebih ${days} hari)`,
    note: 'Daripada barisan kerja dalam sistem pada masa jawapan ini. Hanya item yang boleh anda putuskan disenaraikan: bukan milik anda sendiri, dan bukan milik organisasi anda jika peraturan melarangnya. Putuskan setiap satu di skrinnya.',
    section: {
      FEASIBILITY: ['Semakan projek untuk diputuskan', 'AI Wealth Engine › Project Feasibility'],
      KYC: ['Permohonan KYC untuk disemak', 'Admin Center › KYC Verification'],
      KYB: ['Organisasi untuk disahkan (KYB, PDP)', 'Admin Center › Organisation Verification'],
      PARTNERSHIPS: ['Perkongsian aset untuk diluluskan', 'Asset Partnerships'],
      AGREEMENTS: ['Perjanjian untuk disemak', 'Contracts'],
      TRANCHES: ['Pengeluaran tranche', 'Dashboard › Funding requests (atau Admin Center › Settlement Clearing)'],
      REPORTS: ['Laporan prestasi untuk disahkan', 'Documents'],
      SHARIAH_BOARD: ['Semakan Shariah board (Malaysia)', 'AI Wealth Engine › Shariah Board Reviews'],
      LEASES: ['Sewaan terus untuk diluluskan', 'Sewaan › To review'],
      COLLECTIONS: ['Kes kutipan sewa', 'Sewaan › Collection'],
      ADDRESS: ['Permintaan tukar alamat untuk disemak', 'Admin Center › KYC Verification › Address Changes'],
      ASSETS: ['Aset untuk disahkan', 'Assets (status Submitted)'],
      CAPITAL: ['Modal penaja untuk disemak', 'Dashboard › Capital and takaful to check'],
      TAKAFUL: ['Polisi takaful untuk disahkan', 'Dashboard › Capital and takaful to check'],
      ORDERS: ['Bayaran pelabur untuk disahkan', 'Financials › Settlement'],
      PAYOUT_ACCOUNTS: ['Akaun bayaran untuk disahkan', 'Admin Center › Payout Account Verification'],
      DISTRIBUTIONS: ['Agihan untung untuk diteruskan', 'Financials › Profit distribution'],
      PAYOUTS: ['Bayaran keluar untuk dihantar atau disahkan', 'Financials › Profit distribution › Pay out / Bank statement'],
    } as Record<WorkSection, [string, string]>,
  },
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The website page each queue is decided on (page ids of src/ai/pageCommands.ts); "reviews" is My reviews. */
export const SECTION_PAGE: Record<WorkSection, string> = {
  FEASIBILITY: 'reviews', KYC: 'kyc-review', ADDRESS: 'kyc-review', KYB: 'reviews', ASSETS: 'assets', PARTNERSHIPS: 'asset-partnerships',
  AGREEMENTS: 'contracts', CAPITAL: 'capital-takaful', TAKAFUL: 'capital-takaful', TRANCHES: 'dashboard', ORDERS: 'financials',
  PAYOUT_ACCOUNTS: 'admin-center', DISTRIBUTIONS: 'financials', PAYOUTS: 'financials', REPORTS: 'documents', SHARIAH_BOARD: 'reviews',
  LEASES: 'leasing', COLLECTIONS: 'leasing',
};

/** The answer: one card per item (oldest first, a few per queue), a card for the rest, and the empty queues named. */
export function workQueueAnswer(queues: WorkQueueSection[], notMine: WorkSection[], language: FactLanguage, olderThan: number | null = null, asOf = new Date()): FactAnswer {
  const text = TEXT[language];
  const items: FactItem[] = [];
  for (const queue of queues) {
    const [name, where] = text.section[queue.section];
    const open = { page: SECTION_PAGE[queue.section], label: language === 'ms' ? 'Buka skrin' : 'Open screen' };
    for (const task of queue.tasks) {
      const days = task.since ? Math.floor((asOf.getTime() - task.since.getTime()) / DAY_MS) : null;
      items.push({
        id: task.id, kind: 'TASK', title: task.ref, subtitle: name, status: task.state ?? (days === null ? '' : text.waiting(days)),
        fields: [...task.fields.map(([label, value]) => ({ label, value })), ...(task.state && days !== null ? [{ label: language === 'ms' ? 'Menunggu' : 'Waiting', value: text.waiting(days) }] : []), { label: text.where, value: where }],
        open,
      });
    }
    if (queue.total > queue.tasks.length) items.push({ id: `${queue.section}-more`, kind: 'SUMMARY', title: `${name}: ${text.more(queue.total - queue.tasks.length)}`, status: String(queue.total), fields: [{ label: text.where, value: where }], open });
  }
  const total = queues.reduce((sum, queue) => sum + queue.total, 0);
  const empty = queues.filter((queue) => !queue.total).map((queue) => text.section[queue.section][0]);
  const lines: string[] = [];
  if (empty.length) lines.push(`${text.nothing}: ${empty.join('; ')}${olderThan !== null ? text.olderThan(olderThan) : ''}.`);
  if (notMine.length) lines.push(text.notMine(notMine.map((section) => text.section[section][0]).join('; ')));
  lines.push(text.note);
  const note = lines.join(' ');
  const heading = `${text.title(total)}${olderThan !== null ? text.olderThan(olderThan) : ''}`;
  const body = items.map((item, index) => [`${index + 1}. ${item.title}${item.subtitle ? ` — ${item.subtitle}` : ''}${item.status ? ` (${item.status})` : ''}`, ...item.fields.map((field) => `   ${field.label}: ${field.value}`)].join('\n'));
  const answer = total ? [heading, '', ...body, '', note].join('\n') : note;
  return { answer, facts: { kind: 'MY_WORK_QUEUE', items, asOf: asOf.toISOString() } };
}
