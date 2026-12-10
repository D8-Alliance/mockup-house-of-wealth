/**
 * "Bila membership saya tamat?", "berapa baki kredit AI saya?": the asker's own membership and AI credits, answered
 * from the database like the other fact lists (no model, no credits). The knowledge base holds AAOIFI standards,
 * not anyone's account, so these questions used to get an unrelated, charged answer.
 */
import type { FactAnswer, FactField, FactItem, FactLanguage } from './ai-fact-lists';

// Words that only mean the platform account; "plan" and "pelan" also name project plans, so they count only alone.
const ACCOUNT_WORDS = /\b(membership|keahlian|langganan|subscription|kredit|credits?)\b/i;
const PLAN_WORDS = /\b(plan|pelan)\b/i;
const RECORD_WORDS = /\b(projek|project|projects|pool|pools|aset|asset|assets|perniagaan|business)\b/i;
const STATUS_WORDS = /\b(expir\w*|tamat|luput|habis|bila|when|berapa|baki|balance|renew\w*|perbaharu\w*|status|aktif|active|remaining|left|tinggal|sampai|until|how\s+(much|many))\b/i;
// The asker's own account ("saya", "my") or the platform's ("AI membership", "kredit AI"), so "when does a
// partner's membership end under FAS 4?" stays with the knowledge base.
const OWN_WORDS = /\b(my|mine|i|me|saya|aku|sy|ai)\b/i;
// Credit as a financing term ("credit sale", "risiko kredit") is a standards question, not the AI wallet.
const FINANCE_CREDIT_WORDS = /\b(sale|sales|jualan|risk|risiko|facility|facilities|kemudahan|card|kad|loss\w*|kerugian|rating|purchase|pembelian|murabah\w*|tawarruq|bai|debt|hutang)\b/i;
// "Bila membership expired?": a short question about membership is about the asker's own.
const SHORT_QUESTION_WORDS = 5;

/** "Bila membership saya tamat?", "berapa baki kredit AI saya?": the asker's own membership or AI credits. */
export function isMembershipQuestion(message: string): boolean {
  const text = message.trim();
  if (!text || text.length > 300) return false;
  const account = ACCOUNT_WORDS.test(text) || (PLAN_WORDS.test(text) && !RECORD_WORDS.test(text));
  if (!account || !STATUS_WORDS.test(text)) return false;
  if (OWN_WORDS.test(text)) return true;
  return text.split(/\s+/).length <= SHORT_QUESTION_WORDS && !FINANCE_CREDIT_WORDS.test(text);
}

export interface MembershipFacts {
  planName: string;
  /** FREE, ACTIVE, EXPIRING_SOON or GRACE (MembershipService.getMembershipStatus). */
  lifecycleStatus: string;
  billingInterval: string;
  currentPeriodEnd: Date;
  daysRemaining: number;
  graceEndsAt: Date | null;
  pendingPayments: number;
  creditExempt: boolean;
  availableCredits: number;
  /** What is left of this cycle's free allowance (spent first, expires at resetDate). */
  allowanceRemaining: number;
  /** Purchased and bonus credits: they do not expire. */
  paidCredits: number;
  resetDate: Date | null;
}

const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : '-');

