import { PrismaService } from '../prisma.service';
import { AiProviderResponse } from './ai.types';
import { ReviewLanguage } from './investor-pool-review';

/** AI offer memo draft for a sponsor's project (PDP Professional and Apex): facts from the platform's records only. */
export const OFFER_MEMO_FEATURE = 'offer_memo_draft';
export const OFFER_MEMO_TIERS = ['PRO_PDP', 'ENTERPRISE_PDP'];

export interface MemoSection { heading: string; body: string }

const money = (currency: string, amount: number) => `${currency} ${amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : 'not set');
const SHARIAH_CLEARED = ['APPROVED', 'FUNDING_OPEN', 'POOLING', 'FUNDED', 'EXECUTION', 'PROFIT_DISTRIBUTION', 'COMPLETED'];

export const MEMO_NOTICE = 'This is an AI draft from the platform\'s records. It is not an offer and must be checked by the sponsor, a legal adviser and the Shariah adviser, and approved, before anyone sees it. Investment returns are not guaranteed and capital is at risk.';
export const MEMO_NOTICE_MS = 'Ini draf AI daripada rekod platform. Ia bukan tawaran dan mesti disemak oleh penaja, penasihat undang-undang dan penasihat Syariah, serta diluluskan, sebelum sesiapa melihatnya. Pulangan pelaburan tidak dijamin dan modal berisiko.';
const noticeFor = (lang: ReviewLanguage) => (lang === 'ms' ? MEMO_NOTICE_MS : MEMO_NOTICE);

/** The project's facts and a draft memo built from them alone (used as is when the AI does not answer). */
export async function offerMemoFacts(prisma: PrismaService, projectId: string, lang: ReviewLanguage = 'en') {
  const tx = (en: string, ms: string) => (lang === 'ms' ? ms : en);
  const project = await prisma.project.findUniqueOrThrow({ where: { projectId } });
  const [organisation, milestones, pools, raised] = await Promise.all([
    prisma.organisation.findUnique({ where: { id: project.organisationId }, select: { name: true } }),
    prisma.projectMilestone.findMany({ where: { projectId }, orderBy: [{ targetDate: 'asc' }, { createdAt: 'asc' }], select: { title: true, targetDate: true, disbursementAmount: true, status: true } }),
    prisma.wealthPool.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { poolId: true, poolName: true, status: true, currency: true, indicativeExpectedReturn: true, minimumRaise: true, closesAt: true, akadTerms: { orderBy: { version: 'desc' }, take: 1, select: { akadType: true, investorProfitSharePct: true } } } }),
    prisma.investmentContribution.aggregate({ where: { projectId, status: 'POSTED' }, _sum: { amount: true } }),
  ]);
  const currency = pools[0]?.currency ?? 'MYR';
  const cost = Number(project.totalProjectCost);
  const required = Number(project.fundingRequired);
  const contribution = Number(project.sponsorContribution);
  const facts = {
    projectName: project.projectName, sponsor: organisation?.name ?? null, sector: project.sector, location: project.location, description: project.description, status: project.status,
    currency, totalProjectCost: cost, fundingRequired: required, sponsorContribution: contribution, sponsorContributionPct: cost > 0 ? Math.round((contribution / cost) * 1000) / 10 : null,
    expectedYieldPct: project.expectedYieldPct === null ? null : Number(project.expectedYieldPct), tenureMonths: project.tenureMonths, proposedShariahContract: project.proposedShariahContract,
    shariahCleared: SHARIAH_CLEARED.includes(project.status), raisedSoFar: Number(raised._sum.amount ?? 0),
    milestones: milestones.map((item) => ({ title: item.title, targetDate: date(item.targetDate), tranche: Number(item.disbursementAmount), status: item.status })),
    pools: pools.map((pool) => ({ name: pool.poolName, status: pool.status, akad: pool.akadTerms[0]?.akadType ?? null, investorProfitSharePct: pool.akadTerms[0] ? Number(pool.akadTerms[0].investorProfitSharePct) : null, indicativeReturnPct: Number(pool.indicativeExpectedReturn), minimumRaise: pool.minimumRaise === null ? null : Number(pool.minimumRaise), closesAt: date(pool.closesAt) })),
  };

  const sections: MemoSection[] = [
    { heading: 'The project', body: tx(`${facts.projectName}${facts.sponsor ? `, by ${facts.sponsor}` : ''}. Sector: ${facts.sector}${facts.location ? `; location: ${facts.location}` : ''}. ${facts.description}`, `${facts.projectName}${facts.sponsor ? `, oleh ${facts.sponsor}` : ''}. Sektor: ${facts.sector}${facts.location ? `; lokasi: ${facts.location}` : ''}. ${facts.description}`) },
    { heading: 'The raise', body: [
      tx(`The project costs ${money(currency, cost)} and seeks ${money(currency, required)} from investors.`, `Kos projek ialah ${money(currency, cost)} dan ia memerlukan ${money(currency, required)} daripada pelabur.`),
      tx(`The sponsor puts in ${money(currency, contribution)}${facts.sponsorContributionPct !== null ? ` (${facts.sponsorContributionPct}% of the cost)` : ''}.`, `Penaja menyumbang ${money(currency, contribution)}${facts.sponsorContributionPct !== null ? ` (${facts.sponsorContributionPct}% daripada kos)` : ''}.`),
      facts.tenureMonths ? tx(`Planned tenure: ${facts.tenureMonths} months.`, `Tempoh dirancang: ${facts.tenureMonths} bulan.`) : tx('Tenure: not set yet.', 'Tempoh: belum ditetapkan.'),
      facts.expectedYieldPct !== null ? tx(`The sponsor projects ${facts.expectedYieldPct}% a year. This is a projection, not a promise.`, `Penaja mengunjurkan ${facts.expectedYieldPct}% setahun. Ini unjuran, bukan janji.`) : '',
      facts.raisedSoFar > 0 ? tx(`Raised so far: ${money(currency, facts.raisedSoFar)}.`, `Terkumpul setakat ini: ${money(currency, facts.raisedSoFar)}.`) : '',
    ].filter(Boolean).join(' ') },
    { heading: 'Shariah structure', body: [
      tx(`Proposed contract: ${facts.proposedShariahContract}.`, `Kontrak dicadangkan: ${facts.proposedShariahContract}.`),
      ...facts.pools.filter((pool) => pool.akad).map((pool) => tx(`${pool.name}: ${pool.akad}, investors receive ${pool.investorProfitSharePct}% of the profit.`, `${pool.name}: ${pool.akad}, pelabur menerima ${pool.investorProfitSharePct}% daripada keuntungan.`)),
      facts.shariahCleared ? tx('The project has passed the platform\'s Shariah, compliance and risk review.', 'Projek telah lulus semakan Syariah, pematuhan dan risiko platform.') : tx('The project has not yet passed the platform\'s Shariah, compliance and risk review.', 'Projek belum lulus semakan Syariah, pematuhan dan risiko platform.'),
    ].join(' ') },
    { heading: 'Use of funds and milestones', body: facts.milestones.length
      ? facts.milestones.map((item) => tx(`${item.title}: ${money(currency, item.tranche)}, target ${item.targetDate}.`, `${item.title}: ${money(currency, item.tranche)}, sasaran ${item.targetDate}.`)).join(' ') + tx(' Money is released to the project in tranches as each milestone is verified.', ' Wang dikeluarkan kepada projek secara berperingkat apabila setiap pencapaian disahkan.')
      : tx('No milestones recorded yet. Add milestones and their tranche amounts so investors can see how the money will be used.', 'Belum ada pencapaian direkodkan. Tambah pencapaian dan jumlah tranche supaya pelabur dapat melihat bagaimana wang akan digunakan.') },
    { heading: 'How to invest', body: facts.pools.length
      ? facts.pools.map((pool) => tx(`${pool.name} (${pool.status}): indicative return ${pool.indicativeReturnPct}% a year, not guaranteed${pool.minimumRaise !== null ? `; minimum raise ${money(currency, pool.minimumRaise)}, below which investors are refunded in full` : ''}; closes ${pool.closesAt}.`, `${pool.name} (${pool.status}): pulangan indikatif ${pool.indicativeReturnPct}% setahun, tidak dijamin${pool.minimumRaise !== null ? `; kutipan minimum ${money(currency, pool.minimumRaise)}, di bawahnya pelabur dipulangkan wang sepenuhnya` : ''}; ditutup ${pool.closesAt}.`)).join(' ')
      : tx('No pool has been set up for this project yet.', 'Belum ada pool disediakan untuk projek ini.') },
    { heading: 'Risks', body: tx('Capital is at risk and returns are not guaranteed. Losses are borne according to each pool\'s akad terms. The project may be delayed or cost more than planned, and income may be lower than projected. Investors should read the akad terms and the project\'s documents before investing.', 'Modal berisiko dan pulangan tidak dijamin. Kerugian ditanggung mengikut terma akad setiap pool. Projek mungkin tertangguh atau kosnya melebihi rancangan, dan pendapatan mungkin lebih rendah daripada unjuran. Pelabur patut membaca terma akad dan dokumen projek sebelum melabur.') },
    { heading: 'Important notice', body: noticeFor(lang) },
  ];
  return { facts, sections };
}

export const OFFER_MEMO_SYSTEM_PROMPT = 'You help a project sponsor draft an offer memo for investors in an Islamic investment pool. Use only the facts given and do not invent figures, dates, approvals or names. '
  + 'Write in plain, balanced language. Never promise a return, never say an investment is safe, and never claim Shariah approval the facts do not show. Keep the risks and the notice. '
  + 'Keep these headings, in English and exactly as written, in this order: The project, The raise, Shariah structure, Use of funds and milestones, How to invest, Risks, Important notice. Point out missing facts the sponsor should add. '
  + 'Return JSON only: {"recommendation":{"summary":"one or two sentences on what to complete before sharing","sections":[{"heading":"...","body":"..."}]},'
  + '"reasoningSummary":{"positiveFactors":["..."],"concerns":["facts that are missing or weak"]},"riskFlags":[],"limitations":["..."],'
  + '"confidence":{"level":"LOW|MEDIUM|HIGH","scorePercent":0,"disclaimer":"..."},"dataSources":["Platform records"],"requiresHumanReview":true}';

/** Without the AI: the draft from the records alone. */
export function offerMemoFallback(sections: MemoSection[], lang: ReviewLanguage = 'en'): AiProviderResponse {
  return {
    recommendation: { summary: lang === 'ms' ? 'AI tidak menjawab, jadi draf ini diambil terus daripada rekod platform. Sunting sebelum dikongsi.' : 'The AI did not answer, so this draft comes straight from the platform\'s records. Edit it before sharing.', sections },
    confidence: { level: 'LOW', scorePercent: 0, disclaimer: 'Facts from the platform\'s records only; no AI wording.' },
    reasoningSummary: { positiveFactors: [], concerns: [] },
    riskFlags: [],
    dataSources: ['Platform records'],
    limitations: ['No AI wording: the AI did not answer.'],
    requiresHumanReview: true,
  };
}

/** The memo's sections: the AI's when it gave them in the expected form, otherwise the draft from the records. */
export function memoSections(output: unknown, fallback: MemoSection[], lang: ReviewLanguage = 'en'): MemoSection[] {
  const notice = noticeFor(lang);
  const sections = (output as { recommendation?: { sections?: unknown } } | null)?.recommendation?.sections;
  if (!Array.isArray(sections)) return fallback;
  const valid = sections.filter((item): item is MemoSection => !!item && typeof (item as MemoSection).heading === 'string' && typeof (item as MemoSection).body === 'string' && !!(item as MemoSection).body.trim());
  if (valid.length < 3) return fallback;
  // The notice is always kept, whatever the AI wrote.
  return valid.some((item) => item.heading === 'Important notice') ? valid.map((item) => (item.heading === 'Important notice' ? { ...item, body: notice } : item)) : [...valid, { heading: 'Important notice', body: notice }];
}
