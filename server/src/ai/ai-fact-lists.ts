import { INVESTOR_ROLES } from '../pools/pool-access';
import { typesMatch } from '../asset-partnerships/asset-partnership-rules';
import { isMembershipQuestion } from './ai-membership';
import { isWorkQueueQuestion } from './ai-work-queue';

/**
 * Fact lists: questions such as "list the open pools" or "senaraikan projek saya" are answered from the
 * database, not by the model, so every name, figure and date is exact. No model call, no credits. The answer
 * states facts only: it never ranks pools as "profitable" or recommends one, and says an indicative return
 * is not guaranteed.
 */
export type FactListKind = 'OPEN_POOLS' | 'MY_PROJECTS' | 'MY_ASSETS' | 'MY_EARNINGS' | 'ASSET_MATCHES' | 'MY_MEMBERSHIP' | 'MY_WORK_QUEUE';
export type FactLanguage = 'ms' | 'en';

export interface FactField { label: string; value: string }
/** The website screen a card opens: a page id of src/ai/pageCommands.ts, with the button's label. */
export interface FactOpen { page: string; label: string }
export interface FactItem { id: string; kind: 'POOL' | 'PROJECT' | 'ASSET' | 'SUMMARY' | 'NEED' | 'TASK'; title: string; subtitle?: string; status: string; fields: FactField[]; open?: FactOpen }
export interface FactList { kind: FactListKind; items: FactItem[]; asOf: string }

export const SPONSOR_ROLES: ReadonlySet<string> = new Set(['Project Sponsor', 'Project Manager']);
export const ASSET_OWNER_ROLES: ReadonlySet<string> = new Set(['Asset Owner', 'Asset Manager']);

// A list request: a verb or question word that asks for several records, not an explanation of a concept.
const LIST_WORDS = /\b(senarai\w*|list|show|tunjuk\w*|papar\w*|which|mana|apa\s+(sahaja|saja)|available|tersedia|terbuka|dibuka|open)\b/i;
// Possession or status: enough for an owner's own records ("status projek saya"), not for the investor list.
const OWN_WORDS = /\b(status|my|saya|aku|kami)\b/i;
const POOL_WORDS = /\b(pool|pools|projek|project|projects|pelaburan|invest\w*|peluang)\b/i;
const PROJECT_WORDS = /\b(projek|project|projects|pool|pools|pembiayaan|funding)\b/i;
const ASSET_WORDS = /\b(aset|asset|assets|harta)\b/i;
const MALAY_WORDS = /\b(senarai\w*|projek|aset|saya|yang|apa|mana|tunjuk\w*|dibuka|terbuka|tersedia|pelaburan|untung|menguntungkan|boleh|ada)\b/i;

// "Berapa jumlah profit saya?", "how much have I earned": the asker's own income, not a list of records.
const EARNING_WORDS = /\b(profit|profits|untung|keuntungan|pendapatan|income|earn\w*|dividen|agihan|sewa|rent)\b/i;
const AMOUNT_WORDS = /\b(berapa|jumlah|total|how\s+much|amount)\b/i;

// "Padankan aset saya dengan projek", "which projects need my assets?": an owner asking for projects' asset needs.
const MATCH_WORDS = /\b(padan\w*|match\w*|sesuai|suitable|fit|cocok|perlu\w*|memerlukan|keperluan|need\w*|cari|mencari|looking|tawar\w*|offer\w*)\b/i;
// The project side must be named: "if I need to update an asset record" is not about projects' needs.
const NEED_PROJECT_WORDS = /\b(projek|project|projects|keperluan|pdp)\b/i;
// Asks what to do or what is required ("what information should I provide", "apakah maklumat yang perlu saya semak"):
// guidance, not a list of the asker's records, even when it names projects or assets or says "available".
const ADVICE_WORDS = /\b(should|must|ought|patut\w*|harus|perlu\s+(saya|kami|dibuat|dilakukan|disemak)|what\s+information|apakah\s+maklumat|maklumat\s+apa|what\s+do\s+i\s+need|how\s+(do|can|should)\s+(i|we)|bagaimana(kah)?\s+(saya|kami)|macam\s+mana\s+(saya|nak))\b/i;

// Asks what something means or how it works: left to the knowledge base unless it also asks for a list.
const CONCEPT_WORDS = /\b(apa|apakah|bagaimana|macam\s+mana|kenapa|mengapa|terangkan|jelaskan|maksud|definisi|beza|perbezaan|what|how|why|explain|meaning|define|difference)\b/i;
// A short phrase that names the records ("asset yang ada profit", "projek yang untung") is a request for them.
const SHORT_PHRASE_WORDS = 8;

