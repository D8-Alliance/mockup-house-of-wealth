import React, { useRef, useState } from 'react';
import { AlertTriangle, FileText, Pencil, Trash2, Upload, X } from 'lucide-react';
import { apiClient, apiErrorMessage, AssetDocumentType, RegisteredAsset } from '../services/apiClient';
import { AssetStructuringPanel } from './AssetStructuringPanel';
import { ASSET_EDITABLE, ASSET_STATUS, ASSET_TYPE_LABELS, ASSET_USE_LABELS, documentChecklist, documentHint, documentLabel, formatMoney } from './assetLabels';
import { AssetCheckResults, AssetDocumentChecklist, AssetLocationAndTitle, SitePhotoCapture } from './AssetVerificationParts';
import { AssetListingPanel } from '../asset-partnerships/AssetListingPanel';
import { useT } from '../mobile/i18n';

interface AssetDetailModalProps {
  asset: RegisteredAsset;
  /** Owner of the asset's organisation (Asset Owner / Asset Manager). */
  canEdit: boolean;
  /** Country Admin, Legal Officer or Super Admin. */
  canReview: boolean;
  onChanged: (asset: RegisteredAsset) => void;
  onEdit: () => void;
  onClose: () => void;
  /** Opens the AI Wealth Engine, for drafting an agreement from the asset. */
  onOpenAgreement?: () => void;
}

const DECLARATIONS = [
  { key: 'ownership', text: 'I or my organisation own this asset, as the proof of ownership shows.' },
  { key: 'halalUse', text: 'The asset is not used for activities that are not Shariah-compliant (for example alcohol, gambling or interest-based lending).' },
  { key: 'accuracy', text: 'The details and documents are true and complete. I understand false information may lead to rejection and legal action.' },
] as const;

