import React, { useEffect, useState } from 'react';
import { Banknote, Building2, Clock, Coins, FolderKanban, Handshake, HandCoins, Hourglass, ListChecks, Wallet } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { useRBAC } from '../../rbac/RBACContext';
import { canInvest, canSubmitProject } from '../../rbac/menuVisibility';
import { formatProjectMoney } from '../sponsor/sponsorMoney';
import { MetricCard } from './MetricCard';
import { DashboardTask } from './dashboardTasks';
import { useT } from '../../mobile/i18n';

interface Card { label: string; value: string; sub: string; icon: React.ReactNode }

/** Which set of personal figures a role gets; NONE keeps the platform totals. */
export type PersonalKind = 'INVESTOR' | 'SPONSOR' | 'ASSET_OWNER' | 'REVIEWER' | 'NONE';
const REVIEWER_ROLES = ['Super Admin', 'Country Admin', 'Finance Officer', 'Risk Officer', 'Compliance Officer', 'Legal Officer', 'Shariah Reviewer', 'Shariah Advisor', 'Shariah Committee', 'KYC Officer', 'KYB Officer', 'Auditor', 'Settlement Officer'];

export function personalKind(role: string): PersonalKind {
  if (canInvest(role as never)) return 'INVESTOR';
  if (canSubmitProject(role as never) && role !== 'Super Admin' && role !== 'Country Admin') return 'SPONSOR';
  if (role === 'Asset Owner' || role === 'Asset Manager') return 'ASSET_OWNER';
  if (REVIEWER_ROLES.includes(role)) return 'REVIEWER';
  return 'NONE';
}

/** Amounts per currency, never added across currencies: "RM 5,000" or "RM 5,000 · USD 200". */
function money(rows: Array<{ amount: number; currency: string }>, fallback = 'MYR') {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount);
  if (!totals.size) return formatProjectMoney(0, fallback);
  return [...totals].map(([currency, amount]) => formatProjectMoney(amount, currency)).join(' · ');
}


/**
 * The signed-in user's own figures: an investor's money, a sponsor's projects and funding, an asset owner's assets,
 * a reviewer's queue. Each set loads on its own; a failure shows a dash rather than a wrong zero.
 */
