import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileSignature, RefreshCw, X } from 'lucide-react';
import { SignedCopyPanel } from './SignedCopyPanel';
import { AgreementAction, AgreementDetail, AgreementStatus, AgreementSummary, apiClient, apiErrorMessage } from '../../../services/apiClient';
import { takeAgreementRecord } from '../../aiEngineNavigation';
import { AgreementChecksPanel } from './AgreementChecksPanel';
import { agreementOverrideGrounds, overrideReasonMissing } from './agreementOverride';
import { SignedAgreementPanel } from './SignedAgreementPanel';
import { useRBAC } from '../../../rbac/RBACContext';
import { formatDateTime, formatDateTimeWithZone } from '../../../utils/platformTime';
import { useT } from '../../../mobile/i18n';

const STATUS_LABELS: Record<AgreementStatus, string> = {
  DRAFT: 'Draft',
  LEGAL_REVIEW: 'Legal review',
  SHARIAH_REVIEW: 'Shariah review',
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes requested',
  EXECUTION: 'Executed',
};

/** Events that are not a status change: drafting, revising, agreeing and signing by the parties. */
type Tr = (text: string, vars?: Record<string, string | number>) => string;
const EVENT_LABELS: Record<string, (version: number | undefined, t: Tr) => string> = {
  DRAFT_CREATED: (_version, t) => t('Drafted (version 1)'),
  REVISED: (version, t) => t('Version {version} drafted', { version: version ?? '' }),
  PARTY_CONSENTED: (version, t) => t('Agreed to version {version}', { version: version ?? '' }),
  PARTY_SIGNED: (_version, t) => t('Signed'),
  SIGNED_COPY_UPLOADED: (_version, t) => t('Signed copy uploaded'),
  SIGNED_COPY_ACCEPTED: (_version, t) => t('Signed copy accepted by Legal'),
  SIGNED_COPY_REJECTED: (_version, t) => t('Signed copy rejected by Legal'),
};

const STATUS_STYLES: Record<AgreementStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  LEGAL_REVIEW: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  SHARIAH_REVIEW: 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  CHANGES_REQUESTED: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  EXECUTION: 'bg-emerald-600 text-white',
};

// The normal path; CHANGES_REQUESTED sends the agreement back to the drafter between steps.
const STEPS: AgreementStatus[] = ['DRAFT', 'LEGAL_REVIEW', 'SHARIAH_REVIEW', 'APPROVED', 'EXECUTION'];
/** In the steps, an approved agreement is being signed on paper. */
const STEP_LABELS: Partial<Record<AgreementStatus, string>> = { APPROVED: 'Signing' };

const ACTION_STYLES: Record<AgreementAction, string> = {
  LEGAL_REVIEW: 'bg-blue-600 hover:bg-blue-700 text-white',
  SHARIAH_REVIEW: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  APPROVED: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  EXECUTION: 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900',
  CHANGES_REQUESTED: 'border border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-950/30',
};

/** The sides of an agreement: an asset partnership has a delivery partner, a direct lease a tenant. */
const PARTY_ROLE_LABELS: Record<string, string> = { OWNER: 'Asset owner', PDP: 'Delivery partner', TENANT: 'Tenant' };

