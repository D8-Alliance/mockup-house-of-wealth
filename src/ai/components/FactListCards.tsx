import React from 'react';
import { AiFactList } from '../../services/apiClient';
import { canInvest } from '../../rbac/menuVisibility';
import type { UserRole } from '../../rbac/types';
import { useT } from '../../mobile/i18n';

const STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  VERIFIED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  SUSPENDED: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  REJECTED: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  // Project needs matched to the owner's assets (labels come from the server in the question's language).
  Match: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  Sepadan: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  'Verify your asset first': 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  'Sahkan aset dahulu': 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  'Already offered': 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  'Sudah ditawarkan': 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
};

/** For asset owners: the open project needs matched to their assets (answered from the database, no credits). */
export const ASSET_MATCH_STARTER = 'Which projects need my assets?';

/** The question about the asker's own income (profit distributed, rent received, or project results), for the roles that have one. */
export function earningsStarter(role: string): string | null {
  return factListStarter(role) ? 'How much have I earned?' : null;
}

/** The question that brings up the asker's fact list (answered from the database, no credits), or null for other roles. */
export function factListStarter(role: string): string | null {
  if (canInvest(role as UserRole)) return 'Which pools are open for investment?';
  if (role === 'Project Sponsor' || role === 'Project Manager') return 'Show the status of my projects';
  if (role === 'Asset Owner' || role === 'Asset Manager') return 'List my assets';
  return null;
}

/**
 * A fact-list answer: the heading and closing note from the server's text, and one card per pool, project or
 * asset. Labels and values come from the server in the language of the question.
 */
export const FactListCards: React.FC<{ content: string; facts: AiFactList; openLabel?: string; onOpen?: () => void; compact?: boolean; canOpenPage?: (page: string) => boolean; onOpenPage?: (page: string) => void }> = ({ content, facts, openLabel, onOpen, compact, canOpenPage, onOpenPage }) => {
  const { t } = useT();
  const paragraphs = content.split('\n\n');
  const heading = facts.items.length ? paragraphs[0] : '';
  const note = paragraphs[paragraphs.length - 1];
  const size = compact ? 'text-[11px]' : 'text-xs';
  return (
    <div className="space-y-2">
      {heading && <p className={`${compact ? 'text-xs' : 'text-sm'} font-bold`}>{t(heading)}</p>}
      {!facts.items.length && <p className={compact ? 'text-xs' : 'text-sm'}>{paragraphs[0]}</p>}
      {facts.items.map((item) => (
        <div key={item.id} className={`rounded-xl border p-2.5 ${item.kind === 'SUMMARY' ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className={`${size} truncate font-black text-slate-900 dark:text-white`}>{t(item.title)}</p>
              {item.subtitle && <p className="truncate text-[10px] text-slate-500">{item.subtitle}</p>}
            </div>
            {item.status && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black ${STATUS_STYLE[item.status] ?? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{item.status}</span>}
          </div>
          <dl className={`mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
            {item.fields.filter((field) => field.label && field.value).map((field) => (
              <React.Fragment key={field.label}>
                <dt className="text-slate-500">{t(field.label)}</dt>
                <dd className="font-semibold text-slate-800 dark:text-slate-200">{field.value}</dd>
              </React.Fragment>
            ))}
          </dl>
          {/* A work-queue card opens the screen it is decided on, when this role may open it. */}
          {item.open && onOpenPage && (canOpenPage?.(item.open.page) ?? true) && (
            <button type="button" onClick={() => onOpenPage(item.open!.page)} className={`${compact ? 'text-[10px]' : 'text-[11px]'} mt-1.5 font-black text-emerald-700 hover:underline dark:text-emerald-400`}>{item.open.label} →</button>
          )}
        </div>
      ))}
      {paragraphs.length > 1 && <p className="rounded-lg bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-800 dark:text-amber-300">{note}</p>}
      {onOpen && openLabel && facts.items.length > 0 && <button type="button" onClick={onOpen} className={`${size} font-black text-emerald-700 hover:underline dark:text-emerald-400`}>{openLabel} →</button>}
      <p className="text-[9px] text-slate-400">{new Date(facts.asOf).toLocaleString()}</p>
    </div>
  );
};
