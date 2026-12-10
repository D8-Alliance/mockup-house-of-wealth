import React from 'react';
import { Database, MessageCircleQuestion } from 'lucide-react';
import { AiMark } from '../../ai/components/AiMark';
import { useRBAC } from '../../rbac/RBACContext';
import { assistantQuestions, openAssistant, useAssistantAvailable } from '../../ai/assistantLauncher';
import { ASSET_MATCH_STARTER, earningsStarter, factListStarter } from '../../ai/components/FactListCards';

/**
 * Dashboard card that says what the AI chat can answer for this role and asks a question with one click.
 * The first question lists the user's own records (pools, projects or assets) from the database, free;
 * the others are answered from approved references such as AAOIFI standards.
 */
export const AskAiCard: React.FC = () => {
  const { currentRole } = useRBAC();
  const available = useAssistantAvailable();
  if (!available) return null;
  const own = factListStarter(currentRole);
  const earnings = earningsStarter(currentRole);
  const fromSystem = (question: string) => question === own || question === earnings || question === ASSET_MATCH_STARTER;
  const questions = assistantQuestions(currentRole);
  return (
    <section className="rounded-3xl border border-emerald-200 bg-linear-to-br from-emerald-50 to-white p-5 shadow-sm dark:border-emerald-900/60 dark:from-emerald-950/40 dark:to-slate-900">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-1.5">
          <h3 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><AiMark size={26} /> Ask AI</h3>
          <p className="max-w-2xl text-xs text-slate-600 dark:text-slate-300">
            {own
              ? 'Ask about your own records, answered straight from the system with no credits used, or about Islamic finance, answered from approved references such as AAOIFI standards with their sources (1 credit per sourced answer).'
              : 'Ask about Islamic finance, answered from approved references such as AAOIFI standards with their sources (1 credit per sourced answer).'}
            {' '}Not investment advice or a Shariah ruling.
          </p>
        </div>
        <button type="button" onClick={() => openAssistant()} className="shrink-0 self-start rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 md:self-center">Open chat</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {questions.map((question) => (
          <button key={question} type="button" onClick={() => openAssistant(question)} className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
            {fromSystem(question) ? <Database className="h-3.5 w-3.5 text-emerald-600" /> : <MessageCircleQuestion className="h-3.5 w-3.5 text-purple-500" />}
            {question}
            {fromSystem(question) && <span className="rounded-full bg-emerald-100 px-1.5 text-[9px] font-black text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">free</span>}
          </button>
        ))}
      </div>
    </section>
  );
};
