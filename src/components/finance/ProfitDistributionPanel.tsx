import React, { useCallback, useEffect, useState } from 'react';
import { FileText, RefreshCw, X } from 'lucide-react';
import { apiClient, apiErrorMessage, DistributionPreview, PoolIncomeReceipt, SettlementDistribution, SettlementPool } from '../../services/apiClient';
import { BankStatementMatchPanel } from './BankStatementMatchPanel';
import { RefundQueuePanel } from './RefundQueuePanel';
import { useT } from '../../mobile/i18n';

type Section = 'pools' | 'income' | 'approve' | 'payouts' | 'statement' | 'refunds' | 'history';

const CARD = 'rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-5';
const INPUT = 'mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs';
const LABEL = 'block text-[11px] font-bold text-slate-500';
const PRIMARY = 'rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50';
const SECONDARY = 'rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50';
const ALERT = 'rounded-xl bg-rose-50 dark:bg-rose-500/10 p-3 text-xs font-bold text-rose-700 dark:text-rose-300';
const THEAD = 'bg-slate-50 dark:bg-slate-900/40 text-[10px] uppercase tracking-wider text-slate-400';
const today = () => new Date().toISOString().slice(0, 10);
const num = (value: number | string | null | undefined) => Number(value ?? 0);
/** The most recent quarter that has ended: the one normally reported and shared next. */
const lastEndedQuarter = () => { const now = new Date(); const quarter = Math.floor(now.getMonth() / 3); return quarter === 0 ? { year: now.getFullYear() - 1, quarter: 4 } : { year: now.getFullYear(), quarter }; };
const money = (currency: string, amount: number) => `${currency === 'MYR' ? 'RM' : currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const STATUS_LABEL: Record<string, string> = {
  CALCULATED: 'Calculated', PENDING_APPROVAL: 'Awaiting approval', APPROVED: 'Approved', REJECTED: 'Rejected', PROCESSING: 'Paying out',
  SETTLED: 'Paid', PARTIALLY_SETTLED: 'Partly paid', FAILED: 'A payout failed', CANCELLED: 'Cancelled',
};
const KIND_LABEL: Record<string, string> = { PROFIT: 'Profit', LOSS: 'Loss', ABSORBED: 'Absorbed by earlier losses' };
const PAYOUT_LABEL: Record<string, string> = { QUEUED: 'To send', SUBMITTED: 'Sent to bank', SETTLED: 'Paid', FAILED: 'Failed', REVERSED: 'Reversed' };
const ISSUE_LABEL: Record<string, string> = { NO_ACCOUNT: 'No payout account', NOT_VERIFIED: 'Account not verified', COOLING_OFF: 'Account in cooling-off period' };
const RECIPIENT_LABEL: Record<string, string> = { INVESTOR: 'Investor', BENEFICIARY: 'Beneficiary', PDP_COSTS: 'PDP: project costs paid back', PDP_PROFIT: 'PDP: its share of the profit', OWNER_RENT: 'Asset owner: Ijarah rent', OWNER_PROFIT: 'Asset owner: Musharakah share of profit' };
const INCOME_LABEL: Record<string, string> = { PENDING: 'Waiting for a second officer', CONFIRMED: 'Confirmed', REJECTED: 'Not confirmed' };

/**
 * Profit sharing on the web for the Settlement Officer (the same flow as the mini-app's Agihan tab): record the
 * project income that reached the trust account, let the server work out each investor's share for a period,
 * have another officer approve it, then record each bank transfer. The server checks every step and keeps the
 * ledger. Payout accounts are verified in Admin Center › Payout Account Verification.
 */
export const ProfitDistributionPanel: React.FC = () => {
  const { t } = useT();
  const [section, setSection] = useState<Section>('pools');
  const [distributions, setDistributions] = useState<SettlementDistribution[] | null>(null);
  const [income, setIncome] = useState<PoolIncomeReceipt[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    apiClient.getSettlementDistributions().then(setDistributions).catch((cause) => setError(apiErrorMessage(cause, t('Distributions could not be loaded.'))));
    apiClient.getPoolIncome().then(setIncome).catch((cause) => setError(apiErrorMessage(cause, t('Income records could not be loaded.'))));
  }, []);
  useEffect(load, [load]);
  const incomeToConfirm = income?.filter((item) => item.canConfirm).length ?? 0;
  const toApprove = distributions?.filter((item) => item.status === 'PENDING_APPROVAL') ?? [];
  const toPay = distributions?.filter((item) => ['APPROVED', 'PROCESSING', 'FAILED', 'PARTIALLY_SETTLED'].includes(item.status) && item.kind === 'PROFIT') ?? [];
  const sections: Array<[Section, string, number]> = [['pools', 'Pools', 0], ['income', 'Confirm income', incomeToConfirm], ['approve', 'Approve', toApprove.length], ['payouts', 'Pay out', toPay.length], ['statement', 'Bank statement', 0], ['refunds', 'Refunds', 0], ['history', 'All periods', 0]];

  return (
    <div className="space-y-4">
      <div className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-black text-slate-900 dark:text-white">{t('Profit distribution')}</h3>
            <p className="text-xs text-slate-500">{t('Record project income, share the profit by the akad, have another officer approve it, then pay each investor.')}</p>
          </div>
          <button type="button" onClick={load} className={`${SECONDARY} flex items-center gap-1.5`}><RefreshCw className="w-3.5 h-3.5" />{t('Refresh')}</button>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist">
          {sections.map(([value, text, count]) => (
            <button key={value} type="button" role="tab" aria-selected={section === value} onClick={() => setSection(value)} className={`relative px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${section === value ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}>
              {t(text)}
              {count > 0 && <span className="ml-1.5 inline-flex min-w-4.5 h-4.5 px-1 rounded-full bg-amber-400 text-emerald-950 text-[10px] font-black items-center justify-center">{count}</span>}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className={ALERT}>{error}</p>}
      {section === 'pools' && <PoolsSection onChanged={load} />}
      {section === 'income' && <IncomeSection items={income} onChanged={load} />}
      {section === 'approve' && <DistributionGrid items={toApprove} empty={t('No distribution is waiting for approval.')} onChanged={load} />}
      {section === 'payouts' && <DistributionGrid items={toPay} empty={t('No payout to make.')} onChanged={load} />}
      {section === 'statement' && <BankStatementMatchPanel onSettled={load} />}
      {section === 'refunds' && <RefundQueuePanel />}
      {section === 'history' && <HistoryTable items={distributions ?? []} />}
    </div>
  );
};