const TEXT = {
  ms: {
    heading: 'Keahlian dan kredit AI anda:',
    plan: 'Pelan', status: 'Status', ends: 'Tempoh semasa tamat', grace: 'Tempoh tangguh hingga', interval: 'Bil', credits: 'Kredit AI tersedia',
    allowance: 'Peruntukan percuma', paid: 'Kredit dibeli atau bonus', pending: 'Bayaran keahlian belum selesai',
    monthly: 'bulanan', annual: 'tahunan', daysLeft: (days: number) => `${days} hari lagi`,
    statusName: { FREE: 'Percuma', ACTIVE: 'Aktif', EXPIRING_SOON: 'Hampir tamat', GRACE: 'Tempoh tangguh (sudah tamat)' } as Record<string, string>,
    allowanceValue: (credits: number, reset: string) => `${credits}, luput pada ${reset}`,
    paidValue: (credits: number) => `${credits} (tidak luput)`,
    exempt: 'Tidak dikenakan (peranan staf)',
    pendingValue: (count: number) => `${count}: jika anda baru membayar, status dikemas kini sebaik bayaran disahkan`,
    notePaid: 'Pelan berbayar diperbaharui secara manual (ToyyibPay) di halaman Membership. Selepas tarikh tamat, pelan masih boleh digunakan sepanjang tempoh tangguh, kemudian bertukar ke pelan Percuma.',
    noteFree: 'Pelan Percuma tidak tamat: peruntukan kredit baharu diberi setiap tempoh. Naik taraf di halaman Membership.',
  },
  en: {
    heading: 'Your membership and AI credits:',
    plan: 'Plan', status: 'Status', ends: 'Current period ends', grace: 'Grace period until', interval: 'Billing', credits: 'AI credits available',
    allowance: 'Free allowance', paid: 'Purchased or bonus credits', pending: 'Membership payments pending',
    monthly: 'monthly', annual: 'annual', daysLeft: (days: number) => `${days} days left`,
    statusName: { FREE: 'Free', ACTIVE: 'Active', EXPIRING_SOON: 'Expiring soon', GRACE: 'Grace period (expired)' } as Record<string, string>,
    allowanceValue: (credits: number, reset: string) => `${credits}, expires on ${reset}`,
    paidValue: (credits: number) => `${credits} (do not expire)`,
    exempt: 'Not charged (staff role)',
    pendingValue: (count: number) => `${count}: if you have just paid, the status updates once the payment is confirmed`,
    notePaid: 'Paid plans are renewed manually (ToyyibPay) on the Membership page. After the end date the plan stays usable for the grace period, then moves to the Free plan.',
    noteFree: 'The Free plan does not expire: a new credit allowance is given each period. Upgrade on the Membership page.',
  },
};

export function membershipAnswer(facts: MembershipFacts, language: FactLanguage, asOf = new Date()): FactAnswer {
  const t = TEXT[language];
  const free = facts.lifecycleStatus === 'FREE';
  const fields: FactField[] = [
    { label: t.status, value: t.statusName[facts.lifecycleStatus] ?? facts.lifecycleStatus },
    ...(free ? [] : [
      { label: t.ends, value: `${day(facts.currentPeriodEnd)} (${t.daysLeft(facts.daysRemaining)})` },
      ...(facts.graceEndsAt ? [{ label: t.grace, value: day(facts.graceEndsAt) }] : []),
      { label: t.interval, value: facts.billingInterval === 'annual' ? t.annual : t.monthly },
    ]),
    ...(facts.creditExempt ? [{ label: t.credits, value: t.exempt }] : [
      { label: t.credits, value: String(facts.availableCredits) },
      { label: t.allowance, value: t.allowanceValue(facts.allowanceRemaining, day(facts.resetDate)) },
      ...(facts.paidCredits ? [{ label: t.paid, value: t.paidValue(facts.paidCredits) }] : []),
    ]),
    ...(facts.pendingPayments ? [{ label: t.pending, value: t.pendingValue(facts.pendingPayments) }] : []),
  ];
  const item: FactItem = { id: 'membership', kind: 'SUMMARY', title: `${t.plan}: ${facts.planName}`, status: t.statusName[facts.lifecycleStatus] ?? facts.lifecycleStatus, fields };
  const note = free ? t.noteFree : t.notePaid;
  const answer = [t.heading, '', `1. ${item.title}`, ...fields.map((field) => `   ${field.label}: ${field.value}`), '', note].join('\n');
  return { answer, facts: { kind: 'MY_MEMBERSHIP', items: [item], asOf: asOf.toISOString() } };
}
