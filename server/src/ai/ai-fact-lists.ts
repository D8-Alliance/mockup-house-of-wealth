import { INVESTOR_ROLES } from '../pools/pool-access';

/**
 * Fact lists: questions such as "list the open pools" or "senaraikan projek saya" are answered from the
 * database, not by the model, so every name, figure and date is exact. No model call, no credits. The answer
 * states facts only: it never ranks pools as "profitable" or recommends one, and says an indicative return
 * is not guaranteed.
 */
export type FactListKind = 'OPEN_POOLS' | 'MY_PROJECTS' | 'MY_ASSETS' | 'MY_EARNINGS';
export type FactLanguage = 'ms' | 'en';

export interface FactField { label: string; value: string }
export interface FactItem { id: string; kind: 'POOL' | 'PROJECT' | 'ASSET' | 'SUMMARY'; title: string; subtitle?: string; status: string; fields: FactField[] }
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

// Asks what something means or how it works: left to the knowledge base unless it also asks for a list.
const CONCEPT_WORDS = /\b(apa|apakah|bagaimana|macam\s+mana|kenapa|mengapa|terangkan|jelaskan|maksud|definisi|beza|perbezaan|what|how|why|explain|meaning|define|difference)\b/i;
// A short phrase that names the records ("asset yang ada profit", "projek yang untung") is a request for them.
const SHORT_PHRASE_WORDS = 8;

/** Which fact list, if any, this question asks for, given the asker's role. Null leaves it to the knowledge base. */
export function detectFactListIntent(message: string, role: string): FactListKind | null {
  const text = message.trim();
  if (!text || text.length > 300) return null;
  const investor = INVESTOR_ROLES.has(role);
  const [kind, records]: [FactListKind, RegExp] | [null, null] = investor ? ['OPEN_POOLS', POOL_WORDS]
    : SPONSOR_ROLES.has(role) ? ['MY_PROJECTS', PROJECT_WORDS]
    : ASSET_OWNER_ROLES.has(role) ? ['MY_ASSETS', ASSET_WORDS]
    : [null, null];
  if (!kind) return null;
  if (EARNING_WORDS.test(text) && (AMOUNT_WORDS.test(text) || /\b(my|saya|aku|kami|i)\b/i.test(text))) return 'MY_EARNINGS';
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
    assetsTitle: (n: number) => `Aset anda (${n}), yang menerima sewa didahulukan:`,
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
    assetsTitle: (n: number) => `Your assets (${n}), those earning rent first:`,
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

export function assetsAnswer(assets: AssetFact[], language: FactLanguage, asOf = new Date()): FactAnswer {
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
  const answer = items.length ? render(t.assetsTitle(items.length), items, t.assetsNote) : t.noAssets;
  return { answer, facts: { kind: 'MY_ASSETS', items, asOf: asOf.toISOString() } };
}