/** Which fact list, if any, this question asks for, given the asker's role. Null leaves it to the knowledge base. */
export function detectFactListIntent(message: string, role: string): FactListKind | null {
  const text = message.trim();
  if (!text || text.length > 300) return null;
  // Membership and AI credits: every signed-in role has them.
  if (isMembershipQuestion(text)) return 'MY_MEMBERSHIP';
  // A reviewer asking what waits for them: their work queues.
  if (isWorkQueueQuestion(text, role)) return 'MY_WORK_QUEUE';
  const investor = INVESTOR_ROLES.has(role);
  const [kind, records]: [FactListKind, RegExp] | [null, null] = investor ? ['OPEN_POOLS', POOL_WORDS]
    : SPONSOR_ROLES.has(role) ? ['MY_PROJECTS', PROJECT_WORDS]
    : ASSET_OWNER_ROLES.has(role) ? ['MY_ASSETS', ASSET_WORDS]
    : [null, null];
  if (!kind) return null;
  if (EARNING_WORDS.test(text) && (AMOUNT_WORDS.test(text) || /\b(my|saya|aku|kami|i)\b/i.test(text))) return 'MY_EARNINGS';
  if (ADVICE_WORDS.test(text)) return null;
  // An owner asking which projects need assets (or theirs): the open project needs, matched to their assets.
  if (kind === 'MY_ASSETS' && NEED_PROJECT_WORDS.test(text) && (MATCH_WORDS.test(text) || LIST_WORDS.test(text))) return 'ASSET_MATCHES';
  if (!records.test(text)) return null;
  if (LIST_WORDS.test(text)) return kind;
  if (CONCEPT_WORDS.test(text)) return null;
  if (!investor && OWN_WORDS.test(text)) return kind;
  return text.split(/\s+/).length <= SHORT_PHRASE_WORDS ? kind : null;
}

export function detectLanguage(message: string): FactLanguage {
  return MALAY_WORDS.test(message) ? 'ms' : 'en';
}

