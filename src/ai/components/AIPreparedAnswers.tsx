import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Archive, CheckCircle2, ChevronDown, ChevronRight, Loader2, RefreshCw, Sparkles, XCircle, Zap } from 'lucide-react';
import { apiClient, apiErrorMessage, BackendPreparedAnswer, PreparedAnswerStatus } from '../../services/apiClient';
import { useRBAC } from '../../rbac/RBACContext';
import { useT } from '../../mobile/i18n';

/**
 * Prepared answers: a knowledge-base answer generated once by the model, approved by a second manager, then served
 * by the chat at once and without credits when someone asks the same (or a very similar) question.
 */
const inputClass = 'rounded-xl border border-slate-300 px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900';

/** Common questions to start with; each becomes a draft only if the knowledge base has documents that answer it. */
const SUGGESTED: { question: string; alternatives: string[] }[] = [
  { question: 'Apa itu zakat dan bagaimana ia dikira?', alternatives: ['Explain about zakat', 'What is zakat?', 'Apa itu zakat?', 'Terangkan tentang zakat'] },
  { question: 'Bagaimana zakat dikenakan ke atas pelaburan dan saham?', alternatives: ['How is zakat applied to investments?', 'Zakat on shares', 'Zakat pelaburan'] },
  { question: 'Apa itu Mudarabah?', alternatives: ['What is Mudarabah?', 'Explain Mudarabah', 'Apa itu mudharabah?'] },
  { question: 'Bagaimana keuntungan dan kerugian dibahagikan dalam Mudarabah?', alternatives: ['How are profit and loss shared in Mudarabah?'] },
  { question: 'Apa itu Musharakah?', alternatives: ['What is Musharakah?', 'Explain Musharakah', 'Apa itu musyarakah?'] },
  { question: 'Apa itu Ijarah?', alternatives: ['What is Ijarah?', 'Explain Ijarah', 'Apa itu sewaan Islam?'] },
  { question: 'Apa itu Murabahah?', alternatives: ['What is Murabahah?', 'Explain Murabahah'] },
  { question: 'Apa itu Wakalah?', alternatives: ['What is Wakalah?', 'Explain Wakalah'] },
  { question: 'Apa itu Sukuk?', alternatives: ['What is Sukuk?', 'Explain Sukuk'] },
  { question: 'Apa itu riba dan gharar?', alternatives: ['What are riba and gharar?', 'Apa itu riba?', 'What is riba?'] },
  { question: 'Apa itu Waqf?', alternatives: ['What is Waqf?', 'Apa itu wakaf?'] },
];

const STATUS_STYLE: Record<PreparedAnswerStatus, string> = {
  DRAFT: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-700',
  RETIRED: 'bg-slate-200 text-slate-600',
};
const GROUNDING_LABEL: Record<string, string> = {
  GROUNDED: 'Supported by cited sources',
  PARTIALLY_GROUNDED: 'Partly supported: some statements have no source',
  UNSUPPORTED: 'Not supported by the cited sources',
  NO_SOURCES: 'No sources',
};
const sameQuestion = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);
const pageLabel = (start: number | null, end: number | null) => (start ? (end && end !== start ? `pp. ${start}–${end}` : `p. ${start}`) : '');