export const AssetDetailModal: React.FC<AssetDetailModalProps> = ({ asset, canEdit, canReview, onChanged, onEdit, onClose, onOpenAgreement }) => {
  const { t } = useT();
  const [documentType, setDocumentType] = useState<AssetDocumentType>('OWNERSHIP');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const editable = canEdit && ASSET_EDITABLE.has(asset.status);
  const checklist = documentChecklist(asset.assetType, asset.details);
  const missingRequired = checklist.filter((item) => item.required && !asset.documents.some((document) => document.documentType === item.type));
  // Upload choices: this type's checklist, then the general kinds not already in it.
  const uploadTypes = [...checklist.map((item) => item.type), ...(['INSURANCE', 'PHOTO', 'OTHER'] as AssetDocumentType[]).filter((type) => !checklist.some((item) => item.type === type))];
  const allConfirmed = DECLARATIONS.every((item) => confirmed[item.key]);

  const run = async (action: () => Promise<RegisteredAsset>) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await action());
    } catch (cause) {
      setError(apiErrorMessage(cause, t('The change was not saved.')));
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File | undefined) => {
    if (file) void run(() => apiClient.uploadAssetDocument(asset.id, documentType, file));
    if (fileRef.current) fileRef.current.value = '';
  };

  const status = ASSET_STATUS[asset.status];
  const row = (label: string, value: React.ReactNode) => (
    <div><dt className="text-slate-400 font-bold">{label}</dt><dd className="text-slate-800 dark:text-slate-100 wrap-break-word">{value || '-'}</dd></div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()} className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl">
        <div className="flex justify-between items-start gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-black text-slate-900 dark:text-white">{asset.name}</h2>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${status.className}`}>{t(status.label)}</span>
            </div>
            <p className="text-xs text-slate-500 font-mono">{asset.id}{asset.organisationName ? ` · ${asset.organisationName}` : ''}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* A draft (or one sent back for changes) can still be edited while its documents are added. */}
            {editable && <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-500/10 cursor-pointer"><Pencil className="w-3.5 h-3.5" />{t('Edit details')}</button>}
            <button type="button" onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer" title={t('Close')}><X className="w-5 h-5" /></button>
          </div>
        </div>

        {asset.reviewNote && (asset.status === 'CHANGES_REQUESTED' || asset.status === 'REJECTED' || asset.status === 'VERIFIED') && (
          <div className={`p-3 rounded-xl text-xs ${asset.status === 'VERIFIED' ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
            <strong>{t('Reviewer\'s note:')}</strong> {asset.reviewNote}
          </div>
        )}

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {row(t('Type'), t(ASSET_TYPE_LABELS[asset.assetType]))}
          {row(t('Estimated value'), formatMoney(asset.estimatedValue, asset.currency))}
          {row(t('Location'), asset.location)}
          {row(t('Title / registration'), asset.titleReference)}
          {row(t('Valuation'), [asset.valuationDate?.slice(0, 10), asset.valuerName].filter(Boolean).join(' · '))}
          {row(t('Intended contract'), t(ASSET_USE_LABELS[asset.intendedUse ?? 'UNDECIDED']))}
          {row(t('Charged or pledged'), asset.isEncumbered ? `${t('Yes')}${asset.encumbranceNote ? `: ${asset.encumbranceNote}` : ''}` : t('No'))}
          <div className="sm:col-span-2">{row(t('Description'), asset.description)}</div>
        </dl>

        <AssetLocationAndTitle asset={asset} />

        <section className="space-y-2">
          <h3 className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase">{t('Documents')}</h3>
          <AssetDocumentChecklist asset={asset} />
          {asset.documents.map((document) => {
            const flags = document.integrity?.flags ?? [];
            return (
              <div key={document.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                <div className="flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-slate-100">{t(documentLabel(document.documentType, asset.assetType))}</div>
                      <div className="text-slate-400 truncate">{document.fileName} · {Math.ceil(document.fileSize / 1024)} KB{document.metadata?.latitude !== undefined ? ` · ${t('taken at')} ${document.metadata.latitude.toFixed(5)}, ${document.metadata.longitude?.toFixed(5)}` : ''}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => void apiClient.downloadAssetDocument(asset.id, document.id).catch((cause) => setError(apiErrorMessage(cause, t('File is unavailable.'))))} className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 font-bold cursor-pointer">{t('Open')}</button>
                    {editable && <button type="button" title={t('Remove')} disabled={busy} onClick={() => void run(() => apiClient.removeAssetDocument(asset.id, document.id))} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>}
                  </div>
                </div>
                {canReview && flags.length > 0 && (
                  <ul className="space-y-0.5">{flags.map((flag) => <li key={flag.code} className="flex items-start gap-1 text-amber-700 dark:text-amber-300"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />{flag.message}</li>)}</ul>
                )}
              </div>
            );
          })}
          {editable && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-dashed border-slate-300 dark:border-slate-600 space-y-2">
              <div className="flex flex-wrap gap-2 items-center">
                <select aria-label={t('Document type')} value={documentType} onChange={(e) => setDocumentType(e.target.value as AssetDocumentType)} className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs cursor-pointer">
                  {uploadTypes.map((type) => <option key={type} value={type}>{t(documentLabel(type, asset.assetType))}</option>)}
                </select>
                <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
                <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"><Upload className="w-3.5 h-3.5" />{t('Upload PDF, JPG or PNG')}</button>
                <SitePhotoCapture asset={asset} onUploaded={onChanged} />
              </div>
              <p className="text-[11px] text-slate-500">{t(documentHint(documentType, asset.assetType))} {t('Up to 15 MB. The system reads PDFs (including scans) and clear photos.')}</p>
            </div>
          )}
        </section>

        <AssetCheckResults asset={asset} canReview={canReview} onChanged={onChanged} />

        {canEdit && asset.status === 'VERIFIED' && <AssetListingPanel asset={asset} onChanged={onChanged} />}

        {asset.status !== 'WITHDRAWN' && asset.status !== 'REJECTED' && <AssetStructuringPanel asset={asset} canAct={canEdit} onOpenAgreement={onOpenAgreement} />}

        {editable && (
          <section className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-700">
            <h3 className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase">{t('Submit for verification')}</h3>
            {DECLARATIONS.map((item) => (
              <label key={item.key} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input type="checkbox" checked={Boolean(confirmed[item.key])} onChange={(e) => setConfirmed((current) => ({ ...current, [item.key]: e.target.checked }))} className="mt-0.5 accent-emerald-600" />
                <span>{t(item.text)}</span>
              </label>
            ))}
            {missingRequired.length > 0 && <p className="text-[11px] font-bold text-amber-600">{t('Upload first:')} {missingRequired.map((item) => t(documentLabel(item.type, asset.assetType))).join(', ')}.</p>}
            <p className="text-[11px] text-slate-500">On submitting, the system reads the documents and compares them with what you entered; a reviewer then decides.</p>
            <div className="flex justify-end">
              <button type="button" disabled={busy || !allConfirmed || missingRequired.length > 0} onClick={() => void run(() => apiClient.submitAsset(asset.id))} className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer disabled:opacity-50">{t('Submit for verification')}</button>
            </div>
          </section>
        )}

        {canReview && asset.status === 'SUBMITTED' && (
          <section className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-700">
            <h3 className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase">{t('Your decision')}</h3>
            <p className="text-[11px] text-slate-500">{t('Check the proof of ownership against the owner\'s organisation and the title reference, and whether a charge is declared, before verifying.')}</p>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Reason for the decision (required, shown to the owner)')} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={busy || note.trim().length < 5} onClick={() => void run(() => apiClient.reviewAsset(asset.id, 'REJECTED', note))} className="px-4 py-2 rounded-xl border border-rose-300 text-rose-600 text-xs font-bold cursor-pointer disabled:opacity-50">{t('Reject')}</button>
              <button type="button" disabled={busy || note.trim().length < 5} onClick={() => void run(() => apiClient.reviewAsset(asset.id, 'CHANGES_REQUESTED', note))} className="px-4 py-2 rounded-xl border border-amber-300 text-amber-700 text-xs font-bold cursor-pointer disabled:opacity-50">{t('Request changes')}</button>
              <button type="button" disabled={busy || note.trim().length < 5} onClick={() => void run(() => apiClient.reviewAsset(asset.id, 'VERIFIED', note))} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50">{t('Verify')}</button>
            </div>
          </section>
        )}

        {canEdit && asset.status !== 'VERIFIED' && asset.status !== 'WITHDRAWN' && (
          <div className="flex justify-start">
            <button type="button" disabled={busy} onClick={() => { if (confirm(t('Withdraw this asset? It will no longer be reviewed or offered.'))) void run(() => apiClient.withdrawAsset(asset.id)); }} className="text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer">{t('Withdraw asset')}</button>
          </div>
        )}

        {canEdit && asset.status === 'VERIFIED' && (
          <section className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
            <p className="text-xs font-black text-slate-800 dark:text-slate-100">{t('Change or withdraw this verified asset')}</p>
            <p className="text-[11px] text-slate-500">{t('To change its value or details (for example after a new valuation), reopen it: it goes back to draft and is reviewed again before it can be offered. Neither is possible while a partnership or lease relies on the asset.')}</p>
            <textarea rows={2} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} placeholder={t('Reason (required, kept in the audit log), e.g. New valuation report dated 1 Nov 2026')} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={busy || changeReason.trim().length < 5} onClick={() => { if (confirm(t('Withdraw this verified asset? It can no longer be offered to projects or leased.'))) void run(() => apiClient.withdrawAsset(asset.id, changeReason.trim())); }} className="px-4 py-2 rounded-xl border border-rose-300 text-rose-600 text-xs font-bold cursor-pointer disabled:opacity-50">{t('Withdraw')}</button>
              <button type="button" disabled={busy || changeReason.trim().length < 5} onClick={() => void run(() => apiClient.reopenAsset(asset.id, changeReason.trim()))} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50">{t('Reopen to change')}</button>
            </div>
          </section>
        )}

        {error && <p className="p-3 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold">{error}</p>}
      </div>
    </div>
  );
};
