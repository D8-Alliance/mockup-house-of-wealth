import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, MapPin, RefreshCw, Upload, X } from 'lucide-react';
import { apiClient, apiErrorMessage, KycAddressChange } from '../services/apiClient';
import { formatDateTime } from '../utils/platformTime';
import { useT } from '../mobile/i18n';

const inputClass = 'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white';

/**
 * For a verified user (KYC APPROVED): ask for a new residential address with a recent proof of address. The
 * verification stays valid meanwhile; the address changes only when a KYC officer approves the request.
 */
export const AddressChangeCard: React.FC<{ currentAddress: string }> = ({ currentAddress }) => {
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
  // The latest decision, shown until the user sends another request.
  const latest = requests?.[0];
  const lastDecision = latest && (latest.status === 'APPROVED' || latest.status === 'REJECTED') ? latest : undefined;

  const send = async () => {
    if (!proof) { setError(t('Attach a proof of address.')); return; }
    setBusy(true); setError(t('')); setNotice(t(''));
    try {
      await apiClient.requestAddressChange(address, proof);
      setOpen(false); setAddress(''); setProof(null);
      setNotice(t('Sent. A KYC officer will check the proof; your address changes once it is approved.'));
      await load();
    } catch (cause) {
      setError(apiErrorMessage(cause, t('The request failed. Please try again.')));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true); setError(t('')); setNotice(t(''));
    try {
      await apiClient.cancelAddressChange(id);
      setNotice(t('Address change cancelled.'));
      await load();
    } catch (cause) {
      setError(apiErrorMessage(cause, t('Could not cancel. Please try again.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2"><MapPin className="w-4 h-4 text-emerald-500" />{t('Moved house?')}</h4>
          <p className="text-[11px] text-slate-500 mt-0.5">{t('Request a new address with a recent proof of address. Your verification stays valid while a KYC officer checks it.')}</p>
        </div>
        {!pending && !open && requests && (
          <button type="button" onClick={() => { setOpen(true); setNotice(t('')); setError(t('')); }} className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold cursor-pointer shrink-0">{t('Change address')}</button>
        )}
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</div>}

      {pending && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-100 space-y-1.5">
          <div className="font-bold flex items-center gap-1.5"><Clock className="w-4 h-4" />{t('Waiting for review since {date}', { date: formatDateTime(pending.createdAt) })}</div>
          <div className="whitespace-pre-line"><span className="font-bold">{t('New address:')}</span> {pending.newAddress}</div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer" onClick={() => void apiClient.downloadMyAddressProof(pending.id).catch((cause) => setError(apiErrorMessage(cause, t('File is unavailable.'))))}>{pending.proofFileName}</button>
            <button type="button" disabled={busy} onClick={() => void cancel(pending.id)} className="font-bold text-rose-600 hover:underline cursor-pointer disabled:opacity-50">{t('Cancel request')}</button>
          </div>
        </div>
      )}

      {!pending && lastDecision && !notice && (
        <div className={`p-3 rounded-xl text-xs flex gap-2 ${lastDecision.status === 'APPROVED' ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200' : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'}`}>
          {lastDecision.status === 'APPROVED' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <div>
            <span className="font-bold">{lastDecision.status === 'APPROVED' ? t('Address change approved') : t('Address change not approved')}</span>
            {lastDecision.reviewedAt && ` (${formatDateTime(lastDecision.reviewedAt)})`}
            {lastDecision.status === 'REJECTED' && lastDecision.reviewComment && <div>{t('Reviewer\'s note:')} {lastDecision.reviewComment}</div>}
          </div>
        </div>
      )}

      {open && !pending && (
        <div className="space-y-3">
          <label className="block space-y-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
            <span>{t('New residential address')}</span>
            <textarea rows={3} className={inputClass} value={address} placeholder={currentAddress} autoComplete="street-address" onChange={(event) => setAddress(event.target.value)} />
          </label>
          <div className="space-y-1.5 text-xs">
            <div className="font-bold text-slate-600 dark:text-slate-300">Proof of address (utility bill or bank statement under 3 months old, showing the new address; JPG, PNG or PDF, max 10 MB)</div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />{proof ? proof.name : t('Choose file')}
              <input type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" onChange={(event) => { setProof(event.target.files?.[0] ?? null); event.target.value = ''; }} />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(t('')); }} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" />{t('Cancel')}</button>
            <button type="button" disabled={busy || address.trim().length < 10 || !proof} onClick={() => void send()} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
              {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}Send for review
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
