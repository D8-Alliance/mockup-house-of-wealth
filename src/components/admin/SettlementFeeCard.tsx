import React, { useEffect, useState } from 'react';
import { Percent } from 'lucide-react';
import { apiClient, apiErrorMessage } from '../../services/apiClient';
import { useRBAC } from '../../rbac/RBACContext';
import { useT } from '../../mobile/i18n';

/**
 * The platform fee on project profit: the PDP sends all of a period's income to the Settlement Officer, who pays the
 * costs back and keeps this % of the net profit before sharing the rest with the investors, their beneficiaries,
 * the asset owner and the PDP. No profit, no fee. A Super Admin changes it;
 * the terms and conditions show the current figure. Distributions already worked out keep the fee they had.
 */
export const SettlementFeeCard: React.FC = () => {
  const { t } = useT();
  const { currentRole } = useRBAC();
  const [fee, setFee] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const canEdit = currentRole === 'Super Admin';

  useEffect(() => {
    apiClient.getPlatformFee().then(({ platformFeePct }) => { setFee(platformFeePct); setDraft(String(platformFeePct)); }).catch((cause) => setError(apiErrorMessage(cause, t('The platform fee could not be loaded.'))));
  }, [t]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { platformFeePct } = await apiClient.setPlatformFee(Number(draft));
      setFee(platformFeePct);
      setDraft(String(platformFeePct));
      setMessage(t('Saved. New distributions use {pct}%; ones already worked out keep their fee.', { pct: platformFeePct }));
    } catch (cause) { setError(apiErrorMessage(cause, t('The platform fee was not saved.'))); } finally { setBusy(false); }
  };

  return (
    <section className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-6 shadow-sm space-y-3">
      <div className="flex items-start gap-3">
        <div className="p-2.5 rounded-2xl bg-emerald-500/10"><Percent className="w-5 h-5 text-emerald-600" /></div>
        <div>
          <h3 className="font-black text-slate-900 dark:text-white">{t('Platform fee on project profit')}</h3>
          <p className="text-xs text-slate-500">{t('The PDP sends all of a period\'s income to the Settlement Officer, who pays the costs back, takes this fee from the net profit, and shares the rest with the investors, their beneficiaries, the asset owner and the PDP. No profit, no fee. It is shown in the terms and conditions.')}</p>
        </div>
      </div>
      <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400">{fee === null ? '…' : `${fee}%`}<span className="ml-2 text-xs font-bold text-slate-500">{t('of the net profit to share')}</span></p>
      {canEdit ? (
        <form onSubmit={save} className="flex flex-wrap items-end gap-2">
          <label className="text-[11px] font-bold text-slate-500">{t('New fee (%)')}
            <input type="number" min={0} max={20} step={0.01} value={draft} onChange={(event) => setDraft(event.target.value)} className="mt-1 block w-32 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" />
          </label>
          <button type="submit" disabled={busy || draft === '' || Number(draft) === fee} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer">{busy ? t('Saving...') : t('Save')}</button>
        </form>
      ) : <p className="text-[11px] text-slate-500">{t('Only a Super Admin can change it.')}</p>}
      {message && <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">{message}</p>}
      {error && <p role="alert" className="text-xs font-bold text-rose-600 dark:text-rose-400">{error}</p>}
    </section>
  );
};
