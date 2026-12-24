/**
 * The investor's own check of a pool before investing: Plus gets a risk check, Professional a due diligence report.
 * The figures come from the database (what the platform already checked and approved), so they are right even when the
 * AI does not answer; the AI only comments on them. Only what an investor may know is included: no documents, no
 * other investors, no internal review comments.
 */
import { PrismaService } from '../prisma.service';
import { safeguardFacts } from '../capital-takaful/safeguard-facts';
import { COVER_MET } from '../capital-takaful/safeguard-rules';
import { hasCurrentFinalApproval } from '../projects/project-lock';
import type { AiProviderResponse } from './ai.types';

export type PoolReviewKind = 'RISK_CHECK' | 'DUE_DILIGENCE';
export const POOL_REVIEW_FEATURE: Record<PoolReviewKind, string> = { RISK_CHECK: 'investor_pool_risk', DUE_DILIGENCE: 'investor_pool_due_diligence' };

export type CheckStatus = 'OK' | 'WATCH' | 'CONCERN';
export interface PoolCheck { title: string; status: CheckStatus; detail: string }

type Json = Record<string, unknown>;
const num = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));
const money = (currency: string, amount: number) => `${currency} ${amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (value: number) => `${Math.round(value * 10) / 10}%`;

export type ReviewLanguage = 'en' | 'ms';

export async function poolReviewFacts(prisma: PrismaService, poolId: string, kind: PoolReviewKind, lang: ReviewLanguage = 'en') {
  const tx = (en: string, ms: string) => (lang === 'ms' ? ms : en);
  const pool = await prisma.wealthPool.findUniqueOrThrow({
    where: { poolId },
    include: { project: { select: { projectId: true, projectName: true, sector: true, status: true, description: true, proposedShariahContract: true, organisationId: true, countryNodeId: true, suspendedAt: true, totalProjectCost: true, fundingRequired: true, organisation: { select: { name: true } } } } },
  });
  const project = pool.project;
  const [raised, related, investors, terms, safeguards, approved, revision] = await Promise.all([
    prisma.investmentContribution.aggregate({ _sum: { amount: true }, where: { poolId, status: 'POSTED' } }),
    prisma.investmentOrder.aggregate({ _sum: { amount: true }, where: { poolId, status: 'SETTLED', relatedParty: true } }),
    prisma.investmentOrder.groupBy({ by: ['investorUserId'], where: { poolId, status: 'SETTLED' } }),
    prisma.poolAkadTerms.findFirst({ where: { poolId }, orderBy: { version: 'desc' }, select: { akadType: true, investorProfitSharePct: true, version: true } }),
    safeguardFacts(prisma, project.projectId),
    hasCurrentFinalApproval(prisma, project),
    prisma.projectFeasibilityRevision.findFirst({ where: { projectId: project.projectId }, orderBy: { revisionNumber: 'desc' }, include: { aiRun: { select: { output: true } } } }),
  ]);
  const currency = safeguards?.currency ?? 'MYR';
  const target = Number(project.fundingRequired);
  const raisedAmount = Number(raised._sum.amount ?? 0);
  const relatedAmount = Number(related._sum.amount ?? 0);
  const output = (revision?.aiRun?.output ?? {}) as Json;
  const recommendation = (output.recommendation ?? {}) as Json;
  const financial = (recommendation.financialAnalysis ?? output.financialAnalysis ?? {}) as Json;
  const riskAnalysis = (recommendation.riskAnalysis ?? output.riskAnalysis ?? {}) as Json;
  const riskAssessment = (riskAnalysis.projectRiskAssessment ?? {}) as { overallLevel?: string; risks?: Array<{ category?: string; level?: string; reason?: string }> };
  const feasibility = (output.projectFeasibility ?? recommendation.projectFeasibility ?? {}) as { available?: boolean; score?: number | null };
  const evidence = (output.evidenceIntelligence ?? recommendation.evidenceIntelligence ?? {}) as { scorePercent?: number; coverage?: Array<{ key: string; label?: string; status: string }> };
  const shariah = (output.shariahAssessment ?? recommendation.shariahAssessment ?? {}) as { structure?: string; checks?: Array<{ label: string; status: string }> };

  const checks: PoolCheck[] = [];
  checks.push(approved
    ? { title: 'Investment Committee approval', status: 'OK', detail: tx('The current feasibility analysis of the project was approved by the Investment Committee.', 'Analisis kebolehlaksanaan semasa projek telah diluluskan oleh Jawatankuasa Pelaburan.') }
    : { title: 'Investment Committee approval', status: 'CONCERN', detail: tx('The current feasibility analysis has no Investment Committee approval.', 'Analisis kebolehlaksanaan semasa belum diluluskan oleh Jawatankuasa Pelaburan.') });
  if (project.suspendedAt) checks.push({ title: 'Project suspended', status: 'CONCERN', detail: tx('The project is suspended: funding and payouts are paused.', 'Projek digantung: pembiayaan dan bayaran dihentikan sementara.') });
  if (safeguards) {
    const { capital } = safeguards;
    checks.push(capital.pledged >= capital.required
      ? { title: "Sponsor's own capital", status: 'OK', detail: tx(`The sponsor pledged ${money(currency, capital.pledged)} of their own money (at least ${capital.pct}% of the project cost is required); ${money(currency, capital.evidenced)} of it is proven to Finance.`, `Penaja berjanji menyumbang ${money(currency, capital.pledged)} wang sendiri (sekurang-kurangnya ${capital.pct}% daripada kos projek diwajibkan); ${money(currency, capital.evidenced)} daripadanya telah dibuktikan kepada Kewangan.`) }
      : { title: "Sponsor's own capital", status: 'CONCERN', detail: tx(`The sponsor pledged ${money(currency, capital.pledged)}, less than the ${capital.pct}% required (${money(currency, capital.required)}).`, `Penaja berjanji menyumbang ${money(currency, capital.pledged)}, kurang daripada ${capital.pct}% yang diwajibkan (${money(currency, capital.required)}).`) });
    const uncovered = safeguards.cover.filter((item) => !COVER_MET.includes(item.state));
    checks.push(!safeguards.cover.length
      ? { title: 'Takaful cover', status: 'OK', detail: tx('No takaful cover is required for this project.', 'Projek ini tidak memerlukan perlindungan takaful.') }
      : uncovered.length
        ? { title: 'Takaful cover', status: 'WATCH', detail: tx(`${uncovered.length} of ${safeguards.cover.length} required cover(s) not in force yet: ${uncovered.map((item) => item.coverType).join(', ')}.`, `${uncovered.length} daripada ${safeguards.cover.length} perlindungan yang diwajibkan belum berkuat kuasa: ${uncovered.map((item) => item.coverType).join(', ')}.`) }
        : { title: 'Takaful cover', status: 'OK', detail: tx(`All ${safeguards.cover.length} required cover(s) are in force.`, `Kesemua ${safeguards.cover.length} perlindungan yang diwajibkan telah berkuat kuasa.`) });
  }
  const level = riskAssessment.overallLevel;
  if (level) checks.push({ title: 'Project risk level', status: level === 'LOW' ? 'OK' : level === 'MEDIUM' ? 'WATCH' : 'CONCERN', detail: tx(`The feasibility analysis rates the project's overall risk ${level}.`, `Analisis kebolehlaksanaan menilai risiko keseluruhan projek sebagai ${({ LOW: 'RENDAH', MEDIUM: 'SEDERHANA', HIGH: 'TINGGI', CRITICAL: 'KRITIKAL' } as Record<string, string>)[level] ?? level}.`) });
  if (target > 0 && relatedAmount > 0) {
    const share = (relatedAmount / target) * 100;
    checks.push({ title: 'Related-party money', status: share >= 25 ? 'WATCH' : 'OK', detail: tx(`${money(currency, relatedAmount)} (${pct(share)} of the target) comes from the project organisation's own group.`, `${money(currency, relatedAmount)} (${pct(share)} daripada sasaran) datang daripada kumpulan organisasi projek itu sendiri.`) });
  }

  const facts: Json = {
    pool: { name: pool.poolName, status: pool.status, currency, target, raised: raisedAmount, fundedPct: target > 0 ? Math.round((raisedAmount / target) * 1000) / 10 : 0, investors: investors.length, indicativeReturnPct: num(pool.indicativeExpectedReturn), akad: terms?.akadType ?? null, investorProfitSharePct: num(terms?.investorProfitSharePct), termsVersion: terms?.version ?? null },
    project: { name: project.projectName, sector: project.sector, status: project.status, organisation: project.organisation?.name ?? null, contract: project.proposedShariahContract, totalCost: Number(project.totalProjectCost), fundingRequired: target, description: project.description.slice(0, 600) },
    risks: (riskAssessment.risks ?? []).slice(0, 8).map((risk) => ({ category: risk.category ?? '', level: risk.level ?? '', reason: risk.reason ?? '' })),
  };

  if (kind === 'DUE_DILIGENCE') {
    const [tranches, reports] = await Promise.all([
      prisma.projectMilestone.findMany({ where: { projectId: project.projectId }, orderBy: { targetDate: 'asc' }, select: { title: true, targetDate: true, disbursementAmount: true, status: true } }),
      prisma.projectPerformanceReport.findMany({ where: { projectId: project.projectId, status: 'VERIFIED' }, orderBy: [{ year: 'desc' }, { quarter: 'desc' }], take: 4, select: { year: true, quarter: true, revenueActual: true, revenueProjected: true, costActual: true, costProjected: true, milestonesOnTimePct: true, shariahIncidents: true, auditFindings: true } }),
    ]);
    facts.financials = { npv: num(financial.npv), irrPct: num(financial.irr) === null ? null : Math.round(Number(financial.irr) * 1000) / 10, dscr: num(financial.dscr), roiPct: num(financial.roi), paybackYears: num(financial.paybackPeriod), profitMarginPct: num(financial.profitMargin), feasibilityScore: feasibility.available ? feasibility.score ?? null : null };
    facts.evidence = { scorePercent: num(evidence.scorePercent), missing: (evidence.coverage ?? []).filter((item) => item.status !== 'COMPLETED').map((item) => item.label ?? item.key).slice(0, 10) };
    facts.shariah = { structure: shariah.structure ?? project.proposedShariahContract, missingChecks: (shariah.checks ?? []).filter((check) => check.status !== 'COMPLETE').map((check) => check.label) };
    facts.capital = safeguards ? { required: safeguards.capital.required, pledged: safeguards.capital.pledged, evidenced: safeguards.capital.evidenced, deposited: safeguards.capital.deposited, inKindAssets: safeguards.inKind.length } : null;
    facts.tranches = tranches.map((tranche) => ({ title: tranche.title, targetDate: tranche.targetDate?.toISOString().slice(0, 10) ?? null, amount: Number(tranche.disbursementAmount), status: tranche.status }));
    facts.performance = reports.map((report) => ({ period: `${report.year}-Q${report.quarter}`, revenueActual: Number(report.revenueActual), revenueProjected: Number(report.revenueProjected), costActual: Number(report.costActual), costProjected: Number(report.costProjected), milestonesOnTimePct: report.milestonesOnTimePct, shariahIncidents: report.shariahIncidents, auditFindings: report.auditFindings.slice(0, 200) }));

    const irr = (facts.financials as Json).irrPct as number | null;
    const dscr = (facts.financials as Json).dscr as number | null;
    if (irr === null) checks.push({ title: 'Financial model', status: 'WATCH', detail: tx('The return (IRR) could not be worked out from the submitted financial model.', 'Pulangan (IRR) tidak dapat dikira daripada model kewangan yang dihantar.') });
    else checks.push({ title: 'Financial model', status: irr > 0 && (dscr === null || dscr >= 1) ? 'OK' : 'CONCERN', detail: tx(`Project IRR ${pct(irr)}${dscr !== null ? `, debt service cover ${dscr.toFixed(2)}x` : ''}.`, `IRR projek ${pct(irr)}${dscr !== null ? `, nisbah perlindungan khidmat hutang ${dscr.toFixed(2)}x` : ''}.`) });
    const missing = (facts.evidence as { missing: string[] }).missing;
    if (missing.length) checks.push({ title: 'Evidence gaps', status: 'WATCH', detail: tx(`Missing or unchecked evidence: ${missing.join(', ')}.`, `Bukti yang tiada atau belum disemak: ${missing.join(', ')}.`) });
    const behind = reports.filter((report) => Number(report.revenueActual) < Number(report.revenueProjected) * 0.8);
    if (reports.length) checks.push(behind.length
      ? { title: 'Results so far', status: 'WATCH', detail: tx(`${behind.length} of the last ${reports.length} verified quarter(s) had revenue more than 20% below plan.`, `${behind.length} daripada ${reports.length} suku tahun terakhir yang disahkan mencatat hasil lebih 20% di bawah rancangan.`) }
      : { title: 'Results so far', status: 'OK', detail: tx(`The last ${reports.length} verified quarter(s) were on plan or close to it.`, `${reports.length} suku tahun terakhir yang disahkan mengikut rancangan atau hampir dengannya.`) });
    const incidents = reports.reduce((sum, report) => sum + report.shariahIncidents, 0);
    if (incidents) checks.push({ title: 'Shariah incidents', status: 'CONCERN', detail: tx(`${incidents} Shariah incident(s) reported in the verified quarters.`, `${incidents} insiden Syariah dilaporkan dalam suku tahun yang disahkan.`) });
  }
  return { facts, checks };
}