export const money = (currency: string, amount: number) => `${currency} ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);
const percent = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

export interface OpenPoolFact { poolId: string; poolName: string; projectName: string; investmentStructure: string; currency: string; indicativeExpectedReturn: number; targetAmount: number; raisedAmount: number; closesAt: Date | null }
export interface ProjectFact { projectId: string; projectCode: string; projectName: string; status: string; fundingRequired: number; currency: string; suspended: boolean; pools: { poolId: string; poolName: string; status: string; raisedAmount: number }[] }
export interface AssetFact { id: string; name: string; assetType: string; status: string; estimatedValue: number; currency: string; intendedUse: string; offeredToPdp: boolean; activeLeases: number; monthlyRent: number; rentReceived: number }

const TEXT = {
  ms: {
    poolsTitle: (n: number) => `Pool yang dibuka untuk pelaburan di negara anda (${n}), disusun ikut pulangan indikatif:`,
    noPools: 'Tiada pool yang dibuka untuk pelaburan di negara anda sekarang.',
    poolsNote: 'Pulangan indikatif ialah unjuran, bukan janji: ia tidak dijamin, dan modal boleh berkurang mengikut akad. Baca terma akad dan risiko setiap pool sebelum melabur. Senarai ini fakta daripada sistem, bukan nasihat pelaburan.',
    projectsTitle: (n: number) => `Projek anda (${n}):`,
    noProjects: 'Anda belum ada projek dalam sistem.',
    projectsNote: 'Angka ini daripada sistem pada masa jawapan dibuat.',
    noAssets: 'Anda belum mendaftar aset dalam sistem.',
    assetsTitle: (n: number, scope?: string | null) => scope ? `Aset anda yang ${scope} (${n}):` : `Aset anda (${n}), yang menerima sewa didahulukan:`,
    noAssetsInScope: (scope: string) => `Tiada aset anda yang ${scope}.`,
    assetsNote: 'Sewa diterima ialah sewa yang sudah dibayar dan disahkan, sebelum kos; ia bukan untung bersih. Nilai anggaran ialah nilai yang didaftarkan, bukan penilaian semasa.',
    leases: 'Sewaan aktif', monthly: 'sewa bulanan', received: 'Sewa diterima',
    akad: 'Akad', ret: 'Pulangan indikatif', raised: 'Terkumpul', of: 'daripada', closes: 'Tutup', status: 'Status', funding: 'Pembiayaan diperlukan', pools: 'Pool', type: 'Jenis', value: 'Nilai anggaran', use: 'Kegunaan', offered: 'Ditawarkan kepada PDP', yes: 'Ya', no: 'Tidak', suspended: 'DIGANTUNG', none: 'tiada',
  },
  en: {
    poolsTitle: (n: number) => `Pools open for investment in your country (${n}), ordered by indicative return:`,
    noPools: 'No pools are open for investment in your country right now.',
    poolsNote: 'An indicative return is a projection, not a promise: it is not guaranteed, and capital can fall under the contract. Read each pool\'s contract terms and risks before investing. This list is facts from the system, not investment advice.',
    projectsTitle: (n: number) => `Your projects (${n}):`,
    noProjects: 'You have no projects in the system yet.',
    projectsNote: 'Figures are from the system at the time of this answer.',
    noAssets: 'You have not registered any assets yet.',
    assetsTitle: (n: number, scope?: string | null) => scope ? `Your assets that are ${scope} (${n}):` : `Your assets (${n}), those earning rent first:`,
    noAssetsInScope: (scope: string) => `None of your assets is ${scope}.`,
    assetsNote: 'Rent received is rent paid and confirmed, before costs; it is not net profit. Estimated value is the value registered, not a current valuation.',
    leases: 'Active leases', monthly: 'monthly rent', received: 'Rent received',
    akad: 'Contract', ret: 'Indicative return', raised: 'Raised', of: 'of', closes: 'Closes', status: 'Status', funding: 'Funding required', pools: 'Pools', type: 'Type', value: 'Estimated value', use: 'Intended use', offered: 'Offered to PDPs', yes: 'Yes', no: 'No', suspended: 'SUSPENDED', none: 'none',
  },
};

export interface FactAnswer { answer: string; facts: FactList }

export function render(title: string, items: FactItem[], note: string): string {
  const lines = [title, ''];
  items.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.title}${item.subtitle ? ` — ${item.subtitle}` : ''}`);
    for (const field of item.fields) lines.push(`   ${field.label}: ${field.value}`);
  });
  lines.push('', note);
  return lines.join('\n');
}

export function openPoolsAnswer(pools: OpenPoolFact[], language: FactLanguage, asOf = new Date()): FactAnswer {
  const t = TEXT[language];
  const sorted = [...pools].sort((a, b) => b.indicativeExpectedReturn - a.indicativeExpectedReturn || a.poolName.localeCompare(b.poolName));
  const items: FactItem[] = sorted.map((pool) => ({
    id: pool.poolId,
    kind: 'POOL',
    title: pool.poolName,
    subtitle: pool.projectName,
    status: 'OPEN',
    fields: [
      { label: t.akad, value: pool.investmentStructure },
      { label: t.ret, value: `${pool.indicativeExpectedReturn.toFixed(2)}%` },
      { label: t.raised, value: `${money(pool.currency, pool.raisedAmount)} ${t.of} ${money(pool.currency, pool.targetAmount)} (${percent(pool.raisedAmount, pool.targetAmount)}%)` },
      ...(pool.closesAt ? [{ label: t.closes, value: day(pool.closesAt)! }] : []),
    ],
  }));
  const answer = items.length ? render(t.poolsTitle(items.length), items, t.poolsNote) : `${t.noPools}\n\n${t.poolsNote}`;
  return { answer, facts: { kind: 'OPEN_POOLS', items, asOf: asOf.toISOString() } };
}

export function projectsAnswer(projects: ProjectFact[], language: FactLanguage, asOf = new Date()): FactAnswer {
  const t = TEXT[language];
  const items: FactItem[] = projects.map((project) => ({
    id: project.projectId,
    kind: 'PROJECT',
    title: project.projectName,
    subtitle: project.projectCode,
    status: project.suspended ? 'SUSPENDED' : project.status,
    fields: [
      { label: t.status, value: project.suspended ? `${project.status} (${t.suspended})` : project.status },
      { label: t.funding, value: money(project.currency, project.fundingRequired) },
      { label: t.pools, value: project.pools.length ? project.pools.map((pool) => `${pool.poolName} [${pool.status}] ${t.raised.toLowerCase()} ${money(project.currency, pool.raisedAmount)}`).join('; ') : t.none },
    ],
  }));
  const answer = items.length ? render(t.projectsTitle(items.length), items, t.projectsNote) : t.noProjects;
  return { answer, facts: { kind: 'MY_PROJECTS', items, asOf: asOf.toISOString() } };
}

