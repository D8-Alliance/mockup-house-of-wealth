import React, { useEffect, useState } from 'react';
import { PieChart, RefreshCw } from 'lucide-react';
import { apiClient, InvestorPosition } from '../../services/apiClient';
import { formatProjectMoney } from '../sponsor/sponsorMoney';
import { useT } from '../../mobile/i18n';

/**
 * The investor's holding in each pool, from the server: capital Finance has confirmed, the share of
 * the pool it makes up, and profit earned and paid. Orders still waiting for confirmation are shown
 * apart and earn nothing yet.
 */
export const InvestorPositionsPanel: React.FC = () => {
  const { t } = useT();
  const [positions, setPositions] = useState<InvestorPosition[] | null>(null);
  const [error, setError] = useState('');

  const load = () => {
    setError('');
    apiClient.getInvestmentPositions()
      .then(setPositions)
      .catch((cause) => { setPositions([]); setError(cause instanceof Error ? cause.message : t('Positions could not be loaded.')); });
  };
  useEffect(load, []);

  // Totals only make sense in one currency; pools in other currencies are listed but not summed.
  const currency = positions?.[0]?.currency ?? 'MYR';
  const same = (positions ?? []).filter((position) => position.currency === currency);
  const totals = {
    capital: same.reduce((sum, position) => sum + position.capital, 0),
    pending: same.reduce((sum, position) => sum + position.pendingAmount, 0),
    earned: same.reduce((sum, position) => sum + position.profitEarned, 0),
    paid: same.reduce((sum, position) => sum + position.profitPaid, 0),
  };

  return (
    <section className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 text-xs">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white"><PieChart className="w-4 h-4 text-emerald-600" />{t('My positions')}</h3>
        <button type="button" onClick={load} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title={t('Refresh')}><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>
      {error && <p className="text-rose-600 font-bold">{error}</p>}
      {positions === null && <p className="text-slate-500">{t('Loading…')}</p>}
      {positions && positions.length === 0 && !error && <p className="text-slate-500">{t('You have no investments yet. Choose an open pool below to invest.')}</p>}

      {positions && positions.length > 0 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {([
              ['Invested (confirmed)', formatProjectMoney(totals.capital, currency), 'text-slate-900 dark:text-white'],
              ['Awaiting confirmation', formatProjectMoney(totals.pending, currency), 'text-amber-600'],
              ['Profit earned', formatProjectMoney(totals.earned, currency), 'text-emerald-600'],
              ['Profit paid to your bank', formatProjectMoney(totals.paid, currency), 'text-emerald-600'],
            ] as const).map(([label, value, tone]) => (
              <div key={label} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
                <span className="text-[10px] font-bold text-slate-400 block">{t(label)}</span>
                <span className={`text-base font-black ${tone}`}>{value}</span>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="text-left text-slate-400">
                <tr>
                  <th className="p-2">{t('Pool')}</th>
                  <th className="p-2 text-right">{t('Invested')}</th>
                  <th className="p-2 text-right">{t('Share of pool')}</th>
                  <th className="p-2 text-right">{t('Profit earned')}</th>
                  <th className="p-2 text-right">{t('Paid out')}</th>
                  <th className="p-2 text-right">{t('Return')}</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((position) => (
                  <tr key={position.poolId} className="border-t border-slate-100 dark:border-slate-700/60 align-top">
                    <td className="p-2">
                      <span className="font-black text-slate-900 dark:text-white block">
                        {position.poolName}
                        {position.projectSuspended && <span className="ml-1.5 align-middle text-[10px] font-black rounded-full px-2 py-0.5 bg-rose-500/10 text-rose-700 dark:text-rose-300">{t('Suspended')}</span>}
                      </span>
                      {position.poolStatus === 'UNDERSUBSCRIBED' && (
                        <span className="block text-amber-700 dark:text-amber-300 font-semibold">{t('This pool did not reach its minimum by the closing date, so it will not go ahead. Finance is returning your money in full to your bank account.')}</span>
                      )}
                      {position.projectSuspended && (
                        <span className="block text-rose-600 dark:text-rose-300 font-semibold">{t('Project suspended while a problem is looked into: {reason}. No new investments are taken; your capital is unchanged.', { reason: position.projectSuspendedReason ?? '' })}</span>
                      )}
                      <span className="text-slate-500">
                        {position.projectName} · {position.contract}{position.investorProfitSharePct !== null ? ` · ${t('your side {pct}%', { pct: position.investorProfitSharePct })}` : ''} · {t('pool')} {t(position.poolStatus.toLowerCase())}
                      </span>
                      {position.pendingAmount > 0 && (
                        <span className="block text-amber-600 font-semibold">{t('{amount} awaiting Finance\'s confirmation', { amount: formatProjectMoney(position.pendingAmount, position.currency) })}</span>
                      )}
                    </td>
                    <td className="p-2 text-right font-bold">{formatProjectMoney(position.capital, position.currency)}</td>
                    <td className="p-2 text-right">{position.poolSharePct}%</td>
                    <td className="p-2 text-right font-bold text-emerald-600">{formatProjectMoney(position.profitEarned, position.currency)}</td>
                    <td className="p-2 text-right">{formatProjectMoney(position.profitPaid, position.currency)}</td>
                    <td className="p-2 text-right font-bold">{position.returnPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">Return is profit earned so far against your confirmed investment; indicative returns are not guaranteed.</p>
        </>
      )}
    </section>
  );
};
