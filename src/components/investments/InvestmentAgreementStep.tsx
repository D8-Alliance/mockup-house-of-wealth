import React, { useState } from 'react';
import { FileSignature, Upload } from 'lucide-react';
import { apiClient, BackendInvestmentOrder } from '../../services/apiClient';

const STATUS: Record<string, { label: string; className: string }> = {
  TO_UPLOAD: { label: 'Signed agreement: not uploaded yet', className: 'text-amber-700 dark:text-amber-300' },
  WITH_LEGAL: { label: 'Signed agreement: with Legal to check', className: 'text-blue-700 dark:text-blue-300' },
  REJECTED: { label: 'Signed agreement: not accepted, upload again', className: 'text-rose-600' },
  ACCEPTED: { label: 'Signed agreement: accepted by Legal', className: 'text-emerald-700 dark:text-emerald-300' },
};

/**
 * The investor's investment agreement for one order: open it, print and sign it before a witness, and upload the
 * scan. Finance confirms the payment only after a Legal Officer has accepted the signed copy.
 */
export const InvestmentAgreementStep: React.FC<{ order: BackendInvestmentOrder; onChanged: () => void }> = ({ order, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A just-placed order comes back without its status: it needs the agreement uploaded.
  const status = order.agreementStatus ?? (order.agreementRequired ? 'TO_UPLOAD' : undefined);
  if (!status || status === 'NOT_REQUIRED') return null;
  const canUpload = order.status === 'PENDING' && (status === 'TO_UPLOAD' || status === 'REJECTED');

  const open = async () => {
    setError('');
    try { await apiClient.openInvestmentAgreement(order.id); } catch (cause) { setError(cause instanceof Error ? cause.message : 'The agreement could not be opened.'); }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.uploadInvestmentAgreement(order.id, file);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The signed agreement was not uploaded.');
    } finally {
      setBusy(false);
    }
  };

  const shown = STATUS[status];
  return (
    <div className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 space-y-2 text-slate-700 dark:text-slate-200">
      <p className={`font-bold flex items-center gap-1 ${shown?.className ?? ''}`}><FileSignature className="w-4 h-4" />{shown?.label ?? status}</p>
      {canUpload && <p>Open the investment agreement, print it, sign every page marked for you before a witness, then scan all pages into one PDF and upload it. Legal checks it before Finance confirms your transfer.</p>}
      {status === 'REJECTED' && order.agreementNote && <p className="text-rose-600">Legal: {order.agreementNote}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void open()} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-bold cursor-pointer">Open investment agreement (PDF)</button>
        {canUpload && (
          <label className={`inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-black text-white ${busy ? 'opacity-50' : 'cursor-pointer'}`}>
            <Upload className="w-3.5 h-3.5" />{busy ? 'Uploading…' : 'Upload signed agreement (PDF)'}
            <input type="file" accept="application/pdf" className="hidden" disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} />
          </label>
        )}
      </div>
      {error && <p className="text-rose-600 font-bold">{error}</p>}
    </div>
  );
};
