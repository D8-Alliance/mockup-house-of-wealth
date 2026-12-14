/**
 * "Summarize this page" / "ringkaskan halaman ini": the website chat sends the page it was opened on (a navigation
 * tab), and the answer says what the page is for and lists the asker's work waiting on it, from the database.
 * The model is not asked (it cannot see the screen) and no credits are charged.
 */
import type { FactAnswer, FactLanguage } from './ai-fact-lists';
import { SECTION_PAGE, workSectionsFor, type WorkSection } from './ai-work-queue';

/** The website's navigation tabs (src/types.ts NavTab). */
export const WEB_PAGES = [
  'dashboard', 'ai-engine', 'admin-center', 'sponsor-portal', 'marketplace', 'pooling', 'investments', 'assets', 'asset-partnerships',
  'leasing', 'contracts', 'wallet', 'financials', 'beneficiaries', 'documents', 'ledger', 'profile', 'membership', 'billing-transactions', 'estate-cases',
] as const;
export type WebPage = (typeof WEB_PAGES)[number];

const EN = /\b(summari[sz]e|summary|overview|explain|describe|what(?:'s| is| does| can i do)?)\b.*\b(this|current|the current)\s+(page|screen|tab|view)\b|\bwhat am i (looking at|seeing)\b/i;
const MS = /\b(ringkas(?:kan)?|ringkasan|rumus(?:kan)?|terang(?:kan)?|jelas(?:kan)?|apa(?:kah)?|huraikan)\b.*\b(halaman|skrin|laman|muka surat|page|tab)\s+(ini|ni|sekarang|semasa)\b/i;

export function isPageSummaryQuestion(message: string): boolean {
  const text = message.trim();
  return text.length <= 160 && (EN.test(text) || MS.test(text));
}

/** The tab each work-queue screen is on (src/ai/pageCommands.ts WEB_PAGE_TAB). */
const PAGE_TAB: Record<string, WebPage> = {
  reviews: 'dashboard', 'capital-takaful': 'dashboard', dashboard: 'dashboard', 'kyc-review': 'admin-center', 'admin-center': 'admin-center',
  assets: 'assets', 'asset-partnerships': 'asset-partnerships', contracts: 'contracts', financials: 'financials', documents: 'documents', leasing: 'leasing',
};

/** The asker's work queues that are decided on this page. */
export function pageWorkSections(page: WebPage, role: string): WorkSection[] {
  return workSectionsFor(role).filter((section) => PAGE_TAB[SECTION_PAGE[section]] === page);
}

const PAGES: Record<WebPage, Record<FactLanguage, [string, string]>> = {
  dashboard: {
    en: ['Dashboard', 'Your starting page: figures for your role, notifications, and for reviewers the "My reviews" box with what is waiting for your decision.'],
    ms: ['Dashboard', 'Halaman utama anda: angka untuk peranan anda, notifikasi, dan bagi penyemak kotak "My reviews" yang menunjukkan apa yang menunggu keputusan anda.'],
  },
  'ai-engine': {
    en: ['AI Wealth Engine', 'AI tools: project feasibility analysis, Shariah board reviews, the knowledge base and the AI chat.'],
    ms: ['AI Wealth Engine', 'Alat AI: analisis kebolehlaksanaan projek, semakan Shariah board, pangkalan pengetahuan dan chat AI.'],
  },
  'admin-center': {
    en: ['Admin Center', 'Administration and verification: users and roles, KYC and organisation (KYB) verification, payout accounts and settlement clearing, as your role allows.'],
    ms: ['Admin Center', 'Pentadbiran dan pengesahan: pengguna dan peranan, pengesahan KYC dan organisasi (KYB), akaun bayaran dan penjelasan settlement, mengikut peranan anda.'],
  },
  'sponsor-portal': {
    en: ['Sponsor Portal', 'Project sponsors register projects, upload feasibility evidence, follow each review stage and request funding tranches.'],
    ms: ['Sponsor Portal', 'Penaja projek mendaftar projek, memuat naik bukti kebolehlaksanaan, mengikuti setiap peringkat semakan dan memohon tranche pembiayaan.'],
  },
  marketplace: {
    en: ['Marketplace', 'Approved projects and pools open to investors, with their terms, documents and risk information.'],
    ms: ['Marketplace', 'Projek dan pool yang diluluskan dan dibuka kepada pelabur, dengan terma, dokumen dan maklumat risiko.'],
  },
  pooling: {
    en: ['Pooling', 'Wealth pools: how much is raised, who has joined, and the pool\'s status from open to closed.'],
    ms: ['Pooling', 'Pool kekayaan: jumlah yang dikumpul, siapa yang menyertai, dan status pool dari dibuka hingga ditutup.'],
  },
  investments: {
    en: ['Investments', 'Your investments: amounts, units, the projects and pools they are in, and their earnings.'],
    ms: ['Investments', 'Pelaburan anda: jumlah, unit, projek dan pool yang disertai, dan pendapatan.'],
  },
  assets: {
    en: ['Assets', 'Registered assets with their documents and verification status; asset owners register assets here and reviewers verify submitted ones.'],
    ms: ['Assets', 'Aset berdaftar dengan dokumen dan status pengesahan; pemilik aset mendaftar aset di sini dan penyemak mengesahkan aset yang dihantar.'],
  },
  'asset-partnerships': {
    en: ['Asset Partnerships', 'Projects\' asset needs matched with asset owners, and the Legal and Shariah approval of each partnership.'],
    ms: ['Asset Partnerships', 'Keperluan aset projek dipadankan dengan pemilik aset, dan kelulusan Legal dan Shariah setiap perkongsian.'],
  },
  leasing: {
    en: ['Leasing', 'Direct leases (Ijarah) of assets: lease requests, their Legal and Shariah approval, rent schedules and rent collection cases.'],
    ms: ['Sewaan', 'Sewaan terus (Ijarah) aset: permohonan sewa, kelulusan Legal dan Shariah, jadual sewa dan kes kutipan sewa.'],
  },
  contracts: {
    en: ['Contracts', 'Agreements: drafts, Legal and Shariah review, signing by each side, and the signed copies.'],
    ms: ['Contracts', 'Perjanjian: draf, semakan Legal dan Shariah, tandatangan setiap pihak, dan salinan yang ditandatangani.'],
  },
  wallet: {
    en: ['Wallet', 'Your balance and the money moving in and out of it.'],
    ms: ['Wallet', 'Baki anda dan wang yang masuk dan keluar.'],
  },
  financials: {
    en: ['Financials', 'Statements, zakat, investor payments to confirm (settlement), profit distributions and payouts, as your role allows.'],
    ms: ['Financials', 'Penyata, zakat, bayaran pelabur untuk disahkan (settlement), agihan keuntungan dan bayaran keluar, mengikut peranan anda.'],
  },
  beneficiaries: {
    en: ['Beneficiaries', 'The people who receive your holdings if you pass away, and their shares.'],
    ms: ['Beneficiaries', 'Penerima pegangan anda jika anda meninggal dunia, dan bahagian masing-masing.'],
  },
  documents: {
    en: ['Documents', 'The document vault: project and asset documents, and performance reports waiting for verification.'],
    ms: ['Documents', 'Simpanan dokumen: dokumen projek dan aset, dan laporan prestasi yang menunggu pengesahan.'],
  },
  ledger: {
    en: ['Audit Trail', 'The record of actions on the platform: who did what and when.'],
    ms: ['Audit Trail', 'Rekod tindakan di platform: siapa buat apa dan bila.'],
  },
  profile: {
    en: ['Profile', 'Your details, your KYC and its status, and your settings.'],
    ms: ['Profile', 'Butiran anda, KYC dan statusnya, dan tetapan anda.'],
  },
  membership: {
    en: ['Membership & Pricing', 'Your membership plan, its renewal, and AI credits.'],
    ms: ['Membership & Pricing', 'Pelan keahlian anda, pembaharuannya, dan kredit AI.'],
  },
  'billing-transactions': {
    en: ['Billing & Transactions', 'Your payments to the platform and their receipts.'],
    ms: ['Billing & Transactions', 'Bayaran anda kepada platform dan resitnya.'],
  },
  'estate-cases': {
    en: ['Estate Cases', 'Cases for the holdings of investors who have passed away, through to transfer to their heirs.'],
    ms: ['Estate Cases', 'Kes pegangan pelabur yang telah meninggal dunia, sehingga dipindahkan kepada waris.'],
  },
};

const UNKNOWN_PAGE: Record<FactLanguage, string> = {
  en: 'I cannot see the screen you are on. Ask about something on it, for example "what is waiting for me?" or "how do I approve a lease?", and I will answer from the platform\'s records and guides.',
  ms: 'Saya tidak dapat melihat skrin yang anda buka. Tanya tentang perkara di skrin itu, contohnya "apa yang menunggu saya?" atau "bagaimana meluluskan sewaan?", dan saya akan jawab daripada rekod dan panduan platform.',
};

/**
 * The answer: the page's name and purpose, then the asker's waiting work on it (workQueue, already built from
 * the page's queues), or a line saying nothing on this page waits for them.
 */
export function pageSummaryAnswer(page: WebPage | null, workQueue: FactAnswer | null, language: FactLanguage, asOf = new Date()): FactAnswer {
  if (!page) return { answer: UNKNOWN_PAGE[language], facts: { kind: 'MY_WORK_QUEUE', items: [], asOf: asOf.toISOString() } };
  const [name, purpose] = PAGES[page][language];
  const intro = language === 'ms' ? `Anda di halaman ${name}. ${purpose}` : `You are on ${name}. ${purpose}`;
  const tip = language === 'ms'
    ? 'Saya tidak dapat melihat skrin itu sendiri; tanya tentang rekod tertentu untuk butiran lanjut.'
    : 'I cannot see the screen itself; ask about a particular record for more detail.';
  if (!workQueue) return { answer: [intro, '', tip].join('\n'), facts: { kind: 'MY_WORK_QUEUE', items: [], asOf: asOf.toISOString() } };
  return { answer: [intro, '', workQueue.answer].join('\n'), facts: workQueue.facts };
}