export function assetsAnswer(assets: AssetFact[], language: FactLanguage, asOf = new Date(), scope: string | null = null): FactAnswer {
  const t = TEXT[language];
  // Assets that earn rent first, then the rest by name.
  const sorted = [...assets].sort((a, b) => b.rentReceived - a.rentReceived || b.monthlyRent - a.monthlyRent || a.name.localeCompare(b.name));
  const items: FactItem[] = sorted.map((asset) => ({
    id: asset.id,
    kind: 'ASSET',
    title: asset.name,
    subtitle: asset.assetType,
    status: asset.status,
    fields: [
      { label: t.status, value: asset.status },
      { label: t.value, value: money(asset.currency, asset.estimatedValue) },
      { label: t.use, value: asset.intendedUse },
      { label: t.leases, value: asset.activeLeases ? `${asset.activeLeases} (${t.monthly} ${money(asset.currency, asset.monthlyRent)})` : t.none },
      { label: t.received, value: money(asset.currency, asset.rentReceived) },
      { label: t.offered, value: asset.offeredToPdp ? t.yes : t.no },
    ],
  }));
  const answer = items.length ? render(t.assetsTitle(items.length, scope), items, t.assetsNote) : scope ? t.noAssetsInScope(scope) : t.noAssets;
  return { answer, facts: { kind: 'MY_ASSETS', items, asOf: asOf.toISOString() } };
}

export interface NeedFact { id: string; title: string; projectName: string; pdpName: string; assetType: string; quantity: number; startDate: Date | null; endDate: Date | null; location: string; preferredAkad: string; myOfferStatus: string | null }
export interface OwnerAssetFact { id: string; name: string; assetType: string; status: string; intendedUse: string }

const TYPE_NAMES: Record<FactLanguage, Record<string, string>> = {
  ms: { LAND: 'Tanah', BUILDING: 'Bangunan', MACHINERY: 'Jentera', VEHICLE: 'Kenderaan berat', EQUIPMENT: 'Peralatan', OTHER: 'Aset lain' },
  en: { LAND: 'Land', BUILDING: 'Building', MACHINERY: 'Machinery', VEHICLE: 'Heavy vehicle', EQUIPMENT: 'Equipment', OTHER: 'Other asset' },
};
const ASSET_STATUS_NAMES: Record<FactLanguage, Record<string, string>> = {
  ms: { DRAFT: 'draf', SUBMITTED: 'menunggu pengesahan', CHANGES_REQUESTED: 'perlu dibetulkan', VERIFIED: 'disahkan' },
  en: { DRAFT: 'draft', SUBMITTED: 'awaiting verification', CHANGES_REQUESTED: 'changes requested', VERIFIED: 'verified' },
};
const MATCH_TEXT = {
  ms: {
    title: (needs: number, ready: number) => `Projek yang sedang mencari aset di negara anda (${needs}); ${ready} sepadan dengan aset anda yang sudah disahkan:`,
    noNeeds: 'Tiada projek yang sedang mencari aset di negara anda sekarang. Anda akan menerima notifikasi apabila PDP menyenaraikan keperluan baharu bagi jenis aset anda.',
    noAssets: 'Anda belum mendaftar aset. Daftar dan sahkan aset dahulu untuk menawarkannya kepada projek ini.',
    note: 'Padanan ikut jenis aset sahaja (jentera dan peralatan dikira sepadan); semak lokasi, tempoh dan akad sebelum menawarkan. Hanya aset yang sudah disahkan boleh ditawarkan, di laman web: Asset Partnerships › Offer an asset. Senarai ini fakta daripada sistem, bukan nasihat.',
    needed: 'Diperlukan', period: 'Tempoh', location: 'Lokasi', akad: 'Akad pilihan', yours: 'Aset anda yang sepadan', offer: 'Tawaran anda', akadNote: 'Nota akad',
    either: 'Ijarah atau Musharakah', none: 'tiada', open: 'terbuka', akadDiffers: (asset: string, use: string) => `${asset} ditanda untuk ${use}`,
    status: { MATCH: 'Sepadan', VERIFY_FIRST: 'Sahkan aset dahulu', OFFERED: 'Sudah ditawarkan', NO_MATCH: 'Tiada aset sepadan' },
  },
  en: {
    title: (needs: number, ready: number) => `Projects looking for assets in your country (${needs}); ${ready} match your verified assets:`,
    noNeeds: 'No project is looking for assets in your country right now. You will be notified when a delivery partner lists a new need for your type of asset.',
    noAssets: 'You have not registered any assets. Register and verify an asset first to offer it to these projects.',
    note: 'Matched by asset type only (machinery and equipment count as matching); check location, period and contract before offering. Only verified assets can be offered, on the website: Asset Partnerships › Offer an asset. This list is facts from the system, not advice.',
    needed: 'Needed', period: 'Period', location: 'Location', akad: 'Preferred contract', yours: 'Your matching assets', offer: 'Your offer', akadNote: 'Contract note',
    either: 'Ijarah or Musharakah', none: 'none', open: 'open', akadDiffers: (asset: string, use: string) => `${asset} is marked for ${use}`,
    status: { MATCH: 'Match', VERIFY_FIRST: 'Verify your asset first', OFFERED: 'Already offered', NO_MATCH: 'No matching asset' },
  },
};
const MATCH_ORDER = { MATCH: 0, VERIFY_FIRST: 1, OFFERED: 2, NO_MATCH: 3 } as const;
const UNUSABLE_ASSET_STATUSES = new Set(['REJECTED', 'WITHDRAWN']);