const PoolsSection: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const { t } = useT();
  const [pools, setPools] = useState<SettlementPool[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ pool: SettlementPool; mode: 'income' | 'period' } | null>(null);
  const load = useCallback(() => { setError(''); apiClient.getSettlementPools().then(setPools).catch((cause) => setError(apiErrorMessage(cause, t('Pools could not be loaded.')))); }, []);
  useEffect(load, [load]);
  const done = () => { setOpen(null); load(); onChanged(); };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className={`${CARD} space-y-3 min-w-0`}>
        {error && <p role="alert" className={ALERT}>{error}</p>}
        {!pools && !error && <p className="text-xs text-slate-500">{t('Loading...')}</p>}
        {pools?.length === 0 && <p className="text-xs text-slate-500">{t('No pool is full or closed yet, so there is no profit to share.')}</p>}
        {pools && pools.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-xs">
              <thead className={THEAD}><tr><th className="p-2.5">{t('Pool')}</th><th className="p-2.5 text-right">{t('Capital')}</th><th className="p-2.5 text-right">{t('Income recorded')}</th><th className="p-2.5 text-right">{t('Profit paid')}</th><th className="p-2.5 text-right">{t('Available')}</th><th className="p-2.5">{t('Last period')}</th><th className="p-2.5"></th></tr></thead>
              <tbody>
                {pools.map((pool) => (
                  <tr key={pool.poolId} className={`border-t border-slate-100 dark:border-slate-700 align-top ${open?.pool.poolId === pool.poolId ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''}`}>
                    <td className="p-2.5">
                      <p className="font-bold text-slate-800 dark:text-slate-100">{pool.poolName}</p>
                      <p className="text-[11px] text-slate-500">{pool.projectName} · {pool.akad}{pool.investorProfitSharePct !== null ? ` · ${t('investors {pct}%', { pct: pool.investorProfitSharePct })}` : ''} · {t('{count} investor(s)', { count: pool.investors })}</p>
                    </td>
                    <td className="p-2.5 text-right font-bold">{money(pool.currency, pool.capital)}</td>
                    <td className="p-2.5 text-right">
                      {money(pool.currency, pool.incomeRecorded)}
                      {(pool.incomePendingCount ?? 0) > 0 && <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{t('+ {amount} waiting to be confirmed', { amount: money(pool.currency, pool.incomePending ?? 0) })}</p>}
                    </td>
                    <td className="p-2.5 text-right">{money(pool.currency, pool.profitPaidOut)}</td>
                    <td className="p-2.5 text-right font-black text-emerald-700 dark:text-emerald-400">{money(pool.currency, pool.available)}</td>
                    <td className="p-2.5 text-[11px] text-slate-500">{pool.lastPeriod ? `${pool.lastPeriod.periodName} (${t(KIND_LABEL[pool.lastPeriod.kind] ?? pool.lastPeriod.kind)}, ${t(STATUS_LABEL[pool.lastPeriod.status] ?? pool.lastPeriod.status)})` : t('None yet')}</td>
                    <td className="p-2.5">
                      <div className="flex flex-col gap-1.5 min-w-30">
                        <button type="button" onClick={() => setOpen({ pool, mode: 'income' })} className={SECONDARY}>{t('Record income')}</button>
                        <button type="button" onClick={() => setOpen({ pool, mode: 'period' })} className={PRIMARY}>{t('New period')}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {open && (
        <div className={`${CARD} space-y-3 self-start`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white">{open.mode === 'income' ? t('Record project income received') : t('New period')}</h4>
              <p className="text-[11px] text-slate-500">{open.pool.poolName}</p>
            </div>
            <button type="button" onClick={() => setOpen(null)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer" aria-label={t('Close')}><X className="w-4 h-4" /></button>
          </div>
          {open.mode === 'income' ? <IncomeForm key={open.pool.poolId} pool={open.pool} onDone={done} /> : <PeriodForm key={open.pool.poolId} pool={open.pool} onDone={done} />}
        </div>
      )}
    </div>
  );
};

const IncomeForm: React.FC<{ pool: SettlementPool; onDone: () => void }> = ({ pool, onDone }) => {
  const { t } = useT();
  const [form, setForm] = useState({ amount: '', reference: '', receivedAt: today(), note: '' });
  const [proof, setProof] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    if (!proof) { setSaving(false); setError(t('Attach the bank\'s proof of the money received.')); return; }
    try { await apiClient.recordPoolIncome({ poolId: pool.poolId, amount: Number(form.amount), reference: form.reference, receivedAt: form.receivedAt, note: form.note || undefined }, proof); onDone(); } catch (cause) { setError(apiErrorMessage(cause, t('The income could not be recorded.'))); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <p className="text-[11px] text-slate-500">{t('Record only money that is in the trust account statement. Profit is paid out of this income, never out of investors\' capital.')}</p>
      <p className="text-[11px] text-slate-500">{t('Attach the bank\'s proof. Another Settlement Officer checks it and confirms the income before profit can be paid from it.')}</p>
      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>{t('Amount received ({currency})', { currency: pool.currency })}<input required type="number" min={0.01} step="0.01" value={form.amount} onChange={set('amount')} className={INPUT} /></label>
        <label className={LABEL}>{t('Date received')}<input required type="date" max={today()} value={form.receivedAt} onChange={set('receivedAt')} className={INPUT} /></label>
      </div>
      <label className={LABEL}>{t('Bank reference')}<input required minLength={3} maxLength={120} value={form.reference} onChange={set('reference')} className={INPUT} /></label>
      <label className={LABEL}>{t('Note (optional)')}<input maxLength={300} value={form.note} onChange={set('note')} className={INPUT} /></label>
      <label className={LABEL}>{t('Bank proof: statement page or credit advice (PDF, JPG or PNG, max 15 MB)')}<input required type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setProof(event.target.files?.[0] ?? null)} className={`${INPUT} file:mr-2 file:rounded-lg file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs`} /></label>
      {error && <p role="alert" className={ALERT}>{error}</p>}
      <button type="submit" disabled={saving || !proof} className={`${PRIMARY} w-full`}>{saving ? t('Saving...') : t('Record income')}</button>
    </form>
  );
};

/** A payee's bank account, or why their share will be held. */
const AccountLine: React.FC<{ destination: { provider: string; maskedReference: string | null } | null; issue: string | null }> = ({ destination, issue }) => {
  const { t } = useT();
  return destination
    ? <>{`${destination.provider} ${destination.maskedReference ?? ''}`}</>
    : <span className="text-amber-700 dark:text-amber-300 font-bold">{t(ISSUE_LABEL[issue ?? 'NO_ACCOUNT'])} · {t('held until verified')}</span>;
};

/** The settlement split's payees besides the investors: the PDP (costs and share) and the asset owners (rent or share). */
const SplitPayees: React.FC<{ preview: DistributionPreview; currency: string }> = ({ preview, currency }) => {
  const { t } = useT();
  const rows: Array<{ key: string; who: string; what: string; amount: number; destination: { provider: string; maskedReference: string | null } | null; issue: string | null }> = [];
  if (preview.pdp && preview.pdp.costs > 0) rows.push({ key: 'pdp-costs', who: preview.pdp.name, what: t('PDP: project costs paid back'), amount: preview.pdp.costs, destination: preview.pdp.destination, issue: preview.pdp.issue });
  if (preview.pdp && preview.pdp.profit > 0) rows.push({ key: 'pdp-profit', who: preview.pdp.name, what: t('PDP: its share of the profit'), amount: preview.pdp.profit, destination: preview.pdp.destination, issue: preview.pdp.issue });
  for (const owner of preview.owners ?? []) {
    if (owner.amount <= 0) continue;
    rows.push({ key: `${owner.kind}-${owner.engagementId}`, who: owner.name, what: owner.kind === 'RENT' ? t('Asset owner: Ijarah rent ({id})', { id: owner.engagementId }) : t('Asset owner: {pct}% of the manager\'s share ({id})', { pct: owner.sharePct ?? 0, id: owner.engagementId }), amount: owner.amount, destination: owner.destination, issue: owner.issue });
  }
  if (!rows.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-black">{t('PDP and asset owners')}</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-700">
        {rows.map((row) => (
          <li key={row.key} className="py-2 text-xs flex justify-between gap-3">
            <div className="min-w-0">
              <p className="font-bold truncate">{row.who}</p>
              <p className="text-[11px] text-slate-500">{row.what} · <AccountLine destination={row.destination} issue={row.issue} /></p>
            </div>
            <p className="font-black shrink-0">{money(currency, row.amount)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
};

const PeriodForm: React.FC<{ pool: SettlementPool; onDone: () => void }> = ({ pool, onDone }) => {
  const { t } = useT();
  const [form, setForm] = useState(lastEndedQuarter);
  const [preview, setPreview] = useState<DistributionPreview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLSelectElement>) => { setPreview(null); setForm((current) => ({ ...current, [key]: Number(event.target.value) })); };
  const figures = { poolId: pool.poolId, year: form.year, quarter: form.quarter };
  const years = Array.from({ length: 5 }, (_, index) => lastEndedQuarter().year - index);
  const work = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { setPreview(await apiClient.previewDistribution(figures)); } catch (cause) { setError(apiErrorMessage(cause, t('The figures could not be worked out.'))); } finally { setBusy(false); }
  };
  const send = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    const base = { projectId: pool.projectId, poolId: pool.poolId, organisationId: pool.organisationId, countryNodeId: pool.countryNodeId, currency: pool.currency, periodName: preview.periodName, year: form.year, quarter: form.quarter };
    try {
      const created = preview.kind === 'PROFIT'
        ? await apiClient.createDistribution({ ...base, totalAmount: preview.totalAmount, allocations: preview.investors.map((investor) => ({ beneficiaryUserId: investor.userId, destinationId: investor.destination?.id, amount: investor.amount })) })
        : await apiClient.recordPeriodResult(base);
      // Sent for approval straight away: another officer approves it.
      await apiClient.submitDistribution(created.id);
      onDone();
    } catch (cause) { setError(apiErrorMessage(cause, t('The distribution could not be created.'))); } finally { setBusy(false); }
  };
  const blocked = !preview || preview.problems.length > 0;
  // Under the settlement split the PDP sends all the income: its costs, the fee (from the profit) and every share are paid from it.
  const split = preview?.platformFeePct !== undefined;
  return (
    <div className="space-y-3">
      <form onSubmit={work} className="space-y-3">
        <p className="text-[11px] text-slate-500">{t('Revenue and costs come from the project\'s quarterly performance report, filled by the project and verified by an auditor. This pool takes its share by capital.')}</p>
        <div className="grid grid-cols-2 gap-2">
          <label className={LABEL}>{t('Year')}<select value={form.year} onChange={set('year')} className={INPUT}>{years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
          <label className={LABEL}>{t('Quarter')}<select value={form.quarter} onChange={set('quarter')} className={INPUT}>{[1, 2, 3, 4].map((quarter) => <option key={quarter} value={quarter}>Q{quarter}</option>)}</select></label>
        </div>
        <button type="submit" disabled={busy} className={`${SECONDARY} w-full`}>{t('Work out the shares')}</button>
      </form>
      {preview && (
        <div className="space-y-3 border-t border-slate-100 dark:border-slate-700 pt-3">
          {preview.report && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-3 text-[11px] space-y-1">
              <p className="font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" />{t('Q{quarter} {year} performance report, verified', { quarter: form.quarter, year: form.year })}</p>
              <p className="text-slate-600 dark:text-slate-300">{t('Project revenue {revenue} · costs {costs}', { revenue: money(pool.currency, preview.report.revenue), costs: money(pool.currency, preview.report.costs) })}</p>
              <p className="text-slate-600 dark:text-slate-300">{t('This pool\'s share by capital: {pct}%', { pct: preview.report.poolSharePct })}{preview.report.verifiedByName ? ` · ${t('verified by {name}', { name: preview.report.verifiedByName })}` : ''}</p>
            </div>
          )}
          <dl className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
            {([
              [split ? 'Income the PDP sends (pool revenue)' : 'Pool revenue', money(pool.currency, preview.grossRevenue)],
              [split ? 'Pool costs, paid back to the PDP' : 'Pool costs', money(pool.currency, preview.eligibleCosts)],
              ['Net result', money(pool.currency, preview.netResult)],
              ['Earlier losses not yet recovered', money(pool.currency, preview.unrecoveredLossBefore)],
              ['Recovered from this period', money(pool.currency, preview.lossOffset)],
              ['Profit to share', money(pool.currency, preview.distributableNet)],
              ...(split ? [[t('Platform fee ({pct}% of the profit to share)', { pct: preview.platformFeePct ?? 0 }), money(pool.currency, preview.platformFee ?? 0)] as [string, string]] : []),
              [t('Investors\' share ({pct}%)', { pct: preview.investorProfitSharePct }), money(pool.currency, preview.totalAmount)],
              ...(preview.managerProfit !== undefined ? [[split ? t('Manager\'s share ({pct}%), for the asset owner and the PDP', { pct: preview.managerSharePct ?? 0 }) : t('Manager\'s share ({pct}%), kept by the PDP', { pct: preview.managerSharePct ?? 0 }), money(pool.currency, preview.managerProfit)] as [string, string]] : []),
              ...(split ? [['Paid out of the income in all', money(pool.currency, preview.payoutTotal ?? 0)] as [string, string]] : []),
              ['Income available to pay', money(pool.currency, preview.funds.available)],
            ] as Array<[string, string]>).map(([term, value]) => <div key={term} className="flex justify-between gap-3 py-1.5"><dt className="text-slate-500">{t(term)}</dt><dd className="font-bold text-right">{value}</dd></div>)}
          </dl>
          <p className="text-xs font-black">{t(KIND_LABEL[preview.kind])}</p>
          {split && <SplitPayees preview={preview} currency={pool.currency} />}
          {preview.kind === 'PROFIT' && (
            <>
              {split && <p className="text-xs font-black">{t('Investors')}</p>}
              <ul className="divide-y divide-slate-100 dark:divide-slate-700 max-h-72 overflow-y-auto">
                {preview.investors.map((investor) => (
                  <li key={investor.userId} className="py-2 text-xs">
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold truncate">{investor.name}</p>
                        <p className="text-[11px] text-slate-500">{t('{pct}% of capital', { pct: investor.sharePct })} · <AccountLine destination={investor.destination} issue={investor.issue} /></p>
                      </div>
                      <p className="font-black shrink-0">{money(pool.currency, investor.amount)}</p>
                    </div>
                    {(investor.beneficiaries ?? []).filter((item) => item.amount > 0).map((item) => (
                      <div key={item.beneficiaryId} className="mt-1 ml-3 pl-2 border-l-2 border-emerald-200 dark:border-emerald-800 flex justify-between gap-3 text-[11px]">
                        <div className="min-w-0">
                          <p className="font-bold truncate">{t('To beneficiary {name} ({pct}%)', { name: item.name, pct: item.sharePct })}</p>
                          <p className="text-slate-500"><AccountLine destination={item.destination} issue={item.issue} /></p>
                        </div>
                        <p className="font-bold shrink-0">{money(pool.currency, item.amount)}</p>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(preview.heldCount ?? 0) > 0 && (split || preview.kind === 'PROFIT') && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('{count} payee(s) have no usable bank account yet. Their share is credited to them and held; the others are paid. Send it from Pay out once their account is verified.', { count: preview.heldCount ?? 0 })}</p>}
          {preview.problems.map((problem) => <p key={problem} className={ALERT}>{t(problem)}</p>)}
          {split && (preview.payoutTotal ?? 0) > preview.funds.available && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('Record all the income the PDP sent before paying out: approval can go ahead, but payment waits for the income.')}</p>}
          {!split && preview.kind === 'PROFIT' && preview.totalAmount > preview.funds.available && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('Record the project income before paying out: approval can go ahead, but payment waits for the income.')}</p>}
          <button type="button" disabled={busy || blocked} onClick={() => void send()} className={`${PRIMARY} w-full`}>{preview.kind === 'PROFIT' ? t('Send for approval') : t('Record the result and send for approval')}</button>
        </div>
      )}
      {error && <p role="alert" className={ALERT}>{error}</p>}
    </div>
  );
};

const DistributionGrid: React.FC<{ items: SettlementDistribution[]; empty: string; onChanged: () => void }> = ({ items, empty, onChanged }) => (
  items.length === 0
    ? <p className={`${CARD} text-xs text-slate-500`}>{empty}</p>
    : <div className="grid gap-4 lg:grid-cols-2">{items.map((item) => <DistributionCard key={item.id} item={item} onChanged={onChanged} />)}</div>
);

const DistributionCard: React.FC<{ item: SettlementDistribution; onChanged: () => void }> = ({ item, onChanged }) => {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState('');
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [proofs, setProofs] = useState<Record<string, File | null>>({});
  const [failing, setFailing] = useState<string | null>(null);
  const act = async (call: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await call(); onChanged(); } catch (cause) { setError(apiErrorMessage(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };

  return (
    <section className={`${CARD} space-y-3`}>
      <div>
        <p className="text-sm font-black text-slate-900 dark:text-white">{item.poolName ?? item.projectId} · {item.periodName}</p>
        <p className="text-[11px] text-slate-500">{t(KIND_LABEL[item.kind] ?? item.kind)} · {t(STATUS_LABEL[item.status] ?? item.status)} · {t('by {name}', { name: item.createdByName ?? item.createdBy })}</p>
      </div>
      {item.performanceReportId
        ? <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" />{t('Figures from the verified {period} performance report · this pool\'s share {pct}%', { period: item.periodName, pct: num(item.poolSharePct) })}</p>
        : item.kind === 'PROFIT' && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('Figures entered by hand (made before verified reports were required).')}</p>}
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        {(item.platformFeePct !== null && item.platformFeePct !== undefined
          ? [['Income from the PDP', num(item.grossRevenue)], [t('Platform fee ({pct}%)', { pct: num(item.platformFeePct) }), num(item.platformFee)], ['Costs paid back to the PDP', num(item.pdpCostRepayment)], ['Recovered losses', num(item.lossOffset)], ['To investors', num(item.totalAmount)], ['To asset owners', num(item.ownerPayout)], ['PDP\'s share', num(item.pdpProfit)]] as Array<[string, number]>
          : [['Gross revenue', num(item.grossRevenue)], ['Eligible costs', num(item.eligibleCosts)], ['Recovered losses', num(item.lossOffset)], ['To investors', num(item.totalAmount)], ...(item.managerProfit !== null && item.managerProfit !== undefined ? [['Manager\'s share (kept by the PDP)', num(item.managerProfit)]] : [])] as Array<[string, number]>).map(([term, value]) => (
          <div key={term} className="rounded-xl bg-slate-50 dark:bg-slate-900/40 p-2"><dt className="text-[10px] text-slate-500">{t(term)}</dt><dd className="font-black">{money(item.currency, value)}</dd></div>
        ))}
      </dl>
      {item.allocations.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-left text-xs">
            <thead className={THEAD}><tr><th className="p-2">{t('Paid to')}</th><th className="p-2 text-right">{t('Amount')}</th><th className="p-2">{t('Payout')}</th></tr></thead>
            <tbody>
              {item.allocations.map((allocation) => {
                const instruction = allocation.payoutInstruction;
                return (
                  <tr key={allocation.id} className="border-t border-slate-100 dark:border-slate-700 align-top">
                    <td className="p-2">
                      <p className="font-bold">{allocation.estateBeneficiaryName ?? allocation.beneficiaryName ?? allocation.beneficiaryUserId}</p>
                      {allocation.recipientType && allocation.recipientType !== 'INVESTOR' && <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{allocation.recipientType === 'BENEFICIARY' ? t('Beneficiary of {name}', { name: allocation.beneficiaryName ?? allocation.beneficiaryUserId }) : t(RECIPIENT_LABEL[allocation.recipientType])}</p>}
                      <p className="text-[11px] text-slate-500">{allocation.destination ? `${allocation.destination.provider} ${allocation.destination.maskedReference}${allocation.destination.accountHolder ? ` · ${allocation.destination.accountHolder}` : ''}` : t('No verified bank account yet: held until there is one')}</p>
                    </td>
                    <td className="p-2 text-right font-black">{money(item.currency, num(allocation.amount))}</td>
                    <td className="p-2 min-w-52.5 space-y-1.5">
                      {allocation.status === 'HELD' && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-black text-amber-700 dark:text-amber-300">{t('Held: waiting for a verified bank account')}</p>
                          <button type="button" disabled={busy} onClick={() => void act(() => apiClient.releaseHeldShare(allocation.id))} className={SECONDARY}>{t('Send now')}</button>
                        </div>
                      )}
                      {instruction && <p className={`text-[11px] font-black ${instruction.status === 'SETTLED' ? 'text-emerald-700 dark:text-emerald-400' : instruction.status === 'FAILED' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300'}`}>{t(PAYOUT_LABEL[instruction.status])}{instruction.providerReference ? ` · ${instruction.providerReference}` : ''}{instruction.failureReason ? ` · ${instruction.failureReason}` : ''}</p>}
                      {instruction?.status === 'QUEUED' && (
                        <div className="flex gap-1.5">
                          <input value={refs[instruction.id] ?? ''} onChange={(event) => setRefs((current) => ({ ...current, [instruction.id]: event.target.value }))} placeholder={t('Bank transfer reference')} className={`${INPUT} mt-0 flex-1`} />
                          <button type="button" disabled={busy || (refs[instruction.id] ?? '').trim().length < 3} onClick={() => void act(() => apiClient.submitPayout(instruction.id, refs[instruction.id].trim()))} className={PRIMARY}>{t('Sent')}</button>
                        </div>
                      )}
                      {instruction?.status === 'SUBMITTED' && failing !== instruction.id && (
                        <div className="space-y-1.5">
                          {instruction.canSettle === false
                            ? <p className="text-[11px] font-bold text-slate-500">{t('You marked this sent. Another settlement officer confirms the money arrived.')}</p>
                            : (
                              <label className="block text-[10px] font-bold text-slate-500">{t('Bank\'s proof of payment')}
                                <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => { const file = event.target.files?.[0]; setProofs((current) => ({ ...current, [instruction.id]: file ?? null })); }} className="mt-0.5 block w-full text-[11px] file:mr-2 file:rounded-lg file:border-0 file:bg-slate-100 file:px-2 file:py-1" />
                              </label>
                            )}
                          <div className="flex gap-1.5">
                            {instruction.canSettle !== false && <button type="button" disabled={busy || !proofs[instruction.id]} onClick={() => void act(() => apiClient.settlePayout(instruction.id, proofs[instruction.id]!))} className={PRIMARY}>{t('Money received')}</button>}
                            <button type="button" disabled={busy} onClick={() => { setFailing(instruction.id); setComment(''); }} className={SECONDARY}>{t('Failed')}</button>
                          </div>
                        </div>
                      )}
                      {instruction?.status === 'SETTLED' && (instruction.hasProof
                        ? <button type="button" onClick={() => void apiClient.openPayoutProof(instruction.id).catch((cause) => setError(apiErrorMessage(cause, t('The proof could not be opened.'))))} className={`${SECONDARY} flex items-center gap-1.5`}><FileText className="w-3.5 h-3.5" />{t('Open proof')}</button>
                        : instruction.settlementNote ? <p className="text-[11px] text-slate-500">{instruction.settlementNote}</p> : null)}
                      {instruction && failing === instruction.id && (
                        <div className="space-y-1.5">
                          <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder={t('Why it failed (e.g. account closed)')} className={`${INPUT} mt-0`} />
                          <div className="flex gap-1.5">
                            <button type="button" disabled={busy || comment.trim().length < 3} onClick={() => void act(async () => { await apiClient.failPayout(instruction.id, comment.trim()); setFailing(null); })} className={PRIMARY}>{t('Record failure')}</button>
                            <button type="button" onClick={() => setFailing(null)} className={SECONDARY}>{t('Cancel')}</button>
                          </div>
                        </div>
                      )}
                      {(instruction?.status === 'FAILED' || instruction?.status === 'REVERSED') && <button type="button" disabled={busy} onClick={() => void act(() => apiClient.retryPayout(instruction.id))} className={SECONDARY}>{t('Try again')}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {item.status === 'PENDING_APPROVAL' && !item.canApprove && <p className="text-[11px] font-bold text-slate-500">{t('Another settlement officer must approve this.')}</p>}
      {item.canApprove && !rejecting && (
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => void act(() => apiClient.approveDistribution(item.id))} className={PRIMARY}>{t('Approve')}</button>
          <button type="button" disabled={busy} onClick={() => { setRejecting(true); setComment(''); }} className={SECONDARY}>{t('Reject')}</button>
        </div>
      )}
      {rejecting && (
        <div className="flex flex-wrap gap-2">
          <input value={comment} onChange={(event) => setComment(event.target.value)} placeholder={t('Reason for rejecting')} className={`${INPUT} mt-0 flex-1 min-w-50`} />
          <button type="button" disabled={busy || comment.trim().length < 3} onClick={() => void act(() => apiClient.rejectDistribution(item.id, comment.trim()))} className={PRIMARY}>{t('Reject')}</button>
          <button type="button" onClick={() => setRejecting(false)} className={SECONDARY}>{t('Cancel')}</button>
        </div>
      )}
      {item.status === 'APPROVED' && <button type="button" disabled={busy} onClick={() => void act(() => apiClient.processDistribution(item.id))} className={PRIMARY}>{t('Start paying out')}</button>}
      {error && <p role="alert" className={ALERT}>{error}</p>}
    </section>
  );
};

/** Income recorded with the bank's proof. A different Settlement Officer opens the proof and confirms or rejects it. */
const IncomeSection: React.FC<{ items: PoolIncomeReceipt[] | null; onChanged: () => void }> = ({ items, onChanged }) => {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const act = async (call: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await call(); setRejecting(null); onChanged(); } catch (cause) { setError(apiErrorMessage(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };
  if (!items) return <p className={`${CARD} text-xs text-slate-500`}>{t('Loading...')}</p>;
  const sorted = [...items].sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING'));
  return (
    <div className={`${CARD} space-y-3`}>
      <p className="text-[11px] text-slate-500">{t('Open the proof and check the amount, date, reference and that it reached the trust account. Income counts towards profit only once you confirm it. You cannot confirm income you recorded yourself.')}</p>
      {error && <p role="alert" className={ALERT}>{error}</p>}
      {sorted.length === 0 ? <p className="text-xs text-slate-500">{t('No income recorded yet.')}</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-left text-xs">
            <thead className={THEAD}><tr><th className="p-2.5">{t('Pool')}</th><th className="p-2.5 text-right">{t('Amount')}</th><th className="p-2.5">{t('Bank reference')}</th><th className="p-2.5">{t('Recorded by')}</th><th className="p-2.5">{t('Status')}</th><th className="p-2.5"></th></tr></thead>
            <tbody>
              {sorted.map((item) => (
                <tr key={item.id} className="border-t border-slate-100 dark:border-slate-700 align-top">
                  <td className="p-2.5"><p className="font-bold">{item.poolName ?? item.poolId}</p><p className="text-[11px] text-slate-500">{t('Received {date}', { date: item.receivedAt.slice(0, 10) })}{item.note ? ` · ${item.note}` : ''}</p></td>
                  <td className="p-2.5 text-right font-black">{money(item.currency, num(item.amount))}</td>
                  <td className="p-2.5 font-mono">{item.reference}</td>
                  <td className="p-2.5 text-slate-500">{item.recordedByName ?? item.recordedBy}</td>
                  <td className="p-2.5">
                    <p className={`font-bold ${item.status === 'CONFIRMED' ? 'text-emerald-700 dark:text-emerald-400' : item.status === 'REJECTED' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300'}`}>{t(INCOME_LABEL[item.status])}</p>
                    {item.status === 'CONFIRMED' && item.confirmedByName && <p className="text-[11px] text-slate-500">{t('by {name}', { name: item.confirmedByName })}</p>}
                    {item.status === 'REJECTED' && <p className="text-[11px] text-slate-500">{item.rejectedByName ? `${t('by {name}', { name: item.rejectedByName })}: ` : ''}{item.rejectionReason}</p>}
                  </td>
                  <td className="p-2.5 min-w-56 space-y-1.5">
                    <button type="button" onClick={() => void apiClient.openPoolIncomeProof(item.id).catch((cause) => setError(apiErrorMessage(cause, t('The proof could not be opened.'))))} className={`${SECONDARY} flex items-center gap-1.5`}><FileText className="w-3.5 h-3.5" />{t('Open proof')}</button>
                    {item.status === 'PENDING' && !item.canConfirm && <p className="text-[11px] font-bold text-slate-500">{t('Another settlement officer must confirm this.')}</p>}
                    {item.canConfirm && rejecting !== item.id && (
                      <div className="flex gap-1.5">
                        <button type="button" disabled={busy} onClick={() => void act(() => apiClient.confirmPoolIncome(item.id))} className={PRIMARY}>{t('Confirm')}</button>
                        <button type="button" disabled={busy} onClick={() => { setRejecting(item.id); setReason(''); }} className={SECONDARY}>{t('Reject')}</button>
                      </div>
                    )}
                    {rejecting === item.id && (
                      <div className="space-y-1.5">
                        <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('What does not match (e.g. amount on the statement is different)')} className={`${INPUT} mt-0`} />
                        <div className="flex gap-1.5">
                          <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void act(() => apiClient.rejectPoolIncome(item.id, reason.trim()))} className={PRIMARY}>{t('Reject')}</button>
                          <button type="button" onClick={() => setRejecting(null)} className={SECONDARY}>{t('Cancel')}</button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const HistoryTable: React.FC<{ items: SettlementDistribution[] }> = ({ items }) => {
  const { t } = useT();
  return (
  <div className={CARD}>
    {items.length === 0 ? <p className="text-xs text-slate-500">{t('No distribution yet.')}</p> : (
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
        <table className="w-full text-left text-xs">
          <thead className={THEAD}><tr><th className="p-2.5">{t('Pool')}</th><th className="p-2.5">{t('Period')}</th><th className="p-2.5">{t('Result')}</th><th className="p-2.5">{t('Status')}</th><th className="p-2.5 text-right">{t('To investors')}</th><th className="p-2.5">{t('Created by')}</th></tr></thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-t border-slate-100 dark:border-slate-700">
                <td className="p-2.5 font-bold">{item.poolName ?? item.projectId}</td>
                <td className="p-2.5">{item.periodName}</td>
                <td className="p-2.5">{t(KIND_LABEL[item.kind] ?? item.kind)}</td>
                <td className="p-2.5">{t(STATUS_LABEL[item.status] ?? item.status)}</td>
                <td className="p-2.5 text-right font-bold">{money(item.currency, num(item.totalAmount))}</td>
                <td className="p-2.5 text-slate-500">{item.createdByName ?? item.createdBy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
  );
};
