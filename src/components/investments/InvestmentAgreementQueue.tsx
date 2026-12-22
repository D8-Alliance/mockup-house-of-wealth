import React, { useCallback, useEffect, useState } from 'react';
import { FileSignature, RefreshCw } from 'lucide-react';
import { apiClient, InvestmentAgreementQueueItem } from '../../services/apiClient';
import { formatProjectMoney } from '../sponsor/sponsorMoney';
import { useT } from '../../mobile/i18n';

/**
 * Legal Officer: investors' signed investment agreements waiting for a check. Open the agreement the platform
 * generated for the order and the scan the investor uploaded, compare them, then accept or say what is wrong.
 * Finance confirms the investor's payment only after an acceptance.
 */
export const InvestmentAgreementQueue: React.FC = () => {
  const { t } = useT();
  const [items, setItems] = useState<InvestmentAgreementQueueItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    setError('');
    apiClient.getInvestmentAgreementQueue()
      .then(setItems)
      .catch((cause) => setError(cause instanceof Error ? cause.message : t('The queue could not be loaded.')))
      .finally(() => setLoaded(true));
  }, []);
  useEffect(load, [load]);

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id);
    setError('');
    try { await action(); load(); } catch (cause) { setError(cause instanceof Error ? cause.message : t('That did not go through.')); } finally { setBusy(''); }
  };
  const open = (action: () => Promise<void>) => { action().catch((cause) => setError(cause instanceof Error ? cause.message : t('The file could not be opened.'))); };

  if (!loaded) return null;
  return (
    <section id="investment-agreement-queue" className="scroll-mt-24 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white"><FileSignature className="w-4 h-4 text-emerald-600" />{t('Investment agreements to check ({itemsCount})', { itemsCount: items.length })}</h3>
        <button type="button" onClick={load} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title={t('Refresh')}><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>
      {error && <p className="text-rose-600 font-bold">{error}</p>}
      {items.length === 0 && !error && <p className="text-slate-500">{t('Nothing waiting.')}</p>}
      {items.map((item) => {
        const note = notes[item.id] ?? '';
        return (
          <div key={item.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><strong>{item.investorName ?? 'Investor'}</strong> · {item.order.pool.poolName} · {formatProjectMoney(Number(item.order.amount), item.order.currency)}</span>
              <span className="text-slate-500">{item.agreementNumber} · uploaded {item.uploadedAt.slice(0, 10)}</span>
            </div>
            <p className="text-slate-500">{t('Check every page is there, the text matches the agreement for order {orderNumber}, and the investor and a witness signed it with their name and identity number.', { orderNumber: item.order.orderNumber })}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => open(() => apiClient.openInvestmentAgreementForCheck(item.order.id))} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-bold cursor-pointer">{t('Agreement for the order')}</button>
              <button type="button" onClick={() => open(() => apiClient.openInvestmentAgreementCopyForCheck(item.order.id, item.id))} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-bold cursor-pointer">{t('Signed copy ({fileName})', { fileName: item.fileName })}</button>
            </div>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={Boolean(confirmed[item.id])} onChange={(event) => setConfirmed({ ...confirmed, [item.id]: event.target.checked })} />
              {t('Every page is there, matches the agreement for this order, and is signed by the investor and a witness.')}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={note} onChange={(event) => setNotes({ ...notes, [item.id]: event.target.value })} placeholder={t('Note (required to reject: what the investor must fix)')} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2" />
              <button type="button" disabled={busy === item.id || !confirmed[item.id]} onClick={() => void run(item.id, () => apiClient.decideInvestmentAgreement(item.id, { decision: 'ACCEPT', confirmed: true, note: note.trim() || undefined }))} className="rounded-lg bg-emerald-600 px-3 py-2 font-black text-white disabled:opacity-50 cursor-pointer">{t('Accept')}</button>
              <button type="button" disabled={busy === item.id || note.trim().length < 5} onClick={() => void run(item.id, () => apiClient.decideInvestmentAgreement(item.id, { decision: 'REJECT', note: note.trim() }))} className="rounded-lg bg-rose-600 px-3 py-2 font-black text-white disabled:opacity-50 cursor-pointer">{t('Not accepted')}</button>
            </div>
          </div>
        );
      })}
    </section>
  );
};
