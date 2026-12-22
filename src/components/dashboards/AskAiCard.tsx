import React from 'react';
import { Database, MessageCircleQuestion } from 'lucide-react';
import { AiMark } from '../../ai/components/AiMark';
import { useRBAC } from '../../rbac/RBACContext';
import { assistantQuestions, openAssistant, useAssistantAvailable } from '../../ai/assistantLauncher';
import { ASSET_MATCH_STARTER, earningsStarter, factListStarter } from '../../ai/components/FactListCards';
import { useT } from '../../mobile/i18n';

/**
 * One line on the dashboard: open the AI chat, or ask one of the role's questions with one click.
 * The first question lists the user's own records (pools, projects or assets) from the database, free;
 * the others are answered from approved references such as AAOIFI standards.
 */
export const AskAiCard: React.FC = () => {
  const { currentRole } = useRBAC();
  const available = useAssistantAvailable();
  const { t } = useT();
  if (!available) return null;
  const own = factListStarter(currentRole);
  const earnings = earningsStarter(currentRole);
  const fromSystem = (question: string) => question === own || question === earnings || question === ASSET_MATCH_STARTER;
  const questions = assistantQuestions(currentRole);
  return (
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/20 flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => openAssistant()} title={own ? t('Your own records are answered from the system for free; Islamic finance questions from approved references such as AAOIFI standards (1 credit per sourced answer). Not investment advice or a Shariah ruling.') : t('Answered from approved references such as AAOIFI standards (1 credit per sourced answer). Not investment advice or a Shariah ruling.')} className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700 cursor-pointer"><AiMark size={18} />{t('Ask AI')}</button>
      {questions.slice(0, 3).map((question) => (
        <button key={question} type="button" onClick={() => openAssistant(question)} className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer">
          {fromSystem(question) ? <Database className="h-3.5 w-3.5 text-emerald-600" /> : <MessageCircleQuestion className="h-3.5 w-3.5 text-purple-500" />}
          {t(question)}
          {fromSystem(question) && <span className="rounded-full bg-emerald-100 px-1.5 text-[9px] font-black text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">{t('free')}</span>}
        </button>
      ))}
    </section>
  );
};
