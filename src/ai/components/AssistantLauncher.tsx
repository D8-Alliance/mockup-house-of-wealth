import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useRBAC } from '../../rbac/RBACContext';
import { OPEN_ASSISTANT_EVENT, useAssistantAvailable } from '../assistantLauncher';
import { AIAssistant } from './AIAssistant';

/**
 * The AI chat on every page of the website: a round button in the bottom-right corner that opens the
 * assistant. Other screens open it with openAssistant(question), e.g. the dashboard's Ask AI card.
 * Hidden on AI Wealth Engine, which has its own chat button in the same corner.
 */
export const AssistantLauncher: React.FC<{ hidden?: boolean }> = ({ hidden }) => {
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
        aria-label="Ask AI"
        title="Ask AI"
        className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-linear-to-r from-emerald-600 to-emerald-700 px-4 py-3 text-sm font-extrabold text-white shadow-xl ring-4 ring-emerald-500/20 hover:from-emerald-700 hover:to-emerald-800"
      >
        <Sparkles className="h-5 w-5 text-amber-300" />
        <span className="hidden sm:inline">Ask AI</span>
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
        onClose={() => setOpen(false)}
      />
    </div>
  );
};
