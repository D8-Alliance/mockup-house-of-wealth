import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, FileUp, MapPin } from 'lucide-react';
import { apiClient, apiErrorMessage, KycAddressChange } from '../../services/apiClient';
import { formatDateTime } from '../../utils/platformTime';
import { shrinkPhoto } from '../shrinkPhoto';
import { useT } from '../i18n';

const input = 'mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-3 text-base text-slate-900 dark:text-white';

/**
 * Mini-app, verified users: current address and a request for a new one with a proof of address. The address
 * changes only when a KYC officer approves; the verification stays valid meanwhile.
 */
export const MobileAddressChange: React.FC<{ currentAddress: string }> = ({ currentAddress }) => {
  const { t } = useT();
  const [requests, setRequests] = useState<KycAddressChange[] | null>(null);
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () => apiClient.getMyAddressChanges().then(setRequests).catch(() => setRequests([]));
  useEffect(() => { void load(); }, []);

  const pending = requests?.find((request) => request.status === 'PENDING');
  const latest = requests?.[0];
  const lastDecision = latest && (latest.status === 'APPROVED' || latest.status === 'REJECTED') ? latest : undefined;

  const act = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await action();
      setNotice(success);
      await load();
      return true;
    } catch (cause) {
      setError(apiErrorMessage(cause, t('The request failed. Please try again.')));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!proof) return;
    // Photos of a bill are shrunk like the other KYC documents; a PDF is sent as it is.
    const ok = await act(async () => apiClient.requestAddressChange(address, await shrinkPhoto(proof)), t('Sent. A KYC officer will check the proof; your address changes once it is approved.'));
    if (ok) { setOpen(false); setAddress(''); setProof(null); }
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
      <div>
        <p className="text-sm font-black flex items-center gap-2"><MapPin className="w-4 h-4 text-emerald-600" />{t('Residential address')}</p>
        <p className="mt-1 text-sm whitespace-pre-line text-slate-700 dark:text-slate-200">{currentAddress || '—'}</p>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-500/10 p-3 text-xs font-bold text-rose-700 dark:text-rose-300">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-3 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" />{notice}</p>}

      {pending && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3 text-xs text-amber-900 dark:text-amber-100 space-y-1.5">
          <p className="font-bold flex items-center gap-1.5"><Clock className="w-4 h-4" />{t('Waiting for review since {date}', { date: formatDateTime(pending.createdAt) })}</p>
          <p className="whitespace-pre-line"><span className="font-bold">{t('New address:')}</span> {pending.newAddress}</p>
          <button type="button" disabled={busy} onClick={() => void act(() => apiClient.cancelAddressChange(pending.id), t('Address change cancelled.'))} className="font-bold text-rose-600 disabled:opacity-50">{t('Cancel request')}</button>
        </div>
      )}

      {!pending && lastDecision && !notice && (
        <p className={`rounded-xl p-3 text-xs flex gap-2 ${lastDecision.status === 'APPROVED' ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' : 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200'}`}>
          {lastDecision.status === 'APPROVED' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>
            <span className="font-bold">{lastDecision.status === 'APPROVED' ? t('Address change approved') : t('Address change not approved')}</span>
            {lastDecision.status === 'REJECTED' && lastDecision.reviewComment && <> {t('Reviewer:')} {lastDecision.reviewComment}</>}
          </span>
        </p>
      )}

      {!pending && !open && requests && (
        <button type="button" onClick={() => { setOpen(true); setNotice(''); setError(''); }} className="w-full py-3 rounded-2xl bg-emerald-600 text-white text-sm font-black">{t('Moved house? Change address')}</button>
      )}

      {open && !pending && (
        <div className="space-y-3">
          <label className="block text-xs font-bold text-slate-500">{t('New residential address')}
            <textarea rows={3} className={input} autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} />
          </label>
          <div className="space-y-1.5">
            <p className="text-xs text-slate-500">{t('Proof of address: a utility bill or bank statement under 3 months old showing the new address.')}</p>
            <label className="flex items-center justify-center gap-2 w-full py-3 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-600 text-sm font-bold text-slate-700 dark:text-slate-200">
              <FileUp className="w-4 h-4" />{proof ? proof.name : t('Choose file')}
              <input type="file" accept=".jpg,.jpeg,.png,.pdf,image/*,application/pdf" className="hidden" onChange={(event) => { setProof(event.target.files?.[0] ?? null); event.target.value = ''; }} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(''); }} className="py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-sm font-bold">{t('Cancel')}</button>
            <button type="button" disabled={busy || address.trim().length < 10 || !proof} onClick={() => void send()} className="py-3 rounded-2xl bg-emerald-600 text-white text-sm font-black disabled:opacity-50">{busy ? t('Sending...') : t('Send for review')}</button>
          </div>
        </div>
      )}
    </section>
  );
};
