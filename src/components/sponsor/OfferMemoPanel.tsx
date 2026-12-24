import React, { useEffect, useState } from 'react';
import { Copy, FileText, Lock, Sparkles } from 'lucide-react';
import { apiClient, apiErrorMessage, OfferMemo } from '../../services/apiClient';
import { useT } from '../../mobile/i18n';

const isLockMessage = (message: string) => message.includes('PDP Professional') || message.includes('PDP Penaja Profesional');

/** The AI offer memo draft for the sponsor's project: PDP Professional and Apex. A draft to edit, never sent to investors from here. */
export const OfferMemoPanel: React.FC<{ projectId: string }> = ({ projectId }) => {
  const { t, language } = useT();
  const [memo, setMemo] = useState<OfferMemo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMemo(null); setLoaded(false); setLocked(false); setError('');
    apiClient.getLatestOfferMemo(projectId).then(setMemo).catch((cause) => {
      const message = apiErrorMessage(cause, t('The offer memo could not be loaded.'));
      if (isLockMessage(message)) setLocked(true); else setError(message);
    }).finally(() => setLoaded(true));
  }, [projectId]);

  const draft = async () => {
    setBusy(true); setError('');
    try {
      setMemo(await apiClient.draftOfferMemo(projectId, language === 'ms' ? 'ms' : 'en'));
      window.dispatchEvent(new Event('ai-credits-changed'));
    } catch (cause) {
      const message = apiErrorMessage(cause, t('The offer memo could not be drafted.'));
      if (isLockMessage(message)) setLocked(true); else setError(message);
    } finally { setBusy(false); }
  };

  const copy = async () => {
    if (!memo) return;
    await navigator.clipboard.writeText(memo.sections.map((section) => `${t(section.heading)}\n${section.body}`).join('\n\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (locked) {
    return (
      <div className="p-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs space-y-2">
        <p className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2"><Lock className="w-4 h-4 text-slate-400" />{t('AI offer memo draft')}</p>
        <p className="text-slate-600 dark:text-slate-300">{t('A first draft of your offer memo for investors, written by AI from the project\'s records: the raise, Shariah structure, use of funds, how to invest and the risks. Part of PDP Professional Sponsor and PDP Apex & GLC Sponsor.')}</p>
        <p className="text-slate-500">{t('Upgrade on the Membership page.')}</p>
      </div>
    );
  }
  if (!loaded) return <p className="text-xs text-slate-500">{t('Loading…')}</p>;

  return (
    <div className="space-y-4 text-xs">
      <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-2xl">
          <p className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2"><FileText className="w-4 h-4 text-emerald-600" />{t('AI offer memo draft')}</p>
          <p className="text-slate-500 mt-1">{t('Written from the project\'s records only. Check every figure, complete what is missing, and have your legal and Shariah advisers approve it before any investor sees it. Each draft uses AI credits.')}</p>
        </div>
        <div className="flex gap-2">
          {memo && <button type="button" onClick={() => void copy()} className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 font-bold flex items-center gap-1.5 cursor-pointer"><Copy className="w-3.5 h-3.5" />{copied ? t('Copied') : t('Copy text')}</button>}
          <button type="button" disabled={busy} onClick={() => void draft()} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"><Sparkles className="w-3.5 h-3.5" />{busy ? t('Drafting…') : memo ? t('Draft again') : t('Draft with AI')}</button>
        </div>
      </div>

      {error && <p role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 font-bold text-rose-700 dark:text-rose-300">{error}</p>}
      {!memo && !error && <p className="text-slate-500">{t('No draft yet. Add the project\'s milestones and pools first for a fuller memo.')}</p>}

      {memo && (
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <p className="text-[11px] text-slate-400">{t('Drafted {date}', { date: new Date(memo.createdAt).toLocaleString() })}</p>
          {memo.summary && <p className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 font-semibold">{memo.summary}</p>}
          {memo.missing.length > 0 && (
            <div>
              <p className="font-bold text-slate-700 dark:text-slate-200">{t('To complete before sharing')}</p>
              <ul className="list-disc pl-5 text-slate-600 dark:text-slate-300 space-y-0.5 mt-1">{memo.missing.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          )}
          {memo.sections.map((section) => (
            <section key={section.heading}>
              <h4 className="font-black text-sm text-slate-900 dark:text-white">{t(section.heading)}</h4>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line mt-1">{section.body}</p>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
