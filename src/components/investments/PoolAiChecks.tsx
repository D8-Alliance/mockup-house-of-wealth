import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Lock, Sparkles } from 'lucide-react';
import { apiClient, PoolReview, PoolReviewKind } from '../../services/apiClient';
import { useT } from '../../mobile/i18n';

/** Which plans open each check; mirrors the AI tools by plan on the server (membership.service.ts). */
const PLANS: Record<PoolReviewKind, { tiers: string[]; planName: string; label: string; intro: string }> = {
  RISK_CHECK: { tiers: ['PLUS', 'PROFESSIONAL', 'ENTERPRISE'], planName: 'Wealth Pooling Plus', label: 'AI risk check', intro: 'A short check of this pool: committee approval, the sponsor\'s own capital, takaful cover, the project\'s risk level and related-party money, with an AI comment.' },
  DUE_DILIGENCE: { tiers: ['PROFESSIONAL', 'ENTERPRISE'], planName: 'Wealth Pooling Professional', label: 'AI due diligence report', intro: 'Everything in the risk check, plus the financial model, evidence gaps, the Shariah structure, the funding tranches and the verified quarterly results so far, with an AI comment.' },
};

const STATUS = {
  OK: { icon: CheckCircle2, className: 'text-emerald-600 dark:text-emerald-400' },
  WATCH: { icon: Eye, className: 'text-amber-600 dark:text-amber-400' },
  CONCERN: { icon: AlertTriangle, className: 'text-rose-600 dark:text-rose-400' },
} as const;

/**
 * The investor's own AI checks of a pool before investing. Plus has the risk check, Professional the due diligence
 * report; the server refuses them on other plans. The figures come from the platform's records; the AI only comments.
 */
export const PoolAiChecks: React.FC<{ poolId: string; tier: string | null; onOpenMembership?: () => void }> = ({ poolId, tier, onOpenMembership }) => {
  const { t, language } = useT();
  const [open, setOpen] = useState<PoolReviewKind | null>(null);
  const [results, setResults] = useState<Partial<Record<PoolReviewKind, PoolReview | null>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggle = async (kind: PoolReviewKind) => {
    setError('');
    if (open === kind) return setOpen(null);
    setOpen(kind);
    if (!tier || !PLANS[kind].tiers.includes(tier) || kind in results) return;
    try { const latest = await apiClient.getLatestPoolReview(poolId, kind); setResults((current) => ({ ...current, [kind]: latest })); } catch { setResults((current) => ({ ...current, [kind]: null })); }
  };
  const run = async (kind: PoolReviewKind) => {
    setBusy(true);
    setError('');
    try { const result = await apiClient.runPoolReview(poolId, kind, language === 'ms' ? 'ms' : 'en'); setResults((current) => ({ ...current, [kind]: result })); } catch (cause) { setError(cause instanceof Error ? cause.message : t('The check could not be run.')); } finally { setBusy(false); }
  };

  const plan = open ? PLANS[open] : null;
  const locked = open ? !tier || !PLANS[open].tiers.includes(tier) : false;
  const result = open ? results[open] : undefined;
  const summary = result?.output?.recommendation?.summary;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(PLANS) as PoolReviewKind[]).map((kind) => {
          const available = !!tier && PLANS[kind].tiers.includes(tier);
          return (
            <button key={kind} type="button" onClick={() => void toggle(kind)} className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${open === kind ? 'border-purple-500 bg-purple-500/10 text-purple-700 dark:text-purple-300' : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200'}`}>
              {available ? <Sparkles className="w-3.5 h-3.5 text-purple-500" /> : <Lock className="w-3.5 h-3.5 text-slate-400" />}{t(PLANS[kind].label)}
            </button>
          );
        })}
      </div>
      {open && plan && (
        <div className="rounded-xl border border-purple-200 dark:border-purple-500/30 bg-purple-50/50 dark:bg-purple-500/5 p-3 space-y-2">
          <p className="text-slate-600 dark:text-slate-300">{t(plan.intro)}</p>
          {locked ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1"><Lock className="w-3.5 h-3.5" />{t('Part of {plan} and higher plans.', { plan: plan.planName })}</p>
              {onOpenMembership && <button type="button" onClick={onOpenMembership} className="rounded-lg bg-purple-600 px-3 py-1.5 font-black text-white cursor-pointer">{t('Upgrade')}</button>}
            </div>
          ) : (
            <>
              {result === undefined && <p className="text-slate-500">{t('Loading…')}</p>}
              {result && (
                <div className="space-y-2">
                  <p className="text-[10px] text-slate-500">{t('Checked {date}', { date: new Date(result.createdAt).toLocaleString() })}</p>
                  <ul className="space-y-1">
                    {result.checks.map((check) => {
                      const style = STATUS[check.status] ?? STATUS.WATCH;
                      const Icon = style.icon;
                      return <li key={check.title} className="flex gap-2"><Icon className={`w-4 h-4 shrink-0 ${style.className}`} /><span><strong className="text-slate-900 dark:text-white">{t(check.title)}:</strong> <span className="text-slate-600 dark:text-slate-300">{check.detail}</span></span></li>;
                    })}
                  </ul>
                  {summary && <div className="rounded-lg bg-white dark:bg-slate-900/60 p-2.5"><p className="font-bold text-purple-700 dark:text-purple-300 flex items-center gap-1"><Sparkles className="w-3.5 h-3.5" />{t('AI comment')}</p><p className="mt-1 text-slate-700 dark:text-slate-300 whitespace-pre-line">{summary}</p></div>}
                  {(result.output?.reasoningSummary?.concerns?.length ?? 0) > 0 && (
                    <div><p className="font-bold text-slate-700 dark:text-slate-200">{t('Questions to ask the pool manager about')}</p><ul className="list-disc pl-5 text-slate-600 dark:text-slate-300">{result.output!.reasoningSummary!.concerns!.map((item) => <li key={item}>{item}</li>)}</ul></div>
                  )}
                </div>
              )}
              <p className="text-[10px] text-slate-500">{t('From the platform\'s records and an AI comment. Not investment advice and not a Shariah ruling; returns are not guaranteed.')}</p>
              {error && <p className="font-bold text-rose-600">{error}</p>}
              <button type="button" disabled={busy || result === undefined} onClick={() => void run(open)} className="rounded-lg bg-purple-600 px-3 py-1.5 font-black text-white disabled:opacity-50 cursor-pointer">{busy ? t('Checking…') : result ? t('Check again (uses AI credits)') : t('Run the check (uses AI credits)')}</button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
