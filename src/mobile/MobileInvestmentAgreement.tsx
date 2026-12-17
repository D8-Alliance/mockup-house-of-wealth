import React, { useState } from 'react';
import { FileSignature, Upload } from 'lucide-react';
import { apiClient, BackendInvestmentOrder } from '../services/apiClient';
import { useT } from './i18n';

const STATUS: Record<string, { label: string; className: string }> = {
  TO_UPLOAD: { label: 'Signed agreement: not uploaded yet', className: 'text-amber-700 dark:text-amber-300' },
  WITH_LEGAL: { label: 'Signed agreement: with Legal to check', className: 'text-blue-700 dark:text-blue-300' },
  REJECTED: { label: 'Signed agreement: not accepted, upload again', className: 'text-rose-600' },
  ACCEPTED: { label: 'Signed agreement: accepted by Legal', className: 'text-emerald-700 dark:text-emerald-300' },
  COVERED: { label: 'Covered by your signed agreement for this pool', className: 'text-emerald-700 dark:text-emerald-300' },
  COVERED_PENDING: { label: 'Covered by your agreement for this pool once Legal accepts it', className: 'text-blue-700 dark:text-blue-300' },
};

/**
 * The investment agreement for one order, on the phone: open the PDF to print, sign it on paper before a witness,
 * then choose the scan and upload it. The file can be changed until Upload is pressed. Finance confirms the payment
 * only after Legal has accepted the signed copy.
 */
export const MobileInvestmentAgreement: React.FC<{ order: BackendInvestmentOrder; onChanged: () => void }> = ({ order, onChanged }) => {
  const { t } = useT();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A just-placed order comes back without its status: it needs the agreement uploaded.
  const status = order.agreementStatus ?? (order.agreementRequired ? 'TO_UPLOAD' : undefined);
  if (!status || status === 'NOT_REQUIRED' || order.status === 'CANCELLED') return null;
  const canUpload = order.status === 'PENDING' && (status === 'TO_UPLOAD' || status === 'REJECTED');
  const shown = STATUS[status];

  const open = async () => {
    setError('');
    try { await apiClient.openInvestmentAgreement(order.id); } catch (cause) { setError(cause instanceof Error ? cause.message : t('The agreement could not be opened.')); }
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.uploadInvestmentAgreement(order.id, file);
      setFile(null);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('The signed agreement was not uploaded.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 text-xs">
      <p className={`font-black flex items-center gap-1.5 ${shown?.className ?? ''}`}><FileSignature className="w-4 h-4 shrink-0" />{t(shown?.label ?? status)}</p>
      {canUpload && <p className="text-slate-600 dark:text-slate-300">{t('Open the investment agreement, print it, sign every page marked for you before a witness, then scan all pages into one PDF and upload it. Legal checks it before Finance confirms your transfer.')}</p>}
      {status === 'REJECTED' && order.agreementNote && <p className="text-rose-600">{t('Legal: {note}', { note: order.agreementNote })}</p>}
      {status === 'COVERED' && <p className="text-slate-600 dark:text-slate-300">{t('The agreement you signed with order {order} covers further investments in this pool on the same terms. Nothing to sign: Finance confirms your transfer.', { order: order.agreementCoveredBy ?? '' })}</p>}
      {status === 'COVERED_PENDING' && <p className="text-slate-600 dark:text-slate-300">{t('Sign and upload the agreement on order {order}; it covers this investment too. Nothing to upload here.', { order: order.agreementCoveredBy ?? '' })}</p>}
      {status !== 'COVERED' && status !== 'COVERED_PENDING' && <button type="button" onClick={() => void open()} className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 font-bold">{t('Open investment agreement (PDF)')}</button>}
      {canUpload && (
        <div className="space-y-2">
          <label className="block">
            <span className="block mb-1 font-bold">{t('Signed agreement (PDF)')}</span>
            <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(''); }} className="block w-full text-xs" />
          </label>
          {file && <p className="text-slate-500">{t('Chosen: {name}. Choose again to change it.', { name: file.name })}</p>}
          <button type="button" disabled={!file || busy} onClick={() => void upload()} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-black flex items-center justify-center gap-1.5 disabled:opacity-50">
            <Upload className="w-4 h-4" />{busy ? t('Uploading...') : t('Upload signed agreement')}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-rose-600 font-bold">{error}</p>}
    </div>
  );
};