const StatusChip: React.FC<{ status: AgreementStatus }> = ({ status }) => {
  const { t } = useT();
  return <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS_STYLES[status] ?? STATUS_STYLES.DRAFT}`}>{t(STATUS_LABELS[status] ?? status)}</span>;
};

/**
 * Drafting organisations submit and execute; Legal Officers and Shariah reviewers of the country
 * decide. The server decides who may do what (agreement-review-rules.ts) and sends the allowed
 * actions with each agreement, so this panel only shows buttons the person can actually use.
 */
export const AgreementReviewPanel: React.FC = () => {
  const { t } = useT();
  const [items, setItems] = useState<AgreementSummary[]>([]);
  const [filter, setFilter] = useState<'mine' | 'all'>('mine');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<AgreementDetail | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState<AgreementAction | null>(null);
  const [actionError, setActionError] = useState('');
  // Approving against the text checks, the AI scan or one's own note needs a reason, kept with the decision.
  const [aiRunId, setAiRunId] = useState<string | null>(null);
  const [signals, setSignals] = useState<{ failed: string[]; highGaps: number }>({ failed: [], highGaps: 0 });
  const [overrideReason, setOverrideReason] = useState('');
  const { tenantContext } = useRBAC();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await apiClient.listAgreements());
    } catch (cause) {
      setError(apiErrorMessage(cause, t('Unable to load agreements.')));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const open = async (id: string) => {
    setActionError('');
    setNote('');
    try {
      setSelected(await apiClient.getAgreement(id));
    } catch (cause) {
      setError(apiErrorMessage(cause, t('Unable to open the agreement.')));
    }
  };

  // A partnership page may ask for one agreement to be opened straight away.
  useEffect(() => {
    const id = takeAgreementRecord();
    if (id) void open(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Agreeing to the latest version for the viewer's side. Signing is on paper (SignedCopyPanel). */
  const consent = async () => {
    if (!selected) return;
    setSaving('LEGAL_REVIEW');
    setActionError('');
    try {
      await apiClient.agreementPartyAction(selected.id, { action: 'CONSENT' });
      await Promise.all([load(), open(selected.id)]);
    } catch (cause) {
      setActionError(apiErrorMessage(cause, t('Your agreement was not saved.')));
    } finally {
      setSaving(null);
    }
  };

  const decide = async (action: AgreementAction) => {
    if (!selected) return;
    if (action === 'CHANGES_REQUESTED' && !note.trim()) {
      setActionError(t('Write what must change before requesting changes.'));
      return;
    }
    setSaving(action);
    setActionError('');
    try {
      const approving = action === 'SHARIAH_REVIEW' || action === 'APPROVED';
      await apiClient.reviewAgreement(selected.id, { reviewStatus: action, note: note.trim() || undefined, ...(aiRunId ? { aiRunId } : {}), ...(approving && overrideGrounds.length ? { overrideReason: overrideReason.trim() } : {}) });
      setNote('');
      setAiRunId(null);
      setOverrideReason('');
      await Promise.all([load(), open(selected.id)]);
    } catch (cause) {
      setActionError(apiErrorMessage(cause, t('The decision could not be saved.')));
    } finally {
      setSaving(null);
    }
  };

  const needsMe = (item: AgreementSummary) => item.availableActions.length > 0 || (item.partyActions?.length ?? 0) > 0 || Boolean(item.signedCopyToCheck);
  const visible = filter === 'mine' ? items.filter(needsMe) : items;
  const parties = (selected?.parties ?? []).filter((party) => party.role);
  const latest = selected?.latestVersion ?? selected?.versions[0]?.version ?? 1;
  const myParty = parties.find((party) => party.organisationId === tenantContext.organisationId);
  // A lease's agreement is revised by the owner under Leasing; a partnership's by either side on its page.
  const isLease = parties.some((party) => party.role === 'TENANT');
  // Uploading the paper-signed copy has its own panel; this box is for agreeing to a version.
  const partyActions = (selected?.partyActions ?? []).filter((item) => item.action === 'CONSENT');
  const canApprove = (selected?.availableActions ?? []).some((item) => item.action === 'SHARIAH_REVIEW' || item.action === 'APPROVED');
  const overrideGrounds = agreementOverrideGrounds(canApprove, signals, aiRunId, note);
  const overrideMissing = overrideReasonMissing(overrideGrounds, overrideReason);
  const version = selected?.versions[0];
  const clauseCount = version?.content.approvedClauseIds?.length ?? 0;
  const ruleCount = version?.content.shariahRuleIds?.length ?? 0;
  const stepIndex = selected ? STEPS.indexOf(selected.status === 'CHANGES_REQUESTED' ? 'DRAFT' : selected.status) : -1;

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"><FileSignature className="w-5 h-5" /></div>
          <div>
            <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">{t('Islamic Finance Agreements')}</h3>
            <p className="text-xs text-slate-500">{t('Draft → Legal review → Shariah review → Signing → Executed. Create drafts in AI Wealth Engine → Agreement Generation.')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {([['mine', t('Needs my action')], ['all', t('All I can see')]] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setFilter(value)} className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${filter === value ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
              {label}{value === 'mine' ? ` (${items.filter(needsMe).length})` : ''}
            </button>
          ))}
          <button type="button" onClick={() => void load()} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title={t('Refresh')}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">{error}</div>}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-900/60 font-extrabold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 dark:border-slate-700/60 text-[11px]">
              <th className="py-2.5 px-3">{t('Agreement')}</th>
              <th className="py-2.5 px-3">{t('Asset')}</th>
              <th className="py-2.5 px-3">{t('Type')}</th>
              <th className="py-2.5 px-3">{t('Status')}</th>
              <th className="py-2.5 px-3">{t('Updated')}</th>
              <th className="py-2.5 px-3">{t('Your next step')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <tr key={item.id} onClick={() => void open(item.id)} className={`border-b border-slate-100 dark:border-slate-700/60 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/40 ${selected?.id === item.id ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''}`}>
                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-200">{item.contractNumber}</td>
                <td className="py-2.5 px-3">{item.subject ? <><div className="font-bold text-slate-900 dark:text-white">{item.subject.asset}</div><div className="text-[11px] text-slate-500">{item.subject.context}</div></> : <span className="text-slate-400">—</span>}</td>
                <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{item.title || item.contractType}</td>
                <td className="py-2.5 px-3"><StatusChip status={item.status} /></td>
                <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{formatDateTime(item.updatedAt)}</td>
                <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200">{[...(item.partyActions ?? []), ...item.availableActions].map((action) => action.label).concat(item.signedCopyToCheck ? [t('Check the signed copies')] : []).join(' / ') || (item.signedCopyPending ? ((item.signedCopySidesToUpload ?? []).length ? t('Waiting for the other side to upload its signed copy') : t('Waiting for Legal to check the signed copies')) : '—')}</td>
              </tr>
            ))}
            {!loading && visible.length === 0 && (
              <tr><td colSpan={6} className="py-6 px-3 text-center text-slate-500">{filter === 'mine' ? t('Nothing is waiting for you. Switch to "All I can see" to view other agreements.') : t('No agreements yet. Drafts created in Agreement Generation appear here.')}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-lg font-extrabold text-slate-900 dark:text-white">{t(selected.title)}</h4>
                <StatusChip status={selected.status} />
              </div>
              {(() => { const subject = items.find((item) => item.id === selected.id)?.subject; return subject ? <p className="text-sm font-bold text-slate-700 dark:text-slate-200">{subject.asset} <span className="font-normal text-slate-500">· {subject.context}</span></p> : null; })()}
              <p className="text-xs text-slate-500 font-mono">{selected.contractNumber}</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void apiClient.downloadAgreement(selected.id, 'pdf')} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"><Download className="w-3.5 h-3.5" /> {t('PDF')}</button>
              <button type="button" onClick={() => void apiClient.downloadAgreement(selected.id, 'docx')} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"><Download className="w-3.5 h-3.5" /> {t('Word')}</button>
              <button type="button" onClick={() => void apiClient.downloadAgreementHistory(selected.id)} title={t('Versions, parties, every step and who opened it')} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"><Download className="w-3.5 h-3.5" /> {t('History')}</button>
              <button type="button" onClick={() => setSelected(null)} className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 cursor-pointer" title={t('Close')}><X className="w-4 h-4" /></button>
            </div>
          </div>

          <ol className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            {STEPS.map((step, index) => (
              <li key={step} className={`flex items-center gap-2 ${index <= stepIndex ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400'}`}>
                <span className={`w-5 h-5 rounded-full flex items-center justify-center ${index <= stepIndex ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-700'}`}>{index + 1}</span>
                {t(STEP_LABELS[step] ?? STATUS_LABELS[step])}
                {index < STEPS.length - 1 && <span className="text-slate-300">→</span>}
              </li>
            ))}
          </ol>
          {selected.viewedBy && selected.viewedBy.length > 0 && (
            <p className="text-[11px] text-slate-500">
              <span className="font-bold text-slate-600 dark:text-slate-300">{t('Opened by:')} </span>
              {selected.viewedBy.map((view) => `${view.name}${view.role ? ` (${view.role})` : ''}, ${formatDateTimeWithZone(view.lastViewedAt)}${view.times > 1 ? `, ${view.times}×` : ''}`).join(' · ')}
            </p>
          )}
          {selected.status === 'CHANGES_REQUESTED' && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{isLease ? t('Changes were requested. The owner drafts a new version under Leasing; both sides agree to it, then it is resubmitted for legal review.') : parties.length ? t('Changes were requested. Either side drafts a revision from the partnership page; both agree to it, then it is resubmitted for legal review.') : t('Changes were requested. The drafting organisation resubmits it for legal review.')}</p>}

          {parties.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-slate-500">{t('One agreement for both sides of the {value}, now at version {latest}. Both sides agree to the same version before legal review; once approved, both sign it on paper and each side uploads its signed copy for Legal to check.', { value: isLease ? 'lease' : 'asset partnership', latest })}</p>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                {parties.map((party) => (
                  <div key={party.role} className={`rounded-xl p-3 ${party.signedAt || party.consentedVersion === latest ? 'bg-emerald-50 dark:bg-emerald-950/30' : 'bg-slate-50 dark:bg-slate-900/50'}`}>
                    <div className="text-slate-500 font-bold">{t(PARTY_ROLE_LABELS[party.role ?? ''] ?? party.role)}{party === myParty ? ` ${t('(your side)')}` : ''}</div>
                    <div className="font-extrabold text-slate-900 dark:text-white">{party.displayName}</div>
                    <div className="text-slate-600 dark:text-slate-300">{party.signedAt ? (party.signatureMethod === 'PAPER' ? `Signed on paper; copy accepted by Legal ${formatDateTime(party.signedAt)}` : t('Signed by {signatureName} on {formatDateTime}', { signatureName: party.signatureName, formatDateTime: formatDateTime(party.signedAt) })) : party.consentedVersion === latest ? t('Agreed to version {latest}', { latest }) : party.consentedVersion ? t('Agreed to version {consentedVersion}, not yet to version {latest}', { consentedVersion: party.consentedVersion, latest }) : t('Has not agreed yet')}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <SignedCopyPanel agreement={selected} onChanged={async () => { await Promise.all([load(), open(selected.id)]); }} />
          {partyActions.length > 0 && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 p-4 space-y-2 text-xs">
              {partyActions.some((item) => item.action === 'CONSENT') && (
                <>
                  <p className="text-slate-600 dark:text-slate-300">{t('Read version {latest} below. Agreeing means your side accepts this text. If something must change, {value}.', { latest, value: isLease ? 'ask the owner for a new version under Leasing' : 'draft a revision from the partnership page instead; the other side then agrees to it' })}</p>
                  <button type="button" disabled={saving !== null} onClick={() => void consent()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"><CheckCircle2 className="w-4 h-4" />{saving ? t('Saving…') : t('Agree to version {latest}', { latest })}</button>
                </>
              )}
              {actionError && selected.availableActions.length === 0 && <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-semibold"><AlertTriangle className="w-4 h-4 shrink-0" />{actionError}</div>}
            </div>
          )}

          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 p-3">
              <div className="text-slate-500 font-bold">{t('Compliance check')}</div>
              <div className="font-extrabold text-slate-900 dark:text-white">{selected.complianceReport?.status ?? '—'}</div>
              {(selected.complianceReport?.checks ?? []).filter((check) => !check.pass).map((check) => <div key={check.key} className="text-rose-600 dark:text-rose-300">{t('Missing:')} {t(check.label)}</div>)}
            </div>
            <div className={`rounded-xl p-3 ${clauseCount ? 'bg-slate-50 dark:bg-slate-900/50' : 'bg-amber-50 dark:bg-amber-950/30'}`}>
              <div className="text-slate-500 font-bold">{t('Approved clauses used')}</div>
              <div className="font-extrabold text-slate-900 dark:text-white">{clauseCount}</div>
              {!clauseCount && <div className="text-amber-700 dark:text-amber-300">{t('Legal approval needs at least one.')}</div>}
            </div>
            <div className={`rounded-xl p-3 ${ruleCount ? 'bg-slate-50 dark:bg-slate-900/50' : 'bg-amber-50 dark:bg-amber-950/30'}`}>
              <div className="text-slate-500 font-bold">{t('Shariah rules applied')}</div>
              <div className="font-extrabold text-slate-900 dark:text-white">{ruleCount}</div>
              {!ruleCount && <div className="text-amber-700 dark:text-amber-300">{t('Shariah approval needs at least one.')}</div>}
            </div>
          </div>

          {selected.status === 'EXECUTION' && <SignedAgreementPanel agreementId={selected.id} />}

          {(selected.status === 'APPROVED' || selected.status === 'EXECUTION') ? (
            <p className="text-[11px] text-slate-500">{t('The text of version {latest} is final: it was approved by Legal and Shariah{value}. Checks and the AI scan were used before approval and are kept in the History.', { latest, value: selected.status === 'EXECUTION' ? ' and signed by every side' : '' })}</p>
          ) : <AgreementChecksPanel agreementId={selected.id} version={latest} onUseNote={selected.availableActions.length > 0 ? (text, runId) => { setNote(text); setAiRunId(runId); } : undefined} onSignals={setSignals} />

          }

          {/* The same agreement laid out as the document to be signed; marked DRAFT until Legal and Shariah approve it.
              Once approved, "Signing on paper" has the one button that opens and downloads it to print. */}
          {selected.status !== 'APPROVED' && <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <button type="button" onClick={() => void apiClient.viewAgreementPdf(selected.id).catch((cause) => setError(apiErrorMessage(cause, t('The PDF could not be opened.'))))} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 px-3 py-1.5 font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"><ExternalLink className="w-3.5 h-3.5" />{t('Open as PDF')}</button>
            <span className="text-slate-500">{t('Opens in a new tab to read{value}', { value: selected.status === 'EXECUTION' ? '. The signed copy is below.' : ', marked DRAFT on every page until Legal and Shariah approve it.' })}</span>
          </div>}

          <details className="rounded-xl border border-slate-200 dark:border-slate-700">
            <summary className="px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">{t('Read the agreement text ({value} sections)', { value: version?.content.sections?.length ?? 0 })}</summary>
            <div className="px-4 pb-4 space-y-3 max-h-96 overflow-y-auto text-xs text-slate-700 dark:text-slate-300">
              {(version?.content.sections ?? []).map((section) => (
                <div key={section.number}>
                  <div className="font-extrabold text-slate-900 dark:text-white">{section.number}. {t(section.title)}</div>
                  {section.paragraphs.map((paragraph, index) => <p key={index} className="mt-1">{paragraph}</p>)}
                </div>
              ))}
            </div>
          </details>

          {selected.availableActions.length > 0 ? (
            <div className="space-y-2">
              <label htmlFor="agreement-review-note" className="block text-xs font-bold text-slate-600 dark:text-slate-300">Note for the record {selected.availableActions.some((item) => item.action === 'CHANGES_REQUESTED') && <span className="font-normal text-slate-500">{t('(required when requesting changes)')}</span>}</label>
              <textarea id="agreement-review-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white" placeholder={t('What you checked, or what must change')} />
              {actionError && <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold"><AlertTriangle className="w-4 h-4 shrink-0" />{actionError}</div>}
              {overrideGrounds.length > 0 && (
                <div className="p-3 rounded-xl border border-amber-300 bg-amber-50/60 dark:bg-amber-950/20 text-xs space-y-1.5">
                  <p className="font-bold text-amber-800 dark:text-amber-300">{t('To approve, give your reason: {overrideGrounds}.', { overrideGrounds: overrideGrounds.join('; ') })}</p>
                  <textarea rows={2} maxLength={1000} value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} placeholder={t('Why you approve anyway (recorded with your decision)')} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm" />
                  <p className="text-[10px] text-slate-500">{t('Not needed to request changes.')}</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {selected.availableActions.map((item) => (
                  <button key={item.action} type="button" disabled={saving !== null || ((item.action === 'SHARIAH_REVIEW' || item.action === 'APPROVED') && overrideMissing)} onClick={() => void decide(item.action)} className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60 ${t(ACTION_STYLES[item.action])}`}>
                    {item.action !== 'CHANGES_REQUESTED' && <CheckCircle2 className="w-4 h-4" />}
                    {saving === item.action ? t('Saving…') : item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : partyActions.length > 0 ? null : selected.status === 'EXECUTION' ? (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-bold text-slate-800 dark:text-slate-100">{t('Signed by every side. What happens next')}</p>
              <p>{t('1. Stamp duty: pay it through e-Duti Setem (MyTax) within 30 days of the date of the agreement, as clause on costs and stamp duty says. The platform does not record it yet.')}</p>
              <p>{t('2. Takaful, hand-over of the asset and, where needed, registration of the interest in the land: arranged between the parties for now.')}</p>
              <p>{t('3. Keep the original signed paper copy. The platform keeps the accepted scan with its time-stamp: it proves what was signed and when.')}</p>
            </div>
          ) : (
            <p className="text-xs text-slate-500">{t('No action for you at this stage. Each step is taken by a different person: the drafting organisation submits, a Legal Officer gives the legal decision, a Shariah reviewer gives the Shariah decision, and a Legal Officer checks the copy signed on paper.')}</p>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600 dark:text-slate-300">{t('History')}</div>
            <ul className="space-y-1.5 text-xs">
              {selected.events.map((event) => (
                <li key={event.id} className="flex flex-wrap gap-x-2 text-slate-600 dark:text-slate-300">
                  <span className="text-slate-400 whitespace-nowrap">{formatDateTimeWithZone(event.createdAt)}</span>
                  <span className="font-semibold">{EVENT_LABELS[event.eventType] ? EVENT_LABELS[event.eventType](event.metadata?.version, t) : event.toStatus ? t(STATUS_LABELS[event.toStatus as AgreementStatus] ?? event.toStatus) : event.eventType}</span>
                  <span>by {event.metadata?.byName ?? event.actorId}{event.metadata?.role ? ` (${event.metadata.role})` : ''}</span>
                  {event.metadata?.note && <span className="italic">“{event.metadata.note}”</span>}
                  {event.metadata?.versionHash && <span className="font-mono text-[10px] text-slate-400" title={event.metadata.versionHash}>v{event.metadata.version} · {event.metadata.versionHash.slice(0, 10)}…</span>}
                  {event.metadata?.checks && (event.metadata.checks.fail.length > 0 || event.metadata.checks.warn.length > 0) && <span className="w-full text-[11px] text-slate-500">{t('Checks when decided:')} {event.metadata.checks.fail.length ? <span className="text-rose-600">{t('failed: {list}', { list: event.metadata.checks.fail.join(', ') })}</span> : null}{event.metadata.checks.fail.length && event.metadata.checks.warn.length ? '; ' : ''}{event.metadata.checks.warn.length ? <span className="text-amber-700">{t('to confirm: {list}', { list: event.metadata.checks.warn.join(', ') })}</span> : null}</span>}
                  {event.metadata?.aiAssisted && <span className="w-full text-[11px] text-purple-700 dark:text-purple-300">{t('Note drafted with the AI gap scan, then confirmed by the reviewer.')}</span>}
                  {event.metadata?.override && <span className="w-full text-[11px] text-amber-800 dark:text-amber-300"><strong>{t('Approved despite:')}</strong> {event.metadata.override.grounds.join('; ')}. <strong>{t('Reason:')}</strong> {event.metadata.override.reason}</span>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
