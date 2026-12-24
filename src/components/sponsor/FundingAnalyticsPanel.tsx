import React, { useEffect, useState } from 'react';
import { Download, Lock } from 'lucide-react';
import { statementsApi, StatementFormat } from '../../services/statementsApi';
import { apiClient, apiErrorMessage, ProjectFundingAnalytics } from '../../services/apiClient';
import { formatProjectMoney } from './sponsorMoney';
import { useT } from '../../mobile/i18n';

const W = 640;
const H = 200;
const PAD = { top: 12, right: 12, bottom: 24, left: 12 };

/** Money raised over time (running total of settled investments) against the funding target. */
const RaisedChart: React.FC<{ data: ProjectFundingAnalytics; currency: string }> = ({ data, currency }) => {
  const { t } = useT();
  const [hover, setHover] = useState<number | null>(null);
  const points = data.daily;
  const top = Math.max(data.target, points[points.length - 1]?.total ?? 0, 1);
  const x = (index: number) => PAD.left + (points.length > 1 ? (index / (points.length - 1)) * (W - PAD.left - PAD.right) : (W - PAD.left - PAD.right) / 2);
  const y = (value: number) => PAD.top + (1 - value / top) * (H - PAD.top - PAD.bottom);
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(point.total).toFixed(1)}`).join(' ');
  const area = points.length ? `${line} L${x(points.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z` : '';
  const active = hover !== null ? points[hover] : null;
  const onMove = (event: React.MouseEvent<SVGRectElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1)))));
  };
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={t('Money raised over time')}>
        {[0.25, 0.5, 0.75].map((share) => <line key={share} x1={PAD.left} x2={W - PAD.right} y1={y(top * share)} y2={y(top * share)} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth={1} />)}
        <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="stroke-slate-300 dark:stroke-slate-600" strokeWidth={1} />
        {data.target > 0 && (
          <g>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(data.target)} y2={y(data.target)} className="stroke-slate-400" strokeWidth={1} strokeDasharray="4 4" />
            <text x={W - PAD.right} y={y(data.target) - 4} textAnchor="end" className="fill-slate-500 text-[10px]">{t('Target')} {formatProjectMoney(data.target, currency)}</text>
          </g>
        )}
        {area && <path d={area} className="fill-emerald-500/10" />}
        {line && <path d={line} fill="none" className="stroke-emerald-600" strokeWidth={2} strokeLinejoin="round" />}
        {active && hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={y(0)} className="stroke-slate-400" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(active.total)} r={4} className="fill-emerald-600 stroke-white dark:stroke-slate-900" strokeWidth={2} />
          </g>
        )}
        {points[0] && <text x={PAD.left} y={H - 6} className="fill-slate-400 text-[10px]">{points[0].date}</text>}
        {points.length > 1 && <text x={W - PAD.right} y={H - 6} textAnchor="end" className="fill-slate-400 text-[10px]">{points[points.length - 1].date}</text>}
        <rect x={PAD.left} y={PAD.top} width={W - PAD.left - PAD.right} height={H - PAD.top - PAD.bottom} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {active && (
        <div className="absolute top-2 left-2 px-3 py-2 rounded-xl bg-slate-900 text-white text-[11px] shadow-lg pointer-events-none">
          <div className="font-bold">{active.date}</div>
          <div>{t('Raised that day: {amount}', { amount: formatProjectMoney(active.amount, currency) })}</div>
          <div>{t('Total so far: {amount}', { amount: formatProjectMoney(active.total, currency) })}</div>
        </div>
      )}
    </div>
  );
};

/** The project's raise for its sponsor: PDP Professional and Apex (staff always). No investor names. */
export const FundingAnalyticsPanel: React.FC<{ projectId: string; currency?: string }> = ({ projectId, currency: projectCurrency }) => {
  const { t } = useT();
  const [data, setData] = useState<ProjectFundingAnalytics | null>(null);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [exporting, setExporting] = useState<StatementFormat | ''>('');
  const [exportError, setExportError] = useState('');
  const exportRegister = async (format: StatementFormat) => {
    setExporting(format); setExportError('');
    try { await statementsApi.downloadInvestorRegister(projectId, { format }); } catch (cause) { setExportError(cause instanceof Error ? cause.message : t('The investor register could not be exported.')); } finally { setExporting(''); }
  };
  useEffect(() => {
    setData(null); setError(''); setLocked(false);
    apiClient.getProjectFundingAnalytics(projectId).then(setData).catch((cause) => {
      const message = apiErrorMessage(cause, t('Funding analytics could not be loaded.'));
      if (message.includes('PDP Professional') || message.includes('PDP Penaja Profesional')) setLocked(true);
      setError(message);
    });
  }, [projectId]);

  if (locked) {
    return (
      <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs space-y-2">
        <p className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2"><Lock className="w-4 h-4 text-slate-400" />{t('Funding analytics')}</p>
        <p className="text-slate-600 dark:text-slate-300">{t('See who is investing in your raise: investor count, average and largest investment, daily progress, pending orders and the investor register to download. Part of PDP Professional Sponsor and PDP Apex & GLC Sponsor.')}</p>
        <p className="text-slate-500">{t('Upgrade on the Membership page.')}</p>
      </div>
    );
  }
  if (error) return <p role="alert" className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/10 text-xs font-bold text-rose-700 dark:text-rose-300">{error}</p>;
  if (!data) return <p className="text-xs text-slate-500">{t('Loading…')}</p>;

  const currency = data.currency ?? projectCurrency ?? 'MYR';
  const money = (amount: number) => formatProjectMoney(amount, currency);
  const tiles = [
    { label: t('Raised'), value: money(data.raised), note: t('{pct}% of {target}', { pct: data.raisedPct, target: money(data.target) }) },
    { label: t('Investors'), value: data.investors.toLocaleString(), note: t('Average {amount}', { amount: money(data.averageInvestment) }) },
    { label: t('Largest investor'), value: `${data.largestInvestorPct}%`, note: t('Share of the money raised') },
    { label: t('Pending orders'), value: money(data.pending), note: t('{count} order(s) not yet paid', { count: data.pendingOrders }) },
  ];
  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tiles.map((tile) => (
          <div key={tile.label} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <p className="text-[10px] uppercase font-black text-slate-400 tracking-wider">{tile.label}</p>
            <p className="text-lg font-black text-slate-900 dark:text-white mt-1">{tile.value}</p>
            <p className="text-[11px] text-slate-500">{tile.note}</p>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
        <p className="font-black text-sm text-slate-900 dark:text-white">{t('Money raised over time')}</p>
        <p className="text-slate-500">{t('Running total of investments Finance has received, by day.')}</p>
        {data.daily.length ? <RaisedChart data={data} currency={currency} /> : <p className="text-slate-500 py-6 text-center">{t('No investment received yet.')}</p>}
      </div>

      <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <p className="font-black text-sm text-slate-900 dark:text-white">{t('Investors by amount invested')}</p>
        <table className="w-full text-left">
          <thead><tr className="text-[10px] uppercase text-slate-400"><th className="py-1.5">{t('Amount')}</th><th className="py-1.5 text-right">{t('Investors')}</th><th className="py-1.5 text-right">{t('Total')}</th></tr></thead>
          <tbody>
            {data.bands.map((band) => (
              <tr key={band.label} className="border-t border-slate-100 dark:border-slate-800">
                <td className="py-2 font-semibold text-slate-800 dark:text-slate-200">{t(band.label)}</td>
                <td className="py-2 text-right">{band.investors}</td>
                <td className="py-2 text-right font-mono">{money(band.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-slate-500">
          {t('Related-party money: {amount}', { amount: money(data.relatedPartyAmount) })} · {t('Refunded orders: {count}', { count: data.refunded })} · {t('Cancelled orders: {count}', { count: data.cancelled })}
        </p>
        <p className="text-[11px] text-slate-400">{t('No investor names in these figures. Amounts are per investor, across all of the project\'s pools.')}</p>
      </div>

      <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
        <p className="font-black text-sm text-slate-900 dark:text-white">{t('Investor register')}</p>
        <p className="text-slate-500">{t('Each investor\'s name and capital per pool, from money Finance received. No contact details or ID numbers. Use it only to manage this project and its investors.')}</p>
        <div className="flex gap-2">
          {(['pdf', 'csv'] as StatementFormat[]).map((format) => (
            <button key={format} type="button" disabled={!!exporting} onClick={() => void exportRegister(format)} className="px-3 py-1.5 rounded-xl border border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"><Download className="w-3.5 h-3.5" />{exporting === format ? t('Preparing…') : format.toUpperCase()}</button>
          ))}
        </div>
        {exportError && <p role="alert" className="text-rose-700 dark:text-rose-300 font-bold">{exportError}</p>}
      </div>
    </div>
  );
};