/**
 * Open project asset needs in the owner's country, each with the owner's assets of a matching type: verified ones
 * can be offered, others must be verified first. Needs the owner has already offered on say so. Facts only.
 */
export function assetMatchesAnswer(needs: NeedFact[], assets: OwnerAssetFact[], language: FactLanguage, asOf = new Date()): FactAnswer {
  const t = MATCH_TEXT[language];
  const typeName = (type: string) => TYPE_NAMES[language][type] ?? type;
  const usable = assets.filter((asset) => !UNUSABLE_ASSET_STATUSES.has(asset.status));
  const rows = needs.map((need) => {
    const matching = usable.filter((asset) => typesMatch(need.assetType, asset.assetType));
    const verified = matching.filter((asset) => asset.status === 'VERIFIED');
    const state: keyof typeof MATCH_ORDER = need.myOfferStatus ? 'OFFERED' : verified.length ? 'MATCH' : matching.length ? 'VERIFY_FIRST' : 'NO_MATCH';
    // A verified asset marked for a different contract than the project prefers.
    const akadClash = need.preferredAkad === 'EITHER' ? [] : verified.filter((asset) => ['IJARAH', 'MUSHARAKAH', 'MURABAHAH'].includes(asset.intendedUse) && asset.intendedUse !== need.preferredAkad);
    const fields: FactField[] = [
      { label: t.needed, value: `${need.quantity} × ${typeName(need.assetType)}` },
      { label: t.period, value: need.startDate || need.endDate ? `${day(need.startDate) ?? '…'} – ${day(need.endDate) ?? '…'}` : t.open },
      ...(need.location ? [{ label: t.location, value: need.location }] : []),
      { label: t.akad, value: need.preferredAkad === 'EITHER' ? t.either : need.preferredAkad },
      { label: t.yours, value: matching.length ? matching.map((asset) => (asset.status === 'VERIFIED' ? asset.name : `${asset.name} (${ASSET_STATUS_NAMES[language][asset.status] ?? asset.status})`)).join(', ') : t.none },
      ...(akadClash.length ? [{ label: t.akadNote, value: akadClash.map((asset) => t.akadDiffers(asset.name, asset.intendedUse)).join('; ') }] : []),
      ...(need.myOfferStatus ? [{ label: t.offer, value: need.myOfferStatus }] : []),
    ];
    return { state, item: { id: need.id, kind: 'NEED' as const, title: need.title, subtitle: `${need.projectName} · ${need.pdpName}`, status: t.status[state], fields } };
  }).sort((a, b) => MATCH_ORDER[a.state] - MATCH_ORDER[b.state]);
  const items = rows.map((row) => row.item);
  const ready = rows.filter((row) => row.state === 'MATCH').length;
  const answer = !items.length ? t.noNeeds : `${render(t.title(items.length, ready), items, t.note)}${usable.length ? '' : `\n\n${t.noAssets}`}`;
  return { answer, facts: { kind: 'ASSET_MATCHES', items, asOf: asOf.toISOString() } };
}
