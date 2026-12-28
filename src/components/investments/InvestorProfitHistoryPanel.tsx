import React, { useEffect, useState } from 'react';
import { Coins, RefreshCw } from 'lucide-react';
import { apiClient, InvestorDistribution } from '../../services/apiClient';
import { formatProjectMoney } from '../sponsor/sponsorMoney';
import { ProfitHistoryChart } from './ProfitHistoryChart';
import { useT } from '../../mobile/i18n';

/**
 * The investor's profit from each distribution period, from the server (GET /investments/distributions):
 * earned once the distribution is approved, paid once the bank payout settles.
 */
export const InvestorProfitHistoryPanel: React.FC = () => {
  const { t } = useT();
  const [rows, setRows] = useState<InvestorDistribution[] | null>(null);
  const [error, setError] = useState('');

  const load = () => {
    setError('');
    apiClient.getMyDistributions()
      .then(setRows)
      .catch((cause) => { setRows([]); setError(cause instanceof Error ? cause.message : t('Profit history could not be loaded.')); });
  };
  useEffect(load, []);

  // One chart per currency (amounts in different currencies are never added together), once there are two periods or more.
  const byCurrency = rows ? [...new Set(rows.map((row) => row.currency))].map((currency) => ({ currency, rows: rows.filter((row) => row.currency === currency) })).filter((group) => new Set(group.rows.map((row) => row.periodName.trim())).size >= 2) : [];
  const date = (value: string) => new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <section className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 text-xs">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white"><Coins className="w-4 h-4 text-emerald-600" />{t('Profit history')}</h3>
        <button type="button" onClick={load} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title={t('Refresh')}><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>
      {error && <p className="text-rose-600 font-bold">{error}</p>}
      {rows === null && <p className="text-slate-500">{t('Loading…')}</p>}
      {rows && rows.length === 0 && !error && <p className="text-slate-500">{t('No profit has been distributed to you yet. It appears here once a pool you invested in shares a period\'s profit.')}</p>}
      {/* On wide screens the chart sits on the left and the table on the right. */}
      <div className={byCurrency.length ? 'grid gap-4 lg:grid-cols-2 items-start' : ''}>
      {byCurrency.length > 0 && (
        <div className="space-y-3">
          {byCurrency.map((group) => (
            <div key={group.currency} className="rounded-2xl border border-slate-200 p-3">
              <ProfitHistoryChart rows={group.rows} currency={group.currency} />
            </div>
          ))}
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="text-left text-slate-400">
              <tr>
                <th className="p-2">{t('Period')}</th>
                <th className="p-2">{t('Pool')}</th>
                <th className="p-2 text-right">{t('Your profit')}</th>
                <th className="p-2">{t('Status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 dark:border-slate-700/60">
                  <td className="p-2 font-bold text-slate-900 dark:text-white">{row.periodName}<span className="block font-normal text-slate-400">{t('earned {date}', { date: date(row.earnedAt) })}</span></td>
                  <td className="p-2">{row.poolName}</td>
                  <td className="p-2 text-right font-bold text-emerald-600">{formatProjectMoney(row.amount, row.currency)}</td>
                  <td className="p-2">
                    {row.toBeneficiary
                      ? (row.paid
                        ? <span className="font-bold text-emerald-600">{row.paidAt ? t('Paid to your beneficiary on {date}', { date: date(row.paidAt) }) : t('Paid to your beneficiary')}</span>
                        : <span className="font-bold text-amber-600">{t('Waiting for payout to your beneficiary')}</span>)
                      : row.paid
                        ? <span className="font-bold text-emerald-600">{row.paidAt ? t('Paid to your bank on {date}', { date: date(row.paidAt) }) : t('Paid to your bank')}</span>
                        : <span className="font-bold text-amber-600">{t('Waiting for payout')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </section>
  );
};
