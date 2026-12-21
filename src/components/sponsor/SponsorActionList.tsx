import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, ListTodo } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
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
