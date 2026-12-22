import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, ClipboardList, RefreshCw } from 'lucide-react';
import { DashboardTask, IdleStep, waitingSince } from './dashboardTasks';
import { useT } from '../../mobile/i18n';

/** The one thing to do now: the first task in the to-do list, or what to do when nothing is waiting. */
export const NextStepCard: React.FC<{ task?: DashboardTask; idle: IdleStep | null; loading: boolean }> = ({ task, idle, loading }) => {
  const { t } = useT();
  if (!task && !idle) {
    return loading ? <div className="h-28 rounded-3xl bg-slate-100 dark:bg-slate-800 animate-pulse" aria-label={t('Loading your next step')} /> : null;
  }
  const title = task?.title ?? idle!.title;
  const detail = task?.detail ?? idle!.detail;
  const action = task?.action ?? idle?.action;
  const open = task?.open ?? idle?.open;
  const done = !task;
  return (
    <section className={`rounded-3xl border p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm ${done ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20'}`}>
      <div className="min-w-0 space-y-1">
        <p className={`text-[11px] font-black uppercase tracking-wider ${done ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
          {done ? t('You are up to date') : `${t('Your next step')}${task?.kind ? ` · ${task.kind}` : ''}`}
        </p>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">{title}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">{detail}{task?.at ? ` · ${waitingSince(task.at, t)}` : ''}</p>
      </div>
      {action && open && (
        <button type="button" onClick={open} className={`shrink-0 px-5 py-3 rounded-2xl font-black text-sm flex items-center gap-2 cursor-pointer shadow ${done ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-amber-500 hover:bg-amber-400 text-slate-950'}`}>
          {action}<ArrowRight className="w-4 h-4" />
        </button>
      )}
    </section>
  );
};

const SHOWN = 8;

/** Everything waiting for the user, oldest first, each with the button that does it. */
export const TodoList: React.FC<{ tasks: DashboardTask[] | null; loading: boolean; onRefresh: () => void }> = ({ tasks, loading, onRefresh }) => {
  const { t } = useT();
  const [showAll, setShowAll] = useState(false);
  // The first task is already the next step card; the list shows the rest.
  const rest = (tasks ?? []).slice(1);
  if (tasks && tasks.length <= 1) return null;
  const visible = showAll ? rest : rest.slice(0, SHOWN);
  return (
    <section id="my-reviews" className="scroll-mt-24 bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
          <ClipboardList className="w-5 h-5 text-amber-500" />{t('Also waiting for you')}
          {tasks && <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black">{rest.length}</span>}
        </h3>
        <button type="button" onClick={onRefresh} className="p-1.5 rounded-full border border-slate-200 dark:border-slate-700 text-slate-500 cursor-pointer" title={t('Refresh')}><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {!tasks ? <p className="text-xs text-slate-400">{t('Loading...')}</p> : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-700">
          {visible.map((task) => (
            <li key={task.key} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-[10px] font-black uppercase text-slate-500">{task.kind}{task.at ? ` · ${waitingSince(task.at, t)}` : ''}</span>
                <span className="block text-xs font-bold text-slate-900 dark:text-white truncate">{task.title}</span>
                <span className="block text-[11px] text-slate-500 truncate">{task.detail}</span>
              </div>
              <button type="button" onClick={task.open} className="shrink-0 px-3 py-1.5 rounded-xl border border-amber-400 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-black cursor-pointer whitespace-nowrap">{task.action}</button>
            </li>
          ))}
        </ul>
      )}
      {rest.length > SHOWN && (
        <button type="button" onClick={() => setShowAll(!showAll)} className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
          {showAll ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}{showAll ? t('Show fewer') : t('Show all {count}', { count: rest.length })}
        </button>
      )}
    </section>
  );
};
