import React, { useEffect, useState } from 'react';
import { useRBAC } from '../../rbac/RBACContext';
import { OPEN_ASSISTANT_EVENT, useAssistantAvailable } from '../assistantLauncher';
import { AIAssistant } from './AIAssistant';
import { AiMark } from './AiMark';
import { useT } from '../../mobile/i18n';

/**
 * The AI chat on every page of the website: a round button in the bottom-right corner that opens the
 * assistant. Other screens open it with openAssistant(question), e.g. the dashboard's Ask AI card.
 * Hidden on AI Wealth Engine, which has its own chat button in the same corner.
 */
export const AssistantLauncher: React.FC<{ hidden?: boolean; currentPage?: string }> = ({ hidden, currentPage }) => {
  const { t } = useT();
  const { activeUser, currentRole } = useRBAC();
  const available = useAssistantAvailable();
  const [open, setOpen] = useState(false);
  // A new key starts a fresh chat that asks the requested question.
  const [session, setSession] = useState<{ key: number; question?: string }>({ key: 0 });

  useEffect(() => {
    const listener = (event: Event) => {
      const question = (event as CustomEvent<{ question?: string }>).detail?.question;
      setSession((current) => (question ? { key: current.key + 1, question } : current));
      setOpen(true);
    };
    window.addEventListener(OPEN_ASSISTANT_EVENT, listener);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, listener);
  }, []);

  if (!available || hidden) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('Ask AI')}
        title={t('Ask AI')}
        className="group fixed bottom-6 right-6 z-40 flex items-center gap-2.5 rounded-full bg-linear-to-br from-slate-900 via-emerald-950 to-emerald-900 py-1.5 pl-1.5 pr-1.5 text-sm font-extrabold text-white shadow-2xl shadow-emerald-900/40 ring-1 ring-amber-300/40 transition-transform hover:-translate-y-0.5 hover:ring-amber-300/80 sm:pr-5"
      >
        <span className="relative flex">
          {/* A soft gold pulse so the button is noticed, without moving the page. */}
          <span className="absolute inset-0 rounded-full bg-amber-300/40 animate-ping [animation-duration:2.5s] motion-reduce:hidden" />
          <AiMark size={40} glow className="relative transition-transform group-hover:rotate-12" />
        </span>
        <span className="hidden sm:flex sm:flex-col sm:items-start sm:leading-tight">
          <span>{t('Ask AI')}</span>
          <span className="text-[10px] font-semibold text-amber-200/90">{t('Tanya apa sahaja')}</span>
        </span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 left-4 right-4 z-50 flex justify-end sm:left-auto">
      <AIAssistant
        key={session.key}
        initialQuestion={session.question}
        userRole={currentRole}
        userName={activeUser.name}
        userId={activeUser.id}
        currentContext="Floating assistant"
        currentPage={currentPage}
        onClose={() => setOpen(false)}
      />
    </div>
  );
};
