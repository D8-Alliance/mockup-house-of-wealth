import React from 'react';
import { Layers, Plus, Users } from 'lucide-react';
import { BackendPool } from '../../services/apiClient';
import { SponsorProject } from './SponsorTypes';
import { formatProjectMoney } from './sponsorMoney';
import { useT } from '../../mobile/i18n';

const STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
  FULL: 'bg-sky-500/10 text-sky-600 border-sky-500/30',
  CLOSED: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700',
};
const statusLabel = (status: string) => status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' ');
/** Stages where the project may have a wealth pool launched. */
const LAUNCHABLE = ['APPROVED', 'FUNDING_OPEN', 'POOLING'];
const DAY_MS = 86_400_000;

/** An open pool's pace since it was created, and the days to fill at that pace. */
export function poolPace(pool: BackendPool, t: (text: string, vars?: Record<string, string | number>) => string = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k: string) => String(vars?.[k] ?? m))): string | null {
  if (pool.status !== 'OPEN' || !pool.createdAt) return null;
  const raised = Number(pool.raisedAmount ?? 0);
  const remaining = Math.max(0, Number(pool.targetAmount ?? 0) - raised);
  if (remaining === 0) return t('Target reached');
  const days = Math.max(1, Math.ceil((Date.now() - new Date(pool.createdAt).getTime()) / DAY_MS));
  if (raised <= 0) return days === 1 ? t('Open 1 day, no money confirmed yet') : t('Open {days} days, no money confirmed yet', { days });
  const toFill = Math.ceil(remaining / (raised / days));
  return toFill === 1 ? t('At this pace, full in about 1 day') : t('At this pace, full in about {days} days', { days: toFill });
}

/** Funding campaigns: each of the sponsor's projects with its wealth pools and the money raised in them. */
export const SponsorCampaigns: React.FC<{ projects: SponsorProject[]; pools: BackendPool[]; onOpenProject: (project: SponsorProject) => void; onLaunchPool: (project: SponsorProject) => void }> = ({ projects, pools, onOpenProject, onLaunchPool }) => {
  const { t } = useT();
  const byProject = new Map<string, BackendPool[]>();
  for (const pool of pools) byProject.set(pool.projectId, [...(byProject.get(pool.projectId) ?? []), pool]);
  const withPools = projects.filter((project) => byProject.has(project.id));
  const withoutPools = projects.filter((project) => !byProject.has(project.id) && LAUNCHABLE.includes(project.serverStatus ?? ''));

  if (!withPools.length && !withoutPools.length) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm text-xs text-slate-500">
        {t('No funding campaigns yet. A wealth pool can be launched once a project is approved.')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {withPools.map((project) => (
        <section key={project.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white truncate">{project.title}</h3>
              <p className="text-[11px] text-slate-500">{project.code ?? project.id} · {t(project.workflowStage)} · {t('target {amount}', { amount: formatProjectMoney(project.targetFunding, project.currency) })}</p>
            </div>
            <button type="button" onClick={() => onOpenProject(project)} className="shrink-0 text-xs font-bold text-purple-600 hover:underline cursor-pointer">{t('Open project →')}</button>
          </div>
          <ul className="space-y-2">
            {byProject.get(project.id)!.map((pool) => {
              const target = Number(pool.targetAmount ?? 0);
              const raised = Number(pool.raisedAmount ?? 0);
              const pct = target > 0 ? Math.min(100, Math.round((raised / target) * 100)) : 0;
              const minimum = pool.minimumRaise === null || pool.minimumRaise === undefined || pool.minimumRaise === '' ? null : Number(pool.minimumRaise);
              return (
                <li key={pool.poolId} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate"><Layers className="w-3.5 h-3.5 text-purple-600 shrink-0" />{pool.poolName}</p>
                      <p className="text-[11px] text-slate-500">{pool.investmentStructure} · {t('expected {pct}% p.a.', { pct: Number(pool.indicativeExpectedReturn) })}{pool.closesAt ? ` · ${t('closes {date}', { date: pool.closesAt.slice(0, 10) })}` : ''}</p>
                    </div>
                    <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_STYLE[pool.status] ?? 'bg-amber-500/10 text-amber-600 border-amber-500/30'}`}>{t(statusLabel(pool.status))}</span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      <span>{target > 0 ? t('Raised {raised} of {target}', { raised: formatProjectMoney(raised, pool.currency), target: formatProjectMoney(target, pool.currency) }) : t('Raised {raised}', { raised: formatProjectMoney(raised, pool.currency) })}</span>
                      <span>{pct}%</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                      <div className="bg-linear-to-r from-purple-600 to-emerald-500 h-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  {poolPace(pool, t) && <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{poolPace(pool, t)}</p>}
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />{pool.investorCount === 1 ? t('1 investor') : t('{count} investors', { count: pool.investorCount ?? 0 })}
                    {minimum !== null && <span>· {t('minimum raise {amount}', { amount: formatProjectMoney(minimum, pool.currency) })} {raised < minimum ? t('(not reached yet)') : t('(reached)')}</span>}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {withoutPools.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-2">
          <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">{t('Approved, no wealth pool yet')}</h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {withoutPools.map((project) => (
              <li key={project.id} className="py-2 flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{project.title} <span className="font-normal text-slate-500">· {t('target {amount}', { amount: formatProjectMoney(project.targetFunding, project.currency) })}</span></span>
                <button type="button" onClick={() => onLaunchPool(project)} className="shrink-0 px-3 py-1.5 rounded-xl bg-purple-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"><Plus className="w-3 h-3" />{t('Launch wealth pool')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