export const AIPreparedAnswers: React.FC = () => {
  const { t } = useT();
  const { currentUserId } = useRBAC();
  const [answers, setAnswers] = useState<BackendPreparedAnswer[]>([]);
  const [filter, setFilter] = useState<PreparedAnswerStatus | ''>('');
  const [question, setQuestion] = useState('');
  const [alternatives, setAlternatives] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [comment, setComment] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [openSources, setOpenSources] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      setAnswers(await apiClient.listPreparedAnswers());
    } catch (cause) {
      setError(apiErrorMessage(cause, t('Prepared answers could not be loaded.')));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, action: () => Promise<unknown>, done: string) => {
    setBusy(key);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(t(done));
      await load();
    } catch (cause) {
      setError(apiErrorMessage(cause, t('The action failed.')));
    } finally {
      setBusy(null);
    }
  };

  const prepare = () => run('new', async () => {
    await apiClient.prepareAnswer({ question: question.trim(), alternatives: lines(alternatives) });
    setQuestion('');
    setAlternatives('');
  }, 'Draft prepared. Another knowledge-base manager must approve it before the chat uses it.');

  // One question at a time: each takes a model run (15 s to 2 minutes on a CPU model).
  const prepareSuggested = async () => {
    const pending = SUGGESTED.filter((item) => !answers.some((answer) => answer.status !== 'RETIRED' && sameQuestion(answer.question, item.question)));
    if (!pending.length) { setMessage(t('Every suggested question already has an answer.')); return; }
    setBusy('suggested');
    setError('');
    setMessage('');
    const skipped: string[] = [];
    for (const [index, item] of pending.entries()) {
      setProgress(t('Preparing {index} of {total}: {question}', { index: index + 1, total: pending.length, question: item.question }));
      try {
        await apiClient.prepareAnswer(item);
      } catch (cause) {
        skipped.push(`${item.question}: ${apiErrorMessage(cause, t('failed'))}`);
      }
      await load();
    }
    setProgress('');
    setBusy(null);
    setMessage(`${pending.length - skipped.length} draft(s) prepared.${skipped.length ? ` Not prepared:\n${skipped.join('\n')}` : ''}`);
  };

  const shown = filter ? answers.filter((answer) => answer.status === filter) : answers;
  const counts = answers.reduce<Record<string, number>>((total, answer) => ({ ...total, [answer.status]: (total[answer.status] ?? 0) + 1 }), {});

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <h2 className="flex items-center gap-2 font-black text-slate-900 dark:text-white"><Zap className="h-5 w-5 text-sky-500" />{t('Prepared Answers')}</h2>
        <p className="mt-1 text-xs text-slate-500">
          {t('Common questions answered once by the AI from approved knowledge-base documents, with their citations. After another manager approves an answer, the chat gives it at once, with no credits, to anyone who asks the same or a very similar question. If a cited document is superseded or withdrawn, the answer stops being used until it is prepared again.')}
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="text-xs font-bold text-slate-600 dark:text-slate-300">{t('Question')}
            <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} placeholder={t('Apa itu zakat dan bagaimana ia dikira?')} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs font-bold text-slate-600 dark:text-slate-300">{t('Other ways people ask it (one per line)')}
            <textarea value={alternatives} onChange={(event) => setAlternatives(event.target.value)} rows={2} placeholder={'Explain about zakat\nWhat is zakat?'} className={`mt-1 w-full ${inputClass}`} />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={() => void prepare()} disabled={!!busy || question.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {busy === 'new' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Prepare answer
          </button>
          <button onClick={() => void prepareSuggested()} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 px-4 py-2 text-sm font-bold text-sky-700 disabled:opacity-50 dark:text-sky-300">
            {busy === 'suggested' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Prepare {SUGGESTED.length} common questions
          </button>
          {busy && <span className="text-xs text-slate-500">{progress || t('The AI is answering from the knowledge base; this can take up to two minutes.')}</span>}
        </div>
        {message && <p className="mt-3 whitespace-pre-wrap rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">{message}</p>}
        {error && <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}</p>}
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <div className="flex flex-wrap gap-2">
          {(['', 'DRAFT', 'APPROVED', 'REJECTED', 'RETIRED'] as const).map((status) => (
            <button key={status || 'all'} onClick={() => setFilter(status)} className={`rounded-full px-3 py-1 text-xs font-bold ${filter === status ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-200'}`}>
              {status || 'All'} ({status ? counts[status] ?? 0 : answers.length})
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-4">
          {!shown.length && <p className="text-xs text-slate-500">{filter ? t('No prepared answers with status {filter} yet.', { filter }) : t('No prepared answers yet.')}</p>}
          {shown.map((answer) => {
            const mine = answer.createdBy === currentUserId;
            const alternativesText = editing[answer.id] ?? (answer.alternatives ?? []).join('\n');
            return (
              <article key={answer.id} className="rounded-2xl border border-slate-200 p-4 text-xs dark:border-slate-700">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">{answer.question}</h3>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${STATUS_STYLE[answer.status]}`}>{answer.status}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {t(GROUNDING_LABEL[answer.groundingStatus] ?? answer.groundingStatus)} · {t('{count} source(s)', { count: answer.citations.length })}
                  {answer.status === 'APPROVED' ? ` · ${t('used {count} time(s)', { count: answer.timesServed })}` : ''}
                  {answer.reviewComment ? ` · ${t('Review:')} ${answer.reviewComment}` : ''}
                </p>
                {!!answer.outdatedDocuments?.length && (
                  <p className="mt-2 rounded-lg bg-amber-50 p-2 font-semibold text-amber-800">Not used by the chat: {answer.outdatedDocuments.join(', ')} is no longer approved and current. {answer.status === 'APPROVED' ? t('Retire this answer and prepare it again.') : t('Prepare it again.')}</p>
                )}
                <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-slate-800 dark:bg-slate-900 dark:text-slate-100">{answer.answer}</p>

                <button onClick={() => setOpenSources((current) => ({ ...current, [answer.id]: !current[answer.id] }))} className="mt-2 inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-300">
                  {openSources[answer.id] ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}Sources
                </button>
                {openSources[answer.id] && (
                  <ol className="mt-2 space-y-2">
                    {answer.citations.map((citation) => (
                      <li key={citation.marker} className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                        <p className="font-bold">[{citation.marker}] {citation.documentTitle} <span className="font-normal text-slate-500">{citation.scope}{pageLabel(citation.pageStart, citation.pageEnd) ? ` · ${pageLabel(citation.pageStart, citation.pageEnd)}` : ''}{citation.paragraphRefs?.length ? ` · ${citation.paragraphRefs.join(' ')}` : ''}</span></p>
                        {citation.quote && <p className={`mt-1 italic ${citation.quoteVerified ? 'text-slate-600 dark:text-slate-300' : 'text-rose-600'}`}>“{citation.quote}”{citation.quoteVerified ? '' : ' (quote not found in the source)'}</p>}
                        <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-slate-500">{citation.excerpt}</p>
                      </li>
                    ))}
                  </ol>
                )}

                <label className="mt-3 block font-bold text-slate-600 dark:text-slate-300">{t('Other ways people ask it (one per line)')}
                  <textarea value={alternativesText} onChange={(event) => setEditing((current) => ({ ...current, [answer.id]: event.target.value }))} rows={2} disabled={answer.status === 'RETIRED'} className={`mt-1 w-full ${inputClass}`} />
                </label>
                {editing[answer.id] !== undefined && (
                  <button onClick={() => void run(answer.id, async () => { await apiClient.updatePreparedAnswer(answer.id, { alternatives: lines(alternativesText) }); setEditing(({ [answer.id]: _, ...rest }) => rest); }, 'Phrasings saved.')} disabled={!!busy} className="mt-1 rounded-xl bg-slate-900 px-3 py-1.5 font-bold text-white disabled:opacity-50">{t('Save phrasings')}</button>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {answer.status !== 'RETIRED' && answer.status !== 'APPROVED' && (
                    <input value={comment[answer.id] || ''} onChange={(event) => setComment((current) => ({ ...current, [answer.id]: event.target.value }))} placeholder={t('Review comment (optional)')} className={`min-w-0 flex-1 ${inputClass}`} />
                  )}
                  {answer.status === 'DRAFT' && (
                    <>
                      <button onClick={() => void run(answer.id, () => apiClient.reviewPreparedAnswer(answer.id, { decision: 'APPROVED', comment: comment[answer.id] }), 'Approved. The chat now uses this answer.')} disabled={!!busy || mine} title={mine ? t('You prepared this answer; another manager must approve it.') : undefined} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5" />{t('Approve')}</button>
                      <button onClick={() => void run(answer.id, () => apiClient.reviewPreparedAnswer(answer.id, { decision: 'REJECTED', comment: comment[answer.id] }), 'Rejected.')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 font-bold text-white disabled:opacity-50"><XCircle className="h-3.5 w-3.5" />{t('Reject')}</button>
                    </>
                  )}
                  {(answer.status === 'DRAFT' || answer.status === 'REJECTED') && (
                    <button onClick={() => void run(answer.id, () => apiClient.regeneratePreparedAnswer(answer.id, { question: answer.question, alternatives: lines(alternativesText) }), 'Prepared again as a new draft.')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 font-bold text-slate-700 disabled:opacity-50 dark:text-slate-200">
                      {busy === answer.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}Prepare again
                    </button>
                  )}
                  {answer.status === 'APPROVED' && (
                    <button onClick={() => void run(answer.id, () => apiClient.reviewPreparedAnswer(answer.id, { decision: 'RETIRED' }), 'Retired. The chat no longer uses this answer.')} disabled={!!busy} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 font-bold text-slate-700 disabled:opacity-50 dark:text-slate-200"><Archive className="h-3.5 w-3.5" />{t('Retire')}</button>
                  )}
                  {answer.status === 'DRAFT' && mine && <span className="text-[11px] text-slate-500">You prepared this; another manager approves it.</span>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};
