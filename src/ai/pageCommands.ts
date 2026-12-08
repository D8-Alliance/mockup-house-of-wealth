import type { NavTab } from '../types';

/**
 * "Buka page untuk register asset", "open my portfolio": the chat opens a page itself, in the browser, with no
 * model call and no credits. Only messages that start with an open/go-to word count, so "how do I register an
 * asset?" is still a question. Whether the role may open the page is checked by whoever opens it.
 */
export type PageId =
  | 'register-asset' | 'register-project' | 'statements' | 'zakat' | 'kyc' | 'notifications' | 'membership'
  | 'profile' | 'beneficiaries' | 'leasing' | 'assets' | 'portfolio' | 'pools' | 'wallet' | 'financials'
  | 'contracts' | 'projects' | 'dashboard';

// "Tunjukkan aset saya" asks for the list of assets (a fact list); only "tunjukkan page/halaman aset" opens the page.
const OPEN_WORDS = /^\s*(tolong\s+|please\s+|boleh\s+)?(buka(kan)?|pergi(\s+ke)?|bawa\s+(saya\s+)?ke|(tunjuk(kan)?|papar(kan)?)\s+(page|halaman|skrin|laman)|open|go\s+to|take\s+me\s+to|navigate\s+to|show\s+me\s+the\s+(page|screen))\b/i;

// Most specific first: "register asset" before "asset", "penyata" before "financials".
const PAGES: Array<[PageId, RegExp]> = [
  ['register-asset', /\b(register|daftar)\w*\s+(an?\s+|new\s+)?(asset|aset)\b|\b(asset|aset)\s+(baru|baharu|new)\b|\bnew\s+asset\b/i],
  ['register-project', /\b(register|daftar|submit|hantar)\w*\s+(a\s+|new\s+)?(projek|project)\b|\b(projek|project)\s+(baru|baharu|new)\b/i],
  ['statements', /\b(penyata|statements?)\b/i],
  ['zakat', /\b(zakat|zakah)\b/i],
  ['kyc', /\b(kyc|ekyc|pengesahan\s+identiti|verify\s+(my\s+)?identity)\b/i],
  ['notifications', /\b(notifi\w*|pemberitahuan|makluman)\b/i],
  ['membership', /\b(membership|keahlian|langganan|pricing|kredit|credits?)\b/i],
  ['profile', /\b(profil|profile|akaun\s+saya|my\s+account|tetapan|settings)\b/i],
  ['beneficiaries', /\b(benefisiari|beneficiar\w*|waris|wasiat|hibah)\b/i],
  ['leasing', /\b(sewa\w*|leas\w*|penyewa|tenant)\b/i],
  ['assets', /\b(aset|asset|assets|harta)\b/i],
  ['portfolio', /\b(portfolio|portofolio|pelaburan\s+saya|my\s+investments?|investments?)\b/i],
  ['pools', /\b(pools?|pooling)\b/i],
  ['wallet', /\b(wallet|dompet)\b/i],
  ['financials', /\b(financials?|kewangan)\b/i],
  ['contracts', /\b(kontrak|contracts?|perjanjian|agreements?)\b/i],
  ['projects', /\b(projek|projects?|sponsor\s+portal)\b/i],
  ['dashboard', /\b(dashboard|papan\s+pemuka|utama|home)\b/i],
];

export function detectPageCommand(message: string): PageId | null {
  const text = message.trim();
  if (!text || text.length > 120 || !OPEN_WORDS.test(text)) return null;
  return PAGES.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

export const PAGE_LABELS: Record<PageId, { en: string; ms: string }> = {
  'register-asset': { en: 'Register Asset', ms: 'Daftar Aset' },
  'register-project': { en: 'Register Project', ms: 'Daftar Projek' },
  statements: { en: 'Statements', ms: 'Penyata' },
  zakat: { en: 'Zakat', ms: 'Zakat' },
  kyc: { en: 'Identity verification (KYC)', ms: 'Pengesahan identiti (KYC)' },
  notifications: { en: 'Notifications', ms: 'Notifikasi' },
  membership: { en: 'Membership & AI credits', ms: 'Keahlian & kredit AI' },
  profile: { en: 'Profile', ms: 'Profil' },
  beneficiaries: { en: 'Beneficiaries', ms: 'Benefisiari' },
  leasing: { en: 'Leasing', ms: 'Sewaan' },
  assets: { en: 'Assets', ms: 'Aset' },
  portfolio: { en: 'Portfolio', ms: 'Portfolio' },
  pools: { en: 'Pools', ms: 'Pool' },
  wallet: { en: 'Wallet', ms: 'Dompet' },
  financials: { en: 'Financials', ms: 'Kewangan' },
  contracts: { en: 'Contracts', ms: 'Kontrak' },
  projects: { en: 'Projects', ms: 'Projek' },
  dashboard: { en: 'Dashboard', ms: 'Dashboard' },
};

const MALAY = /\b(buka(kan)?|pergi|bawa|tunjuk(kan)?|papar(kan)?|tolong|boleh|saya|halaman|aset|projek|penyata|sewa\w*|daftar|kewangan|kontrak|perjanjian)\b/i;
export const commandLanguage = (message: string): 'ms' | 'en' => (MALAY.test(message) ? 'ms' : 'en');

/** The chat's reply: what it opened, or why it could not. */
export function pageReply(page: PageId, opened: boolean, language: 'ms' | 'en', where: 'web' | 'app'): string {
  const label = PAGE_LABELS[page][language];
  if (opened) return language === 'ms' ? `Membuka ${label}…` : `Opening ${label}…`;
  if (where === 'app') return language === 'ms' ? `${label} tiada dalam aplikasi ini untuk peranan anda. Jika peranan anda boleh membukanya, cuba di laman web.` : `${label} is not in this app for your role. If your role can open it, try the website.`;
  return language === 'ms' ? `${label} tiada untuk peranan anda.` : `${label} is not available for your role.`;
}

/** The website tab for a page; null when the website has no such page. */
export const WEB_PAGE_TAB: Record<PageId, NavTab | null> = {
  'register-asset': 'assets',
  'register-project': 'sponsor-portal',
  statements: 'financials',
  zakat: 'financials',
  kyc: 'profile',
  notifications: null,
  membership: 'membership',
  profile: 'profile',
  beneficiaries: 'beneficiaries',
  leasing: 'leasing',
  assets: 'assets',
  portfolio: 'investments',
  pools: 'pooling',
  wallet: 'wallet',
  financials: 'financials',
  contracts: 'contracts',
  projects: 'sponsor-portal',
  dashboard: 'dashboard',
};

/** Fired by the website chat; App opens the page (and the asset or project form). */
export const OPEN_PAGE_EVENT = 'how:open-page';
export function requestOpenPage(page: PageId): void {
  window.dispatchEvent(new CustomEvent<{ page: PageId }>(OPEN_PAGE_EVENT, { detail: { page } }));
}