export const PersonalNumbers: React.FC<{ tasks: DashboardTask[] | null }> = ({ tasks }) => {
  const { currentRole, tenantContext } = useRBAC();
  const kind = personalKind(currentRole);
  const { t } = useT();
  /** "1 pool" / "3 pools", in the reader's language. */
  const plural = (count: number, word: string) => (count === 1 ? t(`1 ${word}`) : t(`{count} ${word}s`, { count }));
  const [cards, setCards] = useState<Card[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const show = (next: Card[]) => { if (!cancelled) setCards(next); };
    setCards(null);
    if (kind === 'INVESTOR') {
      void Promise.all([apiClient.getInvestmentPositions().catch(() => null), apiClient.getMyDistributions().catch(() => null)]).then(([positions, profits]) => show([
        { label: t('Invested'), value: positions ? money(positions.map((p) => ({ amount: Number(p.capital), currency: p.currency }))) : '—', sub: positions ? t('{pools}, confirmed by Finance', { pools: plural(positions.filter((p) => Number(p.capital) > 0).length, 'pool') }) : t('Could not load'), icon: <Wallet className="w-5 h-5 text-emerald-500" /> },
        { label: t('Waiting to be confirmed'), value: positions ? money(positions.map((p) => ({ amount: Number(p.pendingAmount), currency: p.currency }))) : '—', sub: t('Orders Finance has not confirmed yet'), icon: <Hourglass className="w-5 h-5 text-amber-500" /> },
        { label: t('Profit received'), value: profits ? money(profits.filter((r) => r.paid).map((r) => ({ amount: Number(r.amount), currency: r.currency }))) : '—', sub: t('Paid to your bank'), icon: <Coins className="w-5 h-5 text-teal-500" /> },
        { label: t('Profit waiting for payout'), value: profits ? money(profits.filter((r) => !r.paid).map((r) => ({ amount: Number(r.amount), currency: r.currency }))) : '—', sub: t('Earned, not paid out yet'), icon: <Banknote className="w-5 h-5 text-blue-500" /> },
      ]));
    } else if (kind === 'SPONSOR') {
      void Promise.all([apiClient.getProjects().catch(() => null), apiClient.getPools().catch(() => [])]).then(([projects, pools]) => {
        if (!projects) { show([{ label: t('My projects'), value: '—', sub: t('Could not load'), icon: <FolderKanban className="w-5 h-5 text-amber-500" /> }]); return; }
        const own = projects.filter((project) => project.organisationId === tenantContext.organisationId);
        const ids = new Set(own.map((project) => project.projectId));
        const ownPools = pools.filter((pool) => ids.has(pool.projectId));
        const drafts = own.filter((p) => p.status === 'DRAFT').length;
        const inReview = own.filter((p) => p.status === 'DUE_DILIGENCE').length;
        const milestones = own.flatMap((project) => (project.milestones ?? []).map((m) => ({ ...m, currency: project.countryNode?.currency || 'MYR' })));
        const released = milestones.filter((m) => m.status === 'RELEASED');
        show([
          { label: t('My projects'), value: String(own.length), sub: t('{drafts} draft · {review} in due diligence · {later} approved or later', { drafts, review: inReview, later: own.length - drafts - inReview }), icon: <FolderKanban className="w-5 h-5 text-amber-500" /> },
          { label: t('Funds raised'), value: money(ownPools.map((pool) => ({ amount: Number(pool.raisedAmount ?? 0), currency: pool.currency }))), sub: ownPools.length ? t('of {target} target in {pools}', { target: money(ownPools.map((pool) => ({ amount: Number(pool.targetAmount ?? 0), currency: pool.currency }))), pools: plural(ownPools.length, 'pool') }) : t('No pool launched yet'), icon: <HandCoins className="w-5 h-5 text-emerald-500" /> },
          { label: t('Tranches released'), value: money(released.map((m) => ({ amount: Number(m.disbursementAmount), currency: m.currency }))), sub: t('{done} of {all}', { done: released.length, all: plural(milestones.filter((m) => Number(m.disbursementAmount) > 0).length, 'tranche') }), icon: <Banknote className="w-5 h-5 text-blue-500" /> },
        ]);
      });
    } else if (kind === 'ASSET_OWNER') {
      void Promise.all([apiClient.getAssets().catch(() => null), apiClient.getAssetEngagements().catch(() => null)]).then(([assets, engagements]) => {
        const active = (assets ?? []).filter((asset) => asset.status !== 'WITHDRAWN');
        show([
          { label: t('My assets'), value: assets ? String(active.length) : '—', sub: assets ? t('{verified} verified · {waiting} awaiting verification', { verified: active.filter((a) => a.status === 'VERIFIED').length, waiting: active.filter((a) => a.status === 'SUBMITTED').length }) : t('Could not load'), icon: <Building2 className="w-5 h-5 text-emerald-500" /> },
          { label: t('Partnerships approved'), value: engagements ? String(engagements.filter((e) => e.status === 'APPROVED').length) : '—', sub: engagements ? t('{count} under discussion or in review', { count: engagements.filter((e) => e.status === 'PROPOSED' || e.status === 'ACCEPTED').length }) : t('Could not load'), icon: <Handshake className="w-5 h-5 text-amber-500" /> },
        ]);
      });
    } else {
      setCards([]);
    }
    return () => { cancelled = true; };
  }, [kind, tenantContext.organisationId, t]);

  if (kind === 'NONE') return null;
  // Everyone with work gets "waiting for you" from the to-do list; reviewers also see how old the oldest item is.
  const waiting: Card = { label: t('Waiting for you'), value: tasks ? String(tasks.length) : '…', sub: tasks && tasks.length ? t('In your to-do list above') : t('Nothing waiting'), icon: <ListChecks className="w-5 h-5 text-amber-500" /> };
  const oldest = tasks?.filter((task) => task.at).map((task) => task.at!).sort()[0];
  const oldestDays = oldest ? Math.max(0, Math.floor((Date.now() - new Date(oldest).getTime()) / 86_400_000)) : null;
  const all: Card[] = kind === 'REVIEWER'
    ? [waiting, { label: t('Oldest waiting'), value: oldestDays === null ? '—' : oldestDays === 0 ? t('Today') : plural(oldestDays, 'day'), sub: oldestDays === null ? t('Nothing waiting') : t('Since it reached you'), icon: <Clock className="w-5 h-5 text-rose-500" /> }]
    : [...(cards ?? []), ...(kind === 'INVESTOR' ? [] : [waiting])];

  return (
    <section className="space-y-2">
      <p className="text-[11px] font-black uppercase tracking-wider text-slate-400">{t('Your numbers')}</p>
      {cards === null && kind !== 'REVIEWER'
        ? <div className="h-24 rounded-3xl bg-slate-100 dark:bg-slate-800 animate-pulse" aria-label={t('Loading your numbers')} />
        : <div className={`grid grid-cols-1 sm:grid-cols-2 ${all.length >= 4 ? 'lg:grid-cols-4' : all.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} gap-4`}>
            {all.map((card) => <MetricCard key={card.label} {...card} />)}
          </div>}
    </section>
  );
};
