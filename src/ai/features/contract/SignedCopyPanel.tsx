import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Upload, XCircle } from 'lucide-react';
import { AgreementDetail, apiClient, apiErrorMessage } from '../../../services/apiClient';
import { formatDateTimeWithZone } from '../../../utils/platformTime';
import { useT } from '../../../mobile/i18n';

const SIDE_LABELS: Record<string, string> = { OWNER: 'asset owner', PDP: 'delivery partner', TENANT: 'tenant' };

/** What the Legal Officer confirms before accepting a signed copy. */
const CHECKS = [
  'Every page is there, and each page shows this agreement number and version',
  'The text is the approved version (nothing added, crossed out or changed by hand)',
  'Every side has signed, with name and designation, and witnessed where the agreement asks for it',
  'The copies uploaded by each side are of the same signed document',
];

/**
 * Signing on paper. Once Legal and Shariah approve, the approved PDF is printed and signed by every side, and each
 * side uploads its scan (without parties, the drafting organisation uploads the one copy). Once every side has, a
 * Legal Officer from outside the parties checks them: accepted, the agreement is executed; rejected, each side uploads again.
 */
export const SignedCopyPanel: React.FC<{ agreement: AgreementDetail; onChanged: () => Promise<void> }> = ({ agreement, onChanged }) => {
  const { t } = useT();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ticked, setTicked] = useState<boolean[]>(CHECKS.map(() => false));
  const [note, setNote] = useState('');
  const copies = agreement.signedCopies ?? [];
  const pendingCopies = copies.filter((copy) => copy.status === 'PENDING');
  const pending = pendingCopies[0];
  const toUpload = agreement.signedCopySidesToUpload ?? [];
  const canUpload = (agreement.partyActions ?? []).some((item) => item.action === 'UPLOAD_SIGNED');
  const version = agreement.latestVersion ?? agreement.versions[0]?.version ?? 1;

  const run = async (call: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    setError('');
    try {
      await call();
      setFile(null);
      setNote('');
      setTicked(CHECKS.map(() => false));
      await onChanged();
    } catch (cause) {
      setError(apiErrorMessage(cause, t(fallback)));
    } finally {
      setBusy(false);
    }
  };
  const open = (copyId: string) => void apiClient.viewSignedAgreementCopy(agreement.id, copyId).catch((cause) => setError(apiErrorMessage(cause, t('The signed copy could not be opened.'))));

  if (agreement.status !== 'APPROVED' && copies.length === 0) return null;

  return (
    <section className="space-y-3 rounded-xl border border-emerald-300 dark:border-emerald-800 p-4 text-xs">
      <h4 className="font-black text-slate-800 dark:text-slate-100">{t('Signing on paper')}</h4>

      {agreement.status === 'APPROVED' && (
        <ol className="list-decimal pl-5 space-y-1 text-slate-600 dark:text-slate-300">
          <li>{t('Open the approved agreement (version {version}): it is saved to your computer and opens in a new tab. Print it. Every page shows the agreement number, version and a reference, so Legal can match the scan to it.', { version })}</li>
          <li>{t('Every side signs it on paper, with witnesses and company stamp where the agreement asks for them.')}</li>
          <li>{t('Each side scans all pages of the signed agreement into one PDF and uploads it here. Both sides see each upload.')}</li>
          <li>{t('Once every side has uploaded, a Legal Officer checks the copies against the approved version. Once accepted, the agreement is executed.')}</li>
        </ol>
      )}
      {agreement.status === 'APPROVED' && (
        <button type="button" onClick={() => void apiClient.openAndDownloadAgreementPdf(agreement.id).catch((cause) => setError(apiErrorMessage(cause, t('The PDF could not be opened.'))))} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/50 px-3 py-1.5 font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"><Download className="w-3.5 h-3.5" />{t('Open and download the agreement to print (version {version})', { version })}</button>
      )}

      {agreement.signingBlocked && agreement.status === 'APPROVED' && <p className="font-semibold text-amber-700 dark:text-amber-300">{agreement.signingBlocked}</p>}

      {canUpload && !agreement.signingBlocked && (
        <div className="space-y-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3">
          <p className="font-bold text-slate-700 dark:text-slate-200">{t('Upload the signed copy')}</p>
          <input type="file" accept="application/pdf,.pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="block text-xs" />
          <p className="text-[11px] text-slate-500">{t('One PDF with every page, up to 20 MB. Upload it only when every side has signed. The other side uploads its own scan of the same signed agreement.')}</p>
          <button type="button" disabled={busy || !file} onClick={() => file && void run(() => apiClient.uploadSignedAgreementCopy(agreement.id, file), 'The signed copy was not uploaded.')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"><Upload className="w-4 h-4" />{busy ? t('Uploading…') : t('Upload the signed copy')}</button>
        </div>
      )}

      {pending && (
        <div className="space-y-2 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 p-3">
          <p className="font-bold text-amber-800 dark:text-amber-300">{toUpload.length ? t('Waiting for the {map} to upload its signed copy', { map: toUpload.map((side) => t(SIDE_LABELS[side] ?? side)).join(` ${t('and')} `) }) : pendingCopies.length > 1 ? t('Signed copies waiting for Legal\'s check') : t('Signed copy waiting for Legal\'s check')}</p>
          {pendingCopies.map((copy) => (
            <div key={copy.id} className="flex flex-wrap items-center gap-x-2">
              <span className="text-slate-600 dark:text-slate-300">{copy.side ? `${t(SIDE_LABELS[copy.side] ?? copy.side).replace(/^./, (c) => c.toUpperCase())}: ` : ''}{t('{file}, version {version}, uploaded by {name} on {time}.', { file: copy.fileName, version: copy.version, name: copy.uploadedByName, time: formatDateTimeWithZone(copy.uploadedAt) })}</span>
              <button type="button" onClick={() => open(copy.id)} className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300 underline cursor-pointer"><ExternalLink className="w-3.5 h-3.5" />{t('Open')}</button>
            </div>
          ))}
          {toUpload.map((side) => <p key={side} className="text-slate-500">{t(SIDE_LABELS[side] ?? side).replace(/^./, (c) => c.toUpperCase())}: {t('not uploaded yet.')}</p>)}

          {agreement.canCheckSignedCopy && (
            <div className="space-y-2 pt-2 border-t border-amber-200 dark:border-amber-800">
              <p className="font-bold text-slate-700 dark:text-slate-200">{t('Your check (Legal Officer)')}</p>
              <p className="text-slate-500">{t('Open each signed copy and compare it with the approved version (Open and download the agreement, above) and with each other. Tick each point to accept.')}</p>
              {CHECKS.map((label, index) => (
                <label key={label} className="flex items-start gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={ticked[index]} onChange={(event) => setTicked((current) => current.map((value, at) => (at === index ? event.target.checked : value)))} className="mt-0.5" />
                  {label}
                </label>
              ))}
              <textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder={t('Note for the record (required to reject: say what is wrong)')} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm" />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy || ticked.some((value) => !value)} onClick={() => { if (window.confirm(t('Accept the signed copies? The agreement becomes executed and cannot be changed afterwards.'))) void run(() => apiClient.decideSignedAgreementCopy(agreement.id, pending.id, { decision: 'ACCEPT', confirmed: true, note: note.trim() || undefined }), 'The decision was not saved.'); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"><CheckCircle2 className="w-4 h-4" />{t('Accept: agreement executed')}</button>
                <button type="button" disabled={busy || !note.trim()} onClick={() => void run(() => apiClient.decideSignedAgreementCopy(agreement.id, pending.id, { decision: 'REJECT', note: note.trim() }), 'The decision was not saved.')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300 font-bold cursor-pointer disabled:opacity-60"><XCircle className="w-4 h-4" />{t('Reject: every side uploads again')}</button>
              </div>
            </div>
          )}
          {!agreement.canCheckSignedCopy && <p className="text-[11px] text-slate-500">{toUpload.length ? t('Legal checks the copies once every side has uploaded its own.') : t('A Legal Officer from outside both sides checks them. You are notified of the result.')}</p>}
        </div>
      )}

      {copies.filter((copy) => copy.status !== 'PENDING').map((copy) => (
        <div key={copy.id} className={`rounded-xl p-3 ${copy.status === 'ACCEPTED' ? 'bg-emerald-50 dark:bg-emerald-950/20' : 'bg-rose-50 dark:bg-rose-950/20'}`}>
          <p className={`font-bold ${copy.status === 'ACCEPTED' ? 'text-emerald-800 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
            {copy.status === 'ACCEPTED' ? 'Accepted' : 'Rejected'} by {copy.reviewedByName ?? 'Legal'}{copy.reviewedAt ? ` on ${formatDateTimeWithZone(copy.reviewedAt)}` : ''}
          </p>
          <p className="text-slate-600 dark:text-slate-300">{t('{fileName}, uploaded by {uploadedByName} on {formatDateTimeWithZone}.', { fileName: copy.fileName, uploadedByName: copy.uploadedByName, formatDateTimeWithZone: formatDateTimeWithZone(copy.uploadedAt) })}</p>
          {copy.reviewNote && <p className="italic text-slate-600 dark:text-slate-300">“{copy.reviewNote}”</p>}
          <button type="button" onClick={() => open(copy.id)} className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-300 underline cursor-pointer"><ExternalLink className="w-3.5 h-3.5" />{t('Open')}</button>
        </div>
      ))}

      {error && <p className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-semibold"><AlertTriangle className="w-4 h-4 shrink-0" />{error}</p>}
    </section>
  );
};
