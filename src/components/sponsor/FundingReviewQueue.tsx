import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, HandCoins, RefreshCw } from 'lucide-react';
import { apiClient, BackendFundingRequest, SettlementQueueOrder } from '../../services/apiClient';
import { formatProjectMoney } from './sponsorMoney';
import { useT } from '../../mobile/i18n';

const SETTLES = ['Super Admin', 'Finance Officer'];
/** Where the investor's signed agreement stands; the payment is confirmed only once Legal accepted it. */
const AGREEMENT: Record<string, string> = {
  TO_UPLOAD: 'Waiting for the investor to upload the signed agreement',
  WITH_LEGAL: 'Signed agreement with Legal to check',
  REJECTED: 'Signed agreement not accepted: waiting for the investor to upload again',
  COVERED_PENDING: "Covered by the investor's agreement on an earlier order in this pool, still with Legal or not uploaded yet",
};

/** Finance approves a tranche release; the Country Admin only releases it. */
const APPROVES_TRANCHES = ['Super Admin', 'Finance Officer'];

interface FundingReviewQueueProps {
  role: string;
}

/**
 * Money waiting on staff, in their country: investor transfers for Finance to match to the bank, and
 * tranche releases for Finance to approve and the Country Admin to release.
 */
export const FundingReviewQueue: React.FC<FundingReviewQueueProps> = ({ role }) => {
  const { t } = useT();
  const [orders, setOrders] = useState<SettlementQueueOrder[]>([]);
  const [tranches, setTranches] = useState<BackendFundingRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [references, setReferences] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<{ id: string; note: string } | null>(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    setError('');
    Promise.all([SETTLES.includes(role) ? apiClient.getSettlementQueue() : Promise.resolve([]), apiClient.getFundingQueue()])
      .then(([nextOrders, nextTranches]) => { setOrders(nextOrders); setTranches(nextTranches); })
      .catch((cause) => setError(cause instanceof Error ? cause.message : t('The queue could not be loaded.')))
      .finally(() => setLoaded(true));
  }, [role]);
  useEffect(load, [load]);

  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id);
    setError('');
    try {
      await run();
      setRejecting(null);
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('That did not go through.'));
    } finally {
      setBusy('');
    }
  };

  if (!loaded) return null;
  const count = orders.length + tranches.length;

  return (
    <section id="funding-queue" className="scroll-mt-24 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white"><HandCoins className="w-4 h-4 text-emerald-600" />{t('Investor payments and tranche releases')} ({count})</h3>
        <button type="button" onClick={load} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title={t('Refresh')}><RefreshCw className="w-3.5 h-3.5" /></button>
      </div>
      {error && <p className="text-rose-600 font-bold">{error}</p>}
      {count === 0 && !error && <p className="text-slate-500">{t('Nothing waiting.')}</p>}

      {orders.map((order) => (
        <div key={order.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><Banknote className="inline w-3.5 h-3.5 mr-1 text-slate-500" /><strong>{order.pool.project.projectName}</strong> · {order.investorName ?? t('Investor')} · {formatProjectMoney(Number(order.amount), order.currency)}
              {order.relatedParty && <span title={t('The investor\'s organisation is in the same corporate group as the organisation running the project.')} className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/10 text-amber-700 dark:text-amber-300">{t('Related party')}</span>}
            </span>
            <span className="font-bold text-blue-700 dark:text-blue-300">{t('Payment to confirm')}</span>
          </div>
          <p className="text-slate-500">{t('Order {number}', { number: order.orderNumber })} · {order.pool.poolName} · {t('placed {date}', { date: order.createdAt.slice(0, 10) })}. {t("Confirm only once the transfer is in the platform's trust account for this country.")}</p>
          {order.agreementStatus === 'COVERED' && <p className="font-bold text-emerald-700 dark:text-emerald-300">{t("Top-up covered by the investor's accepted agreement on order {order} (same pool and akad terms).", { order: order.agreementCoveredBy ?? '' })}</p>}
          {order.agreementStatus === 'ACCEPTED' && <p className="font-bold text-emerald-700 dark:text-emerald-300">{t('Signed agreement accepted by Legal.')} <button type="button" onClick={() => void apiClient.openInvestmentAgreement(order.id).catch((cause) => setError(cause instanceof Error ? cause.message : t('The agreement could not be opened.')))} className="underline cursor-pointer">{t('Open the agreement')}</button></p>}
          {order.agreementStatus && AGREEMENT[order.agreementStatus] && <p className="font-bold text-amber-700 dark:text-amber-300">{t(AGREEMENT[order.agreementStatus])}. {t('Confirm the payment after Legal accepts it.')}</p>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input value={references[order.id] ?? ''} onChange={(event) => setReferences({ ...references, [order.id]: event.target.value })} placeholder={t('Bank reference of the transfer')} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2" />
            <button type="button" disabled={busy === order.id || (references[order.id] ?? '').trim().length < 4 || Boolean(order.agreementStatus && AGREEMENT[order.agreementStatus])} onClick={() => void act(order.id, () => apiClient.settleInvestmentOrder(order.id, references[order.id].trim()))} className="rounded-lg bg-emerald-600 px-3 py-2 font-black text-white disabled:opacity-50 cursor-pointer">{busy === order.id ? t('Saving…') : t('Confirm payment received')}</button>
          </div>
        </div>
      ))}

      {tranches.map((item) => (
        <div key={item.fundingRequestId} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span><HandCoins className="inline w-3.5 h-3.5 mr-1 text-slate-500" /><strong>{item.project?.projectName}</strong> · {item.milestone?.title ?? item.purpose} · {formatProjectMoney(Number(item.requestedAmount), item.currency)}</span>
            <span className="font-bold text-blue-700 dark:text-blue-300">{item.status === 'PENDING' ? t('Release to approve') : t('Approved: release the funds')}</span>
          </div>
          <p className="text-slate-500">{t('Asked on {date}', { date: item.requestedAt.slice(0, 10) })}{item.milestone?.targetDate ? ` · ${t('tranche target {date}', { date: item.milestone.targetDate.slice(0, 10) })}` : ''}. {t('Released only while the sponsor capital is deposited and the required takaful is in force.')}</p>
          {rejecting?.id === item.fundingRequestId ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={rejecting.note} onChange={(event) => setRejecting({ id: item.fundingRequestId, note: event.target.value })} placeholder={t('Why, so the project can fix it')} className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2" />
              <button type="button" disabled={busy === item.fundingRequestId || rejecting.note.trim().length < 5} onClick={() => void act(item.fundingRequestId, () => apiClient.rejectFundingRequest(item.fundingRequestId, rejecting.note.trim()))} className="rounded-lg bg-rose-600 px-3 py-2 font-black text-white disabled:opacity-50 cursor-pointer">{t('Reject release')}</button>
              <button type="button" onClick={() => setRejecting(null)} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 font-bold cursor-pointer">{t('Cancel')}</button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {item.status === 'PENDING' && APPROVES_TRANCHES.includes(role) && <button type="button" disabled={busy === item.fundingRequestId} onClick={() => void act(item.fundingRequestId, () => apiClient.approveFundingRequest(item.fundingRequestId))} className="rounded-lg bg-emerald-600 px-3 py-2 font-black text-white disabled:opacity-50 cursor-pointer">{t('Approve release')}</button>}
              {item.status === 'APPROVED' && <button type="button" disabled={busy === item.fundingRequestId} onClick={() => void act(item.fundingRequestId, () => apiClient.disburseFundingRequest(item.fundingRequestId))} className="rounded-lg bg-emerald-600 px-3 py-2 font-black text-white disabled:opacity-50 cursor-pointer">{t('Release funds')}</button>}
              <button type="button" onClick={() => setRejecting({ id: item.fundingRequestId, note: '' })} className="rounded-lg border border-rose-300 text-rose-700 px-3 py-2 font-bold cursor-pointer">{t('Reject…')}</button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
};
