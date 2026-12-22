import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Scale, Sparkles, X } from 'lucide-react';
import { apiClient, apiErrorMessage, AssetEngagement, BackendAiRun, OfferComparison, OfferScorePart } from '../services/apiClient';
import { ASSET_TYPE_LABELS, formatMoney } from '../assets/assetLabels';
import { AKAD_LABELS, ENGAGEMENT_STATUS, nextStep, PREFERRED_AKAD_LABELS } from './partnershipLabels';
import { useT } from '../mobile/i18n';

const PART_LABELS: Record<OfferScorePart, string> = { rent: 'Price', coverage: 'Period covered', documents: 'Documents', encumbrance: 'No financing charge', availability: 'Availability' };
const DEMAND: Record<string, { label: string; className: string }> = {
  LOW: { label: 'Low demand elsewhere', className: 'text-slate-400' },
  MEDIUM: { label: 'Other projects interested', className: 'text-amber-700' },
  HIGH: { label: 'High demand elsewhere: decide soon', className: 'text-rose-600 font-bold' },
};
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * Every offer for one need side by side, so a delivery partner compares like with like: the rent per
 * month and over the period whatever way it was quoted, how much of the needed period it covers,
 * charges on the asset and document issues. The partner decides; the system only lines them up.
 */
export const OfferComparisonModal: React.FC<{ needId: string; onOpen: (engagement: AssetEngagement) => void; onClose: () => void; refreshKey: number }> = ({ needId, onOpen, onClose, refreshKey }) => {
  const { t } = useT();
  const [data, setData] = useState<OfferComparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<(BackendAiRun & { labels: Record<string, string> }) | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiClient.getNeedOffers(needId).then(setData).catch((cause) => setError(apiErrorMessage(cause, t('The offers could not be loaded.'))));
  }, [needId]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const offers = data?.offers ?? [];
  const live = offers.filter((offer) => offer.status === 'PROPOSED' || offer.status === 'ACCEPTED' || offer.status === 'APPROVED');
  const lowestMonthly = Math.min(...live.map((offer) => offer.metrics.monthlyRent ?? Infinity));
  const currency = (offer: AssetEngagement) => offer.terms.currency ?? 'MYR';
  const scored = live.filter((offer) => offer.score);
  const topScore = Math.max(...scored.map((offer) => offer.score?.total ?? 0));

  const explain = async () => {
    setExplaining(true);
    setExplainError(null);
    try {
      setExplanation(await apiClient.explainOfferComparison(needId));
    } catch (cause) {
      const message = apiErrorMessage(cause, t('The AI explanation is not available.'));
      setExplainError(/plan|credit/i.test(message) ? `${message} ${t('AI explanations come with a paid membership plan.')}` : message);
    } finally {
      setExplaining(false);
    }
  };
  const recommendation = (explanation?.output?.recommendation ?? {}) as Record<string, unknown>;
  const offerNotes = Array.isArray(recommendation.offerNotes) ? (recommendation.offerNotes as Array<{ label?: unknown; note?: unknown }>).map((item) => ({ label: text(item.label), note: text(item.note) })).filter((item) => item.label && item.note) : [];
  const considerations = (Array.isArray(recommendation.keyConsiderations) ? recommendation.keyConsiderations : []).map(text).filter((item): item is string => Boolean(item) && !/^review required$/i.test(item as string)).slice(0, 3);
  const labelOf = (id: string) => explanation?.labels[id];

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()} className="w-full max-w-5xl max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-800 rounded-3xl p-6 space-y-4 shadow-2xl">
        <div className="flex justify-between items-start gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center"><Scale className="w-5 h-5" /></div>
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">{t('Compare offers')}{data ? `: ${data.need.title}` : ''}</h2>
              {data && (
                <p className="text-xs text-slate-500">
                  {data.need.quantity} × {t(ASSET_TYPE_LABELS[data.need.assetType])}
                  {data.need.startDate || data.need.endDate ? ` · ${data.need.startDate ?? '?'} to ${data.need.endDate ?? '?'}` : ''}
                  {data.need.location ? ` · ${data.need.location}` : ''} · prefers {t(PREFERRED_AKAD_LABELS[data.need.preferredAkad])}
                </p>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer" title={t('Close')}><X className="w-5 h-5" /></button>
        </div>

        {data && (
          <div className={`p-3 rounded-xl text-xs font-bold ${data.held >= data.need.quantity ? 'bg-emerald-500/10 text-emerald-700' : 'bg-slate-100 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300'}`}>
            {t('{held} of {quantity} accepted or approved.', { held: data.held, quantity: data.need.quantity })}{' '}
            {data.held >= data.need.quantity ? t('No more offers can be accepted. Offers still under discussion are closed automatically once the need is filled.') : t('{count} more can be accepted.', { count: data.need.quantity - data.held })}
          </div>
        )}
        {data && data.awaitingVerification > 0 && (
          <p className="p-3 rounded-xl bg-sky-500/10 text-sky-800 dark:text-sky-300 text-xs">{t('{count} more asset(s) of this type still being verified, so more offers may come. Their owners have been told to complete verification quickly.', { count: data.awaitingVerification })}</p>
        )}
        {error && <p className="p-3 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold">{error}</p>}
        {!data && !error && <p className="text-xs text-slate-400">{t('Loading…')}</p>}
        {data && offers.length === 0 && <p className="p-6 text-center text-xs text-slate-400">{t('No offers yet for this need.')}</p>}

        {offers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase text-slate-400">
                  <th className="py-2 pr-3">{t('Asset')}</th><th className="pr-3">{t('Score')}</th><th className="pr-3">{t('Akad and terms')}</th><th className="pr-3">{t('Per month')}</th><th className="pr-3">{t('Over the period')}</th><th className="pr-3">{t('Period')}</th><th className="pr-3">{t('Checks')}</th><th className="pr-3">{t('Status')}</th><th />
                </tr>
              </thead>
              <tbody>
                {offers.map((offer) => {
                  const status = ENGAGEMENT_STATUS[offer.status];
                  const ijarah = offer.akad === 'IJARAH';
                  const lowest = ijarah && offer.metrics.monthlyRent !== null && offer.metrics.monthlyRent === lowestMonthly && live.length > 1 && live.includes(offer);
                  return (
                    <tr key={offer.id} className={`border-t border-slate-100 dark:border-slate-700 align-top ${live.includes(offer) ? '' : 'opacity-50'}`}>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-slate-900 dark:text-white">{offer.asset.name}</div>
                        <div className="text-slate-400">{t(ASSET_TYPE_LABELS[offer.asset.assetType])}{offer.asset.region ? ` · ${offer.asset.region}` : ''}</div>
                        <div className="text-slate-400">{offer.ownerOrganisationName ?? t('Owner shown once accepted')}</div>
                        {labelOf(offer.id) && <div className="mt-0.5 text-[10px] font-black text-purple-600">{labelOf(offer.id)}</div>}
                      </td>
                      <td className="pr-3">
                        {offer.score ? (
                          <div title={(Object.keys(PART_LABELS) as OfferScorePart[]).map((part) => t('{part}: {score} of {weight}', { part: t(PART_LABELS[part]), score: offer.score!.parts[part], weight: data?.weights[part] ?? 0 })).join('\n')}>
                            <span className={`text-base font-black ${offer.score.total === topScore && scored.length > 1 ? 'text-emerald-600' : 'text-slate-900 dark:text-white'}`}>{offer.score.total}</span><span className="text-slate-400">/100</span>
                            {offer.score.total === topScore && scored.length > 1 && <div className="text-[10px] font-black text-emerald-600">{t('Highest score')}</div>}
                          </div>
                        ) : <span className="text-slate-400">-</span>}
                      </td>
                      <td className="pr-3">
                        <div className="font-bold">{t(AKAD_LABELS[offer.akad])}</div>
                        {!ijarah && <div className="text-slate-500">{t('Asset valued {amount}; owner takes {pct}%', { amount: formatMoney(offer.terms.contributionValue ?? 0, currency(offer)), pct: offer.terms.profitSharePct ?? '?' })}</div>}
                        {ijarah && <div className="text-slate-500">{offer.terms.upkeepBy === 'OWNER' ? t('Upkeep by the owner') : t('Upkeep by the project')}</div>}
                      </td>
                      <td className="pr-3 whitespace-nowrap">
                        {offer.metrics.monthlyRent !== null ? formatMoney(offer.metrics.monthlyRent, currency(offer)) : '-'}
                        {lowest && <div className="text-[10px] font-black text-emerald-600">{t('Lowest rent')}</div>}
                      </td>
                      <td className="pr-3 whitespace-nowrap">{offer.metrics.totalRent !== null ? formatMoney(offer.metrics.totalRent, currency(offer)) : '-'}</td>
                      <td className="pr-3">
                        <div className="whitespace-nowrap">{t('{start} to {end}', { start: offer.startDate, end: offer.endDate })}</div>
                        <div className="text-slate-400">{t('{count} months', { count: offer.metrics.months })}{offer.metrics.coveragePct !== null ? ` · ${t('covers {pct}% of the need', { pct: offer.metrics.coveragePct })}` : ''}</div>
                      </td>
                      <td className="pr-3">
                        {offer.asset.isEncumbered && <div className="flex items-center gap-1 text-amber-700"><AlertTriangle className="w-3 h-3" />{t('Under financing')}</div>}
                        {offer.live && <div className={DEMAND[offer.demand].className}>{t(DEMAND[offer.demand].label)}</div>}
                        <div className={offer.documentIssues ? 'text-amber-700' : 'text-emerald-600'}>{offer.documentIssues ? t('{count} document point(s) to check', { count: offer.documentIssues }) : t('Documents matched')}</div>
                      </td>
                      <td className="pr-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black whitespace-nowrap ${status.className}`}>{t(status.label)}</span>
                        <div className={`mt-1 text-[11px] ${offer.canRespond ? 'font-bold text-amber-600' : 'text-slate-400'}`}>{nextStep(offer, t)}</div>
                      </td>
                      <td><button type="button" onClick={() => onOpen(offer)} className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold cursor-pointer">{t('Open')}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <p className="text-[11px] text-slate-400">{t('Score out of 100 with fixed weights:')} {(Object.keys(PART_LABELS) as OfferScorePart[]).map((part) => `${t(PART_LABELS[part])} ${data.weights[part]}`).join(', ')}. {t("Price is compared only within the same akad (rent for Ijarah, the owner's profit share for Musharakah). Availability is lower when other projects want the same asset for the same period; they are never named. Hover a score for its parts.")}</p>
        )}

        {scored.length >= 2 && (
          <div className="p-4 rounded-2xl border border-purple-300/50 bg-purple-50/40 dark:bg-purple-950/10 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-purple-500" />{t('AI explanation of the scores')}</span>
              <button type="button" disabled={explaining} onClick={() => void explain()} className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60">{explaining ? t('Thinking… (can take a minute)') : explanation ? t('Ask again') : t('Explain with AI')}</button>
            </div>
            {explainError && <p className="text-rose-600 font-bold">{explainError}</p>}
            {explanation && (
              <>
                {text(recommendation.rationale) && <p className="text-slate-700 dark:text-slate-200">{text(recommendation.rationale)}</p>}
                {offerNotes.length > 0 && <ul className="space-y-1">{offerNotes.map((item) => <li key={item.label}><strong className="text-purple-700 dark:text-purple-300">{t(item.label)}:</strong> {item.note}</li>)}</ul>}
                {considerations.length > 0 && <div><p className="font-bold text-slate-600 dark:text-slate-300">{t('Check before deciding')}</p><ul className="list-disc pl-5">{considerations.map((item) => <li key={item}>{item}</li>)}</ul></div>}
                <p className="text-[10px] text-slate-400">{t("The AI sees each offer's figures and score only, never owner names or other projects. It explains the platform's score; it does not change it or decide for you.")}</p>
              </>
            )}
          </div>
        )}
        <p className="text-[11px] text-slate-400">Figures are worked out from each offer's terms so they can be compared; you decide which offer to take. Legal and Shariah review the one you accept.</p>
      </div>
    </div>
  );
};