export const POOL_REVIEW_SYSTEM_PROMPT = 'You help an investor understand an investment pool before investing. Use only the facts given. Do not invent figures. '
  + 'Explain in plain words what looks sound and what to watch, and what to ask the pool manager. Never tell the investor to invest or not to invest, '
  + 'never promise a return, and never claim Shariah approval. Return JSON only: {"recommendation":{"summary":"3 to 5 plain sentences"},'
  + '"reasoningSummary":{"positiveFactors":["..."],"concerns":["..."]},"riskFlags":[{"title":"...","description":"...","severity":"LOW|MEDIUM|HIGH"}],'
  + '"limitations":["..."],"confidence":{"level":"LOW|MEDIUM|HIGH","scorePercent":0,"disclaimer":"..."},"dataSources":["..."],"requiresHumanReview":true}';

/** Without the AI: the checks alone, so the investor still gets the facts (and their credits back). */
export function poolReviewFallback(checks: PoolCheck[], lang: ReviewLanguage = 'en'): AiProviderResponse {
  return {
    recommendation: { summary: lang === 'ms' ? 'Ulasan AI tidak tersedia buat masa ini. Semakan di bawah diambil terus daripada rekod platform.' : 'The AI comment is not available right now. The checks below come straight from the platform\'s records.' },
    confidence: { level: 'LOW', scorePercent: 0, disclaimer: 'Facts from the platform\'s records only; no AI comment.' },
    reasoningSummary: { positiveFactors: checks.filter((check) => check.status === 'OK').map((check) => check.detail), concerns: checks.filter((check) => check.status !== 'OK').map((check) => check.detail) },
    riskFlags: checks.filter((check) => check.status === 'CONCERN').map((check) => ({ title: check.title, description: check.detail, severity: 'HIGH' as const })),
    dataSources: ['Platform records'],
    limitations: ['No AI comment: the AI did not answer.'],
    requiresHumanReview: true,
  };
}

/** Added to an AI instruction so every text value comes back in the user's language. */
export function replyLanguageRule(lang: ReviewLanguage) {
  return lang === 'ms' ? ' Write every text value in Bahasa Melayu (Malaysia), in plain words. Keep JSON keys, enum values and any heading you are told to keep exactly as given.' : '';
}
