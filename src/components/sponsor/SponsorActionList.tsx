import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, ListTodo } from 'lucide-react';
import { apiClient, BackendPool } from '../../services/apiClient';
import { ACTION_LABELS } from './ProjectRoadmap';
import { SponsorProject } from './SponsorTypes';

interface Item { project: SponsorProject; title: string; detail: string; action: string; waiting: boolean }

/**
 * The sponsor's dashboard list: for each live project, the first roadmap step that is the sponsor's to do,
 * or what it is waiting on. Opening an item opens that project, where the roadmap shows the step.
 */
export const SponsorActionList: React.FC<{ projects: SponsorProject[]; onOpen: (project: SponsorProject) => void; onShowAll: () => void }> = ({ projects, onOpen, onShowAll }) => {
  const [items, setItems] = useState<Item[] | null>(null);
  const ids = projects.map((project) => project.id).join(',');

  useEffect(() => {
    let active = true;
    setItems(null);
    void Promise.all(projects.map((project) => apiClient.getProjectRoadmap(project.id).catch(() => []))).then((roadmaps) => {
      if (!active) return;
      setItems(projects.flatMap((project, index) => {
        const todo = roadmaps[index].find((step) => step.status === 'TODO');
        if (todo) return [{ project, title: todo.title, detail: todo.detail, action: todo.action ? ACTION_LABELS[todo.action] : 'Open project', waiting: false }];
        const wait = roadmaps[index].find((step) => step.status === 'WAITING');
        return wait ? [{ project, title: wait.title, detail: wait.detail, action: 'Open project', waiting: true }] : [];
      }).sort((a, b) => Number(a.waiting) - Number(b.waiting)));
    });
    return () => { active = false; };
    // Reload only when the set of projects changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const todo = items?.filter((item) => !item.waiting).length ?? 0;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2"><ListTodo className="w-4 h-4 text-purple-600" />Needs your action</h2>
          <p className="text-[11px] text-slate-500">{items === null ? 'Checking each live project...' : todo ? `${todo} project${todo === 1 ? '' : 's'} waiting for you` : 'Nothing waiting for you now.'}</p>
        </div>
        <button type="button" onClick={onShowAll} className="text-xs font-bold text-purple-600 hover:underline cursor-pointer">All my projects →</button>
      </div>
      {items !== null && projects.length === 0 && <p className="text-xs text-slate-500">You have no live projects. Register a project to start.</p>}
      {items !== null && items.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => (
            <li key={item.project.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {item.waiting ? <Clock className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" /> : <CheckCircle2 className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" />}
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{item.project.title}: {item.title}</p>
                  <p className="text-[11px] text-slate-500 line-clamp-2">{item.waiting ? 'Waiting: ' : ''}{item.detail}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpen(item.project)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer ${item.waiting ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200' : 'bg-purple-600 text-white'}`}
              >
                {item.action}<ArrowRight className="w-3 h-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const DAY_MS = 86_400_000;

/**
 * Warnings on the sponsor's own pools and projects (moved here from the AI page): paused pools,
 * slow raising (open over 60 days with under half raised) and milestones past their date.
 */
export const SponsorWarnings: React.FC<{ projects: SponsorProject[]; pools: BackendPool[] }> = ({ projects, pools }) => {
  const now = Date.now();
  const warnings: Array<{ high: boolean; subject: string; detail: string }> = [];
  for (const pool of pools) {
    if (pool.status === 'PAUSED') warnings.push({ high: true, subject: pool.poolName, detail: 'The pool is paused.' });
    const target = Number(pool.targetAmount ?? 0);
    const filled = target > 0 ? (Number(pool.raisedAmount ?? 0) / target) * 100 : 0;
    const days = pool.createdAt ? Math.floor((now - new Date(pool.createdAt).getTime()) / DAY_MS) : null;
    if (pool.status === 'OPEN' && days !== null && days > 60 && filled < 50) warnings.push({ high: false, subject: pool.poolName, detail: `Open ${days} days with ${Math.round(filled)}% of the target raised.` });
  }
  for (const project of projects) {
    for (const milestone of project.milestones) {
      const due = milestone.targetDate ? new Date(milestone.targetDate).getTime() : NaN;
      if (Number.isFinite(due) && due < now && milestone.completionPct < 100 && !['Completed', 'Released'].includes(milestone.status)) {
        const late = Math.round((now - due) / DAY_MS);
        warnings.push({ high: late > 30, subject: project.title, detail: `Milestone "${milestone.title}" is ${late} days past its date at ${milestone.completionPct}%.` });
      }
    }
  }
  if (!warnings.length) return null;
  warnings.sort((a, b) => Number(b.high) - Number(a.high));
  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-2">
      <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500" />Warnings</h2>
      <ul className="space-y-2">
        {warnings.map((warning, index) => (
          <li key={index} className={`p-3 rounded-2xl border text-xs ${warning.high ? 'border-rose-200 bg-rose-50 dark:bg-rose-500/10 dark:border-rose-500/30' : 'border-amber-200 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30'}`}>
            <span className="font-black">{warning.subject}</span>: {warning.detail}
          </li>
        ))}
      </ul>
    </section>
  );
};
