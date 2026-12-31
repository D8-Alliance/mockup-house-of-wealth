import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Building2, ChevronRight, Plus, RefreshCw } from 'lucide-react';
import { AgreementDetail, AgreementStatus, apiClient, DepositKind, AssetLeaseView, AvailableUnit, LeasableAsset, LeasableUnitInput, LeasableUnitView, LeaseUtilityRow, MyLeasableUnit, UtilityChargeKind, UtilityDepositRules } from '../../services/apiClient';
import { useRBAC } from '../../rbac/RBACContext';
import { LEASE_OWNER_ROLES, LEASE_REVIEWER_ROLES, LEASE_TENANT_ROLES, USER_ADMIN_ROLES } from '../mobileRoles';
import { useT } from '../i18n';
import { LeaseReport } from './LeaseReport';
import { LeaseCollections, LeaseReminderLetters } from './LeaseCollections';

type Section = 'units' | 'find' | 'leases' | 'review' | 'report' | 'collections' | 'deposits';

const STATUS_LABEL: Record<string, string> = {
  PROPOSED: 'Under discussion', ACCEPTED: 'Awaiting Legal and Shariah approval', APPROVED: 'Approved', DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn', REJECTED: 'Rejected', ENDED: 'Ended',
};
const STATUS_STYLE: Record<string, string> = {
  PROPOSED: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  ACCEPTED: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  APPROVED: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  DECLINED: 'bg-slate-500/10 text-slate-500', WITHDRAWN: 'bg-slate-500/10 text-slate-500', ENDED: 'bg-slate-500/10 text-slate-500',
  REJECTED: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
};
const RENT_LABEL: Record<string, string> = { DUE: 'Due', RECORDED: 'Awaiting Accounts confirmation', PAID: 'Paid', OVERDUE: 'Overdue' };
const RENT_STYLE: Record<string, string> = { DUE: 'text-slate-500', RECORDED: 'text-amber-700 dark:text-amber-400', PAID: 'text-emerald-700 dark:text-emerald-400', OVERDUE: 'text-rose-700 dark:text-rose-400' };

const card = 'rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4';
const input = 'mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-3 text-sm font-bold text-slate-900 dark:text-white';
const primary = 'w-full in-[.leasing-web]:w-auto in-[.leasing-web]:px-5 in-[.leasing-web]:py-2.5 rounded-xl bg-emerald-600 py-3 text-sm font-black text-white disabled:opacity-50';
const secondary = 'w-full in-[.leasing-web]:w-auto in-[.leasing-web]:px-5 in-[.leasing-web]:py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 py-3 text-sm font-black disabled:opacity-50';
const today = () => new Date().toISOString().slice(0, 10);
const errorText = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback);

/** An error, in Malay when the server's English wording is known. */
/** The review-progress sentence with each marked word shown as a coloured badge: green when done, amber while pending. */
function reviewProgress(sentence: string, done: Record<string, boolean>, doneText: string, pendingText: string): React.ReactNode {
  return sentence.split('\u0001').map((part, index) => {
    if (index % 2 === 0) return part;
    const ok = done[part];
    return <span key={part} className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-black align-middle ${ok ? 'bg-emerald-600 text-white' : 'bg-amber-400 text-amber-950'}`}>{ok ? doneText : pendingText}</span>;
  });
}

const ErrorNote: React.FC<{ text: string }> = ({ text }) => {
  const { serverText } = useT();
  return <p role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-500/10 p-3 text-xs font-bold text-rose-700 dark:text-rose-300">{serverText(text)}</p>;
};

/** True on the web portal: the same screens laid out for a wide screen (title bar, summary, tables, two columns). */
const WebLayout = React.createContext(false);
const useWeb = () => React.useContext(WebLayout);
const th = 'px-4 py-3';
const td = 'px-4 py-3 align-top';
const table = 'overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800';
const headRow = 'text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-700';
const bodyRow = 'border-b border-slate-100 dark:border-slate-700/60 last:border-0';
const pill = (active: boolean) => `px-4 py-2 rounded-full text-xs font-bold border cursor-pointer ${active ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`;
const SummaryCards: React.FC<{ items: Array<[string, React.ReactNode]> }> = ({ items }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
    {items.map(([label, value]) => (
      <div key={label} className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
        <div className="text-xl font-black text-slate-900 dark:text-white mt-1 wrap-break-word">{value}</div>
      </div>
    ))}
  </div>
);

/**
 * Direct leasing without a project: an asset owner lists a unit of a verified asset (a floor, a shop lot, the
 * whole asset), a verified company asks to rent it, the two agree the rent, deposit and term, and Legal and
 * Shariah approve the Ijarah. The rent is paid to the owner's bank account and the owner records it here.
 */
export const MobileLeasing: React.FC<{ web?: boolean }> = ({ web = false }) => <WebLayout.Provider value={web}><LeasingScreens /></WebLayout.Provider>;

const LeasingScreens: React.FC = () => {
  const { t } = useT();
  const web = useWeb();
  const { currentRole } = useRBAC();
  const isOwner = LEASE_OWNER_ROLES.includes(currentRole);
  const isTenant = LEASE_TENANT_ROLES.includes(currentRole);
  const isReviewer = LEASE_REVIEWER_ROLES.includes(currentRole);
  const sections: Array<[Section, string]> = [
    ...(isOwner ? [['units', t('My units')] as [Section, string]] : []),
    ...(isTenant ? [['find', t('Find space')] as [Section, string]] : []),
    ...(isReviewer ? [['review', t('To review')] as [Section, string]] : []),
    ['leases', isReviewer && !isOwner && !isTenant ? t('All leases') : t('Leases')],
    ...(isOwner ? [['collections', t('Collection')] as [Section, string]] : []),
    ...(isOwner ? [['report', t('Report')] as [Section, string]] : []),
    ...(USER_ADMIN_ROLES.includes(currentRole) ? [['deposits', t('Utility deposit')] as [Section, string]] : []),
  ];
  const [section, setSection] = useState<Section>(sections[0][0]);
  const [openLease, setOpenLease] = useState<string | null>(null);
  const [renting, setRenting] = useState<AvailableUnit | null>(null);

  if (openLease) return <LeaseDetail key={openLease} id={openLease} onBack={() => setOpenLease(null)} onOpen={setOpenLease} />;
  if (renting) return <RentRequest unit={renting} onBack={() => setRenting(null)} onSent={(lease) => { setRenting(null); setOpenLease(lease.id); }} />;

  return (
    <div className={web ? 'space-y-6' : 'space-y-4'}>
      <div>
        <h1 className={web ? 'text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight' : 'text-lg font-black'}>{t('Leasing')}</h1>
        <p className={web ? 'text-sm text-slate-500 dark:text-slate-400' : 'text-xs text-slate-500'}>{t('Rent space in a verified asset directly under Ijarah, without a project.')}</p>
      </div>
      {web && sections.length > 1 && (
        <div className="flex gap-1.5 flex-wrap" role="tablist">
          {sections.map(([value, text]) => <button key={value} type="button" role="tab" aria-selected={section === value} onClick={() => setSection(value)} className={pill(section === value)}>{text}</button>)}
        </div>
      )}
      {!web && sections.length > 1 && (
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${sections.length}, minmax(0, 1fr))` }} role="tablist">
          {sections.map(([value, text]) => (
            <button key={value} type="button" role="tab" aria-selected={section === value} onClick={() => setSection(value)} className={`py-2.5 px-1 rounded-xl text-xs font-black border ${section === value ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-600'}`}>{text}</button>
          ))}
        </div>
      )}
      {section === 'units' && <OwnerUnits />}
      {section === 'report' && <LeaseReport />}
      {section === 'collections' && <LeaseCollections />}
      {section === 'deposits' && <UtilityDepositSettings />}
      {section === 'find' && <FindSpace onRent={setRenting} />}
      {section === 'review' && <LeaseList filter={(lease) => lease.canReview} empty={t('No lease is waiting for your review.')} onOpen={setOpenLease} />}
      {section === 'leases' && <LeaseList empty={isTenant ? t('Your company has no lease or request yet. Find space to ask for one.') : t('No lease yet.')} onOpen={setOpenLease} />}
    </div>
  );
};

/** Formats an amount in the account's language: "RM 25,500.00". */
function useMoney() {
  const { locale } = useT();
  return (currency: string, amount: number) => `${currency === 'MYR' ? 'RM' : currency} ${amount.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const OwnerUnits: React.FC = () => {
  const { t } = useT();
  const money = useMoney();
  const [data, setData] = useState<{ assets: LeasableAsset[]; units: MyLeasableUnit[] } | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<MyLeasableUnit | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => { setError(''); apiClient.getMyLeasableUnits().then(setData).catch((cause) => setError(errorText(cause, t('Your units could not be loaded.')))); }, [t]);
  useEffect(load, [load]);

  const toggle = async (unit: MyLeasableUnit) => {
    setBusy(unit.id);
    try { await apiClient.updateLeasableUnit(unit.id, { status: unit.status === 'LISTED' ? 'WITHDRAWN' : 'LISTED' }); load(); } catch (cause) { setError(errorText(cause, t('The unit could not be changed.'))); } finally { setBusy(''); }
  };

  const web = useWeb();
  if (web && data && !adding && !editing) {
    const leased = data.units.filter(unit => unit.occupiedUntil).length;
    const waiting = data.units.reduce((total, unit) => total + unit.requests, 0);
    return (
      <div className="space-y-6">
        <SummaryCards items={[[t('Units'), data.units.length], [t('Listed'), data.units.filter(unit => unit.status === 'LISTED').length], [t('Leased'), leased], [t('Requests waiting'), waiting]]} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          {data.assets.length === 0 ? <p className="text-sm text-slate-500">{t('Only a verified asset can be leased out. Register your asset and have it verified on the web portal first.')}</p> : <span />}
          {data.assets.length > 0 && <button type="button" onClick={() => setAdding(true)} className={`${primary} flex items-center justify-center gap-1.5`}><Plus className="w-4 h-4" />{t('Add a unit for rent')}</button>}
        </div>
        {error && <ErrorNote text={error} />}
        {data.units.length === 0 && data.assets.length > 0 && <p className="text-sm text-slate-500">{t('No unit listed yet. A unit can be a floor, a shop lot, a bay or the whole asset.')}</p>}
        {data.units.length > 0 && (
          <div className={table}>
            <table className="w-full text-sm">
              <thead><tr className={headRow}><th className={th}>{t('Unit')}</th><th className={`${th} text-right`}>{t('Rent a month')}</th><th className={th}>{t('Deposits')}</th><th className={th}>{t('Status')}</th><th className={th} /></tr></thead>
              <tbody>
                {data.units.map(unit => (
                  <tr key={unit.id} className={bodyRow}>
                    <td className={td}>
                      <div className="font-bold text-slate-900 dark:text-white">{unit.label}</div>
                      <div className="text-[11px] text-slate-400">{unit.asset.name}{unit.floorArea ? ` · ${unit.floorArea.toLocaleString()} ${unit.floorAreaUnit === 'SQM' ? t('sq m') : t('sq ft')}` : ''} · {t('at least {months} months', { months: unit.minTermMonths })}</div>
                    </td>
                    <td className={`${td} text-right font-bold whitespace-nowrap`}>{money(unit.currency, unit.monthlyRent)}</td>
                    <td className={td}><div className="text-xs">{t('deposit {months} months', { months: unit.depositMonths })}</div><UnitDeposits unit={unit} /></td>
                    <td className={td}>
                      <span className={`text-[10px] font-black rounded-full px-2 py-0.5 whitespace-nowrap ${unit.status === 'LISTED' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-slate-500/10 text-slate-500'}`}>{unit.status === 'LISTED' ? t('Listed') : t('Not listed')}</span>
                      {unit.occupiedUntil && <div className="mt-1 text-[11px] font-bold text-sky-700 dark:text-sky-300">{t('Leased until {date}', { date: unit.occupiedUntil })}</div>}
                      {unit.requests > 0 && <div className="mt-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('{count} request(s) waiting for your answer: see Leases.', { count: unit.requests })}</div>}
                    </td>
                    <td className={`${td} text-right whitespace-nowrap`}>
                      <button type="button" onClick={() => setEditing(unit)} className="text-xs font-black text-emerald-700 dark:text-emerald-400 mr-4">{t('Edit terms')}</button>
                      <button type="button" disabled={busy === unit.id} onClick={() => toggle(unit)} className="text-xs font-black text-slate-500 disabled:opacity-50">{unit.status === 'LISTED' ? t('Stop listing') : t('List again')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }
  if ((adding || editing) && data) return <UnitForm assets={data.assets} unit={editing ?? undefined} onDone={(saved) => { setAdding(false); setEditing(null); if (saved) load(); }} />;
  return (
    <div className="space-y-3">
      {error && <ErrorNote text={error} />}
      {!data && !error && <p className="text-sm text-slate-500">{t('Loading...')}</p>}
      {data && (
        <>
          {data.assets.length === 0
            ? <p className={`${card} text-xs text-slate-500`}>{t('Only a verified asset can be leased out. Register your asset and have it verified on the web portal first.')}</p>
            : <button type="button" onClick={() => setAdding(true)} className={`${primary} flex items-center justify-center gap-1.5`}><Plus className="w-4 h-4" />{t('Add a unit for rent')}</button>}
          {data.units.length === 0 && data.assets.length > 0 && <p className="text-xs text-slate-500">{t('No unit listed yet. A unit can be a floor, a shop lot, a bay or the whole asset.')}</p>}
          {data.units.map(unit => (
            <section key={unit.id} className={`${card} space-y-2`}>
              <div className="flex items-start gap-2">
                <Building2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black">{unit.label}</p>
                  <p className="text-[11px] text-slate-500">{unit.asset.name}{unit.floorArea ? ` · ${unit.floorArea.toLocaleString()} ${unit.floorAreaUnit === 'SQM' ? t('sq m') : t('sq ft')}` : ''}</p>
                </div>
                <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${unit.status === 'LISTED' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-slate-500/10 text-slate-500'}`}>{unit.status === 'LISTED' ? t('Listed') : t('Not listed')}</span>
              </div>
              <p className="text-xs"><span className="font-black">{t('{amount} a month', { amount: money(unit.currency, unit.monthlyRent) })}</span> · {t('deposit {months} months', { months: unit.depositMonths })} · {t('at least {months} months', { months: unit.minTermMonths })}</p>
              <UnitDeposits unit={unit} />
              {unit.occupiedUntil && <p className="text-xs font-bold text-sky-700 dark:text-sky-300">{t('Leased until {date}', { date: unit.occupiedUntil })}</p>}
              {unit.requests > 0 && <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{t('{count} request(s) waiting for your answer: see Leases.', { count: unit.requests })}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setEditing(unit)} className={secondary}>{t('Edit terms')}</button>
                <button type="button" disabled={busy === unit.id} onClick={() => toggle(unit)} className={secondary}>{unit.status === 'LISTED' ? t('Stop listing') : t('List again')}</button>
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
};

/**
 * What is rented out decides the form: space in a building (a floor, a lot) has a floor area, utility and
 * renovation deposits and bills; land has an area only; a vehicle, machine or piece of equipment is rented whole.
 */
type LeaseKind = 'space' | 'land' | 'movable';
const leaseKind = (assetType: string | undefined): LeaseKind => (assetType === 'BUILDING' ? 'space' : assetType === 'LAND' ? 'land' : 'movable');

/** Adds a unit, or with `unit` changes its terms; leases already requested keep the terms they were made on. */
const UnitForm: React.FC<{ assets: LeasableAsset[]; unit?: MyLeasableUnit; onDone: (saved: boolean) => void }> = ({ assets, unit, onDone }) => {
  const { t } = useT();
  const firstKind = leaseKind(assets[0]?.assetType);
  const [form, setForm] = useState(unit
    ? { assetId: unit.assetId, label: unit.label, floorArea: unit.floorArea ? String(unit.floorArea) : '', floorAreaUnit: unit.floorAreaUnit, monthlyRent: String(unit.monthlyRent), depositMonths: String(unit.depositMonths), utilityDepositMonths: String(unit.utilityDepositMonths), renovationDeposit: String(unit.renovationDeposit), utilitiesPaidBy: unit.utilitiesPaidBy as string, minTermMonths: String(unit.minTermMonths), availableFrom: unit.availableFrom ?? '', permittedUse: unit.permittedUse, description: unit.description }
    : { assetId: assets[0]?.id ?? '', label: firstKind === 'movable' ? assets[0]?.name ?? '' : '', floorArea: '', floorAreaUnit: firstKind === 'land' ? 'SQM' : 'SQFT', monthlyRent: '', depositMonths: '2', utilityDepositMonths: firstKind === 'space' ? String(assets[0]?.utilityDepositMonths ?? 1) : '0', renovationDeposit: '0', utilitiesPaidBy: 'TENANT_DIRECT', minTermMonths: firstKind === 'movable' ? '1' : '12', availableFrom: '', permittedUse: '', description: '' });
  const asset = assets.find(item => item.id === form.assetId);
  const kind = leaseKind(unit ? unit.asset.assetType : asset?.assetType);
  // A new asset picked: start from that kind's defaults, and a movable asset is rented whole under its own name.
  const pickAsset = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const next = assets.find(item => item.id === event.target.value);
    const nextKind = leaseKind(next?.assetType);
    setForm(current => ({
      ...current, assetId: event.target.value,
      label: nextKind === 'movable' ? next?.name ?? '' : kind === 'movable' ? '' : current.label,
      floorArea: nextKind === 'movable' ? '' : current.floorArea, floorAreaUnit: nextKind === 'land' ? 'SQM' : current.floorAreaUnit,
      // Each state has its own starting point, so a different asset starts again from its state.
      utilityDepositMonths: nextKind === 'space' ? String(next?.utilityDepositMonths ?? 1) : '0',
      renovationDeposit: nextKind === 'space' ? current.renovationDeposit : '0', utilitiesPaidBy: nextKind === 'space' ? current.utilitiesPaidBy : 'TENANT_DIRECT',
    }));
  };
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm(current => ({ ...current, [key]: event.target.value }));
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const body: LeasableUnitInput = {
      assetId: form.assetId, label: form.label, monthlyRent: Number(form.monthlyRent), currency: 'MYR',
      depositMonths: Number(form.depositMonths), utilityDepositMonths: Number(form.utilityDepositMonths), renovationDeposit: Number(form.renovationDeposit), utilitiesPaidBy: form.utilitiesPaidBy as 'TENANT_DIRECT' | 'OWNER_RECHARGE', minTermMonths: Number(form.minTermMonths), floorAreaUnit: form.floorAreaUnit as 'SQFT' | 'SQM',
      ...(form.floorArea ? { floorArea: Number(form.floorArea) } : {}), ...(form.availableFrom ? { availableFrom: form.availableFrom } : {}),
      permittedUse: form.permittedUse, description: form.description,
    };
    try {
      if (unit) {
        const { assetId: _asset, currency: _currency, ...changes } = body;
        await apiClient.updateLeasableUnit(unit.id, changes);
      } else await apiClient.createLeasableUnit(body);
      onDone(true);
    } catch (cause) { setError(errorText(cause, t('The unit could not be saved.'))); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={save} className="space-y-3 in-[.leasing-web]:max-w-2xl">
      <button type="button" onClick={() => onDone(false)} className="flex items-center gap-1 text-sm font-bold text-emerald-700 dark:text-emerald-400"><ArrowLeft className="w-4 h-4" />{t('My units')}</button>
      <h2 className="text-base font-black">{unit ? t('Edit {unit}', { unit: unit.label }) : t('Add a unit for rent')}</h2>
      {unit && <p className="text-[11px] text-slate-500">{t('New terms apply to new requests. Leases already requested keep the terms they were made on.')}</p>}
      <label className="block text-xs font-bold text-slate-500">{t('Asset')}<select required disabled={!!unit} value={form.assetId} onChange={pickAsset} className={input}>{assets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {kind === 'movable'
        ? <p className="text-[11px] text-slate-500">{t('A vehicle, machine or equipment is rented out whole, under its own name.')}</p>
        : <label className="block text-xs font-bold text-slate-500">{kind === 'land' ? t('Plot name (e.g. Lot 1203, whole land)') : t('Unit name (e.g. Floor 7, Lot G-03, whole building)')}<input required minLength={2} maxLength={80} value={form.label} onChange={set('label')} className={input} /></label>}
      {kind !== 'movable' && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="block text-xs font-bold text-slate-500">{kind === 'land' ? t('Area') : t('Floor area')}<input type="number" min={1} inputMode="decimal" value={form.floorArea} onChange={set('floorArea')} className={input} /></label>
          <label className="block text-xs font-bold text-slate-500">{t('Unit')}<select value={form.floorAreaUnit} onChange={set('floorAreaUnit')} className={input}><option value="SQFT">{t('sq ft')}</option><option value="SQM">{t('sq m')}</option></select></label>
        </div>
      )}
      <label className="block text-xs font-bold text-slate-500">{t('Asking rent a month (RM)')}<input required type="number" min={1} step="0.01" inputMode="decimal" value={form.monthlyRent} onChange={set('monthlyRent')} className={input} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-bold text-slate-500">{t('Deposit (months of rent)')}<input required type="number" min={0} max={12} step="0.5" value={form.depositMonths} onChange={set('depositMonths')} className={input} /></label>
        <label className="block text-xs font-bold text-slate-500">{t('Shortest lease (months)')}<input required type="number" min={1} max={360} value={form.minTermMonths} onChange={set('minTermMonths')} className={input} /></label>
      </div>
      {kind === 'space' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-500">{t('Utility deposit (months of rent)')}<input required type="number" min={0} max={12} step="0.5" value={form.utilityDepositMonths} onChange={set('utilityDepositMonths')} className={input} />{!unit && asset?.state && <span className="mt-1 block font-normal text-[11px]">{t('Usual for {state}: {months}', { state: asset.state, months: asset.utilityDepositMonths })}</span>}</label>
            <label className="block text-xs font-bold text-slate-500">{t('Renovation deposit (RM)')}<input required type="number" min={0} step="0.01" value={form.renovationDeposit} onChange={set('renovationDeposit')} className={input} /></label>
          </div>
          <label className="block text-xs font-bold text-slate-500">{t('Electricity and water')}<select value={form.utilitiesPaidBy} onChange={set('utilitiesPaidBy')} className={input}><option value="TENANT_DIRECT">{t('Tenant pays TNB and water directly')}</option><option value="OWNER_RECHARGE">{t('Owner pays and bills the tenant at cost')}</option></select></label>
        </>
      )}
      <label className="block text-xs font-bold text-slate-500">{t('Available from')}<input type="date" min={unit ? undefined : today()} value={form.availableFrom} onChange={set('availableFrom')} className={input} /></label>
      <label className="block text-xs font-bold text-slate-500">{kind === 'movable' ? t('Permitted use (e.g. earthworks, site clearing)') : kind === 'land' ? t('Permitted use (e.g. farming, storage yard)') : t('Permitted use (e.g. Office)')}<input maxLength={160} value={form.permittedUse} onChange={set('permittedUse')} className={input} /></label>
      <label className="block text-xs font-bold text-slate-500">{t('Description')}<textarea maxLength={2000} rows={3} value={form.description} onChange={set('description')} className={input} /></label>
      {error && <ErrorNote text={error} />}
      <button type="submit" disabled={saving} className={primary}>{saving ? t('Saving...') : unit ? t('Save') : t('List the unit')}</button>
    </form>
  );
};

const FindSpace: React.FC<{ onRent: (unit: AvailableUnit) => void }> = ({ onRent }) => {
  const { t } = useT();
  const money = useMoney();
  const [units, setUnits] = useState<AvailableUnit[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { apiClient.getAvailableUnits().then(setUnits).catch((cause) => setError(errorText(cause, t('Units could not be loaded.')))); }, [t]);
  return (
    <div className="space-y-3">
      {error && <ErrorNote text={error} />}
      {!units && !error && <p className="text-sm text-slate-500">{t('Loading...')}</p>}
      {units?.length === 0 && <p className="text-xs text-slate-500">{t('No space is offered for rent in your country yet.')}</p>}
      <div className="space-y-3 in-[.leasing-web]:space-y-0 in-[.leasing-web]:grid in-[.leasing-web]:md:grid-cols-2 in-[.leasing-web]:xl:grid-cols-3 in-[.leasing-web]:gap-4">
      {units?.map(unit => (
        <section key={unit.id} className={`${card} space-y-2`}>
          <div>
            <p className="text-sm font-black">{unit.label} · {unit.asset.name}</p>
            <p className="text-[11px] text-slate-500">{[unit.asset.region, unit.ownerOrganisationName].filter(Boolean).join(' · ')}</p>
          </div>
          <p className="text-xs"><span className="font-black">{t('{amount} a month', { amount: money(unit.currency, unit.monthlyRent) })}</span>{unit.floorArea ? ` · ${unit.floorArea.toLocaleString()} ${unit.floorAreaUnit === 'SQM' ? t('sq m') : t('sq ft')}` : ''}</p>
          <p className="text-[11px] text-slate-500">{t('deposit {months} months', { months: unit.depositMonths })} · {t('at least {months} months', { months: unit.minTermMonths })}{unit.permittedUse ? ` · ${unit.permittedUse}` : ''}{unit.availableFrom ? ` · ${t('from {date}', { date: unit.availableFrom })}` : ''}</p>
          <UnitDeposits unit={unit} />
          {unit.description && <p className="text-xs text-slate-600 dark:text-slate-300">{unit.description}</p>}
          {unit.taken.length > 0 && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('Taken: {periods}', { periods: unit.taken.map(period => `${period.startDate} – ${period.endDate}`).join(', ') })}</p>}
          <button type="button" onClick={() => onRent(unit)} className={primary}>{t('Ask to rent')}</button>
        </section>
      ))}
      </div>
    </div>
  );
};

/** The utility and renovation deposits a unit asks for, and who pays the bills; with `rent`, in ringgit for that rent. */
const UnitDeposits: React.FC<{ unit: LeasableUnitView; rent?: number }> = ({ unit, rent }) => {
  const { t } = useT();
  const money = useMoney();
  const parts = [
    ...(rent ? [t('Security deposit {amount}', { amount: money(unit.currency, Math.round(rent * unit.depositMonths * 100) / 100) })] : []),
    ...(unit.utilityDepositMonths > 0 ? [rent ? t('Utility deposit {amount}', { amount: money(unit.currency, Math.round(rent * unit.utilityDepositMonths * 100) / 100) }) : t('utility deposit {months} months', { months: unit.utilityDepositMonths })] : []),
    ...(unit.renovationDeposit > 0 ? [t('Renovation deposit {amount}', { amount: money(unit.currency, unit.renovationDeposit) })] : []),
    ...(leaseKind(unit.asset.assetType) === 'space' ? [unit.utilitiesPaidBy === 'OWNER_RECHARGE' ? t('Owner pays, billed at cost') : t('Tenant pays directly')] : []),
  ];
  return <p className="text-[11px] text-slate-500">{parts.join(' · ')}</p>;
};

const RentRequest: React.FC<{ unit: AvailableUnit; onBack: () => void; onSent: (lease: AssetLeaseView) => void }> = ({ unit, onBack, onSent }) => {
  const { t } = useT();
  const money = useMoney();
  const earliest = unit.availableFrom && unit.availableFrom > today() ? unit.availableFrom : today();
  const [form, setForm] = useState({ startDate: earliest, termMonths: String(unit.minTermMonths), monthlyRent: String(unit.monthlyRent), intendedUse: unit.permittedUse, tenantActivity: '', message: '' });
  const [declared, setDeclared] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(current => ({ ...current, [key]: event.target.value }));
  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    setError('');
    try {
      const rent = Number(form.monthlyRent);
      onSent(await apiClient.requestLease({ unitId: unit.id, startDate: form.startDate, termMonths: Number(form.termMonths), ...(rent !== unit.monthlyRent ? { monthlyRent: rent } : {}), intendedUse: form.intendedUse, tenantActivity: form.tenantActivity, shariahDeclaration: declared, message: form.message || undefined }));
    } catch (cause) { setError(errorText(cause, t('The request could not be sent.'))); } finally { setSending(false); }
  };
  return (
    <form onSubmit={send} className="space-y-3">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm font-bold text-emerald-700 dark:text-emerald-400"><ArrowLeft className="w-4 h-4" />{t('Find space')}</button>
      <div>
        <h1 className="text-lg font-black">{t('Ask to rent {unit}', { unit: unit.label })}</h1>
        <p className="text-xs text-slate-500">{unit.asset.name} · {t('asking {amount} a month', { amount: money(unit.currency, unit.monthlyRent) })}</p>
        <UnitDeposits unit={unit} rent={Number(form.monthlyRent) || unit.monthlyRent} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-bold text-slate-500">{t('Start date')}<input required type="date" min={earliest} value={form.startDate} onChange={set('startDate')} className={input} /></label>
        <label className="block text-xs font-bold text-slate-500">{t('Months')}<input required type="number" min={unit.minTermMonths} max={360} value={form.termMonths} onChange={set('termMonths')} className={input} /></label>
      </div>
      <label className="block text-xs font-bold text-slate-500">{t('Rent you offer a month (RM)')}<input required type="number" min={1} step="0.01" inputMode="decimal" value={form.monthlyRent} onChange={set('monthlyRent')} className={input} /></label>
      <label className="block text-xs font-bold text-slate-500">{t('What you will use the space for')}<input required minLength={3} maxLength={300} value={form.intendedUse} onChange={set('intendedUse')} className={input} /></label>
      <label className="block text-xs font-bold text-slate-500">{t("Your company's business")}<input required minLength={3} maxLength={300} value={form.tenantActivity} onChange={set('tenantActivity')} placeholder={t('e.g. engineering consultancy')} className={input} /></label>
      <label className="block text-xs font-bold text-slate-500">{t('Message to the owner (optional)')}<textarea maxLength={2000} rows={3} value={form.message} onChange={set('message')} className={input} /></label>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={declared} onChange={(event) => setDeclared(event.target.checked)} className="mt-0.5 w-4 h-4" />
        <span>{t('I confirm that our business and our use of the space are Shariah-compliant (no alcohol, gambling, conventional lending or other prohibited activity).')}</span>
      </label>
      <p className="text-[11px] text-slate-500">{t('Your company must be verified (KYB). The owner answers, then Legal and Shariah approve the Ijarah before the lease starts.')}</p>
      {error && <ErrorNote text={error} />}
      <button type="submit" disabled={sending || !declared} className={primary}>{sending ? t('Sending...') : t('Send request')}</button>
    </form>
  );
};

const LeaseList: React.FC<{ filter?: (lease: AssetLeaseView) => boolean; empty: string; onOpen: (id: string) => void }> = ({ filter, empty, onOpen }) => {
  const { t } = useT();
  const money = useMoney();
  const [leases, setLeases] = useState<AssetLeaseView[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { setError(''); apiClient.getLeases().then(setLeases).catch((cause) => setError(errorText(cause, t('Leases could not be loaded.')))); }, [t]);
  useEffect(load, [load]);
  const shown = leases ? (filter ? leases.filter(filter) : leases) : null;
  const web = useWeb();
  const counterparty = (lease: AssetLeaseView) => (lease.myParty === 'OWNER' ? lease.tenantOrganisationName : lease.myParty === 'TENANT' ? lease.ownerOrganisationName : `${lease.ownerOrganisationName} → ${lease.tenantOrganisationName}`);
  if (web) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={load} className="flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400"><RefreshCw className="w-3.5 h-3.5" />{t('Refresh')}</button>
        {error && <ErrorNote text={error} />}
        {!shown && !error && <p className="text-sm text-slate-500">{t('Loading...')}</p>}
        {shown?.length === 0 && <p className="text-sm text-slate-500">{empty}</p>}
        {shown && shown.length > 0 && (
          <div className={table}>
            <table className="w-full text-sm">
              <thead><tr className={headRow}><th className={th}>{t('Lease')}</th><th className={th}>{t('Party')}</th><th className={`${th} text-right`}>{t('Rent a month')}</th><th className={th}>{t('Period')}</th><th className={th}>{t('Status')}</th></tr></thead>
              <tbody>
                {shown.map(lease => (
                  <tr key={lease.id} onClick={() => onOpen(lease.id)} className={`${bodyRow} hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer`}>
                    <td className={td}><div className="font-bold text-slate-900 dark:text-white">{lease.unit.label} · {lease.asset.name}</div><div className="text-[11px] text-slate-400 font-mono">{lease.id}</div></td>
                    <td className={`${td} text-slate-600 dark:text-slate-300`}>{counterparty(lease)}</td>
                    <td className={`${td} text-right font-bold whitespace-nowrap`}>{money(lease.currency, lease.monthlyRent)}</td>
                    <td className={`${td} whitespace-nowrap text-slate-600 dark:text-slate-300`}>{lease.startDate} – {lease.endDate}</td>
                    <td className={td}>
                      <div className="flex flex-wrap gap-1.5">
                        <span className={`text-[10px] font-black rounded-full px-2 py-0.5 whitespace-nowrap ${STATUS_STYLE[lease.status]}`}>{t(STATUS_LABEL[lease.status])}</span>
                        {(lease.canRespond || lease.canReview) && <span className="text-[10px] font-black rounded-full px-2 py-0.5 bg-amber-400 text-emerald-950 whitespace-nowrap">{t('Your turn')}</span>}
                        {lease.rent.overdue > 0 && <span className="text-[10px] font-black rounded-full px-2 py-0.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 whitespace-nowrap">{t('{amount} overdue', { amount: money(lease.currency, lease.rent.overdue) })}</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <button type="button" onClick={load} className="flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400"><RefreshCw className="w-3.5 h-3.5" />{t('Refresh')}</button>
      {error && <ErrorNote text={error} />}
      {!shown && !error && <p className="text-sm text-slate-500">{t('Loading...')}</p>}
      {shown?.length === 0 && <p className="text-xs text-slate-500">{empty}</p>}
      {shown?.map(lease => (
        <button key={lease.id} type="button" onClick={() => onOpen(lease.id)} className={`${card} w-full text-left flex items-center gap-3`}>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-black">{lease.unit.label} · {lease.asset.name}</p>
            <p className="text-[11px] text-slate-500">{lease.myParty === 'OWNER' ? lease.tenantOrganisationName : lease.myParty === 'TENANT' ? lease.ownerOrganisationName : `${lease.ownerOrganisationName} → ${lease.tenantOrganisationName}`}</p>
            <p className="text-xs">{t('{amount} a month', { amount: money(lease.currency, lease.monthlyRent) })} · {lease.startDate} – {lease.endDate}</p>
            <div className="flex flex-wrap gap-1.5">
              <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${STATUS_STYLE[lease.status]}`}>{t(STATUS_LABEL[lease.status])}</span>
              {(lease.canRespond || lease.canReview) && <span className="text-[10px] font-black rounded-full px-2 py-0.5 bg-amber-400 text-emerald-950">{t('Your turn')}</span>}
              {lease.rent.overdue > 0 && <span className="text-[10px] font-black rounded-full px-2 py-0.5 bg-rose-500/10 text-rose-700 dark:text-rose-300">{t('{amount} overdue', { amount: money(lease.currency, lease.rent.overdue) })}</span>}
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      ))}
    </div>
  );
};

const HISTORY_LABEL: Record<string, string> = {
  PROPOSED: 'Asked to rent', RENEWAL_OFFERED: 'Offered to renew', COUNTERED: 'Proposed new terms', ACCEPTED: 'Accepted the terms', DECLINED: 'Declined', WITHDRAWN: 'Withdrew', ENDED: 'Ended the lease',
  LEGAL_APPROVED: 'Legal approved', SHARIAH_APPROVED: 'Shariah approved', LEGAL_REJECTED: 'Legal rejected', SHARIAH_REJECTED: 'Shariah rejected',
  LEGAL_CHANGES_REQUESTED: 'Legal asked for changes', SHARIAH_CHANGES_REQUESTED: 'Shariah asked for changes',
};

/** The day after a date (YYYY-MM-DD). */
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const LeaseDetail: React.FC<{ id: string; onBack: () => void; onOpen: (id: string) => void }> = ({ id, onBack, onOpen }) => {
  const { t, locale } = useT();
  const money = useMoney();
  const { currentRole } = useRBAC();
  const [lease, setLease] = useState<AssetLeaseView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'' | 'accept' | 'counter' | 'decline' | 'withdraw' | 'review' | 'end' | 'renew' | 'offer'>('');
  const [declared, setDeclared] = useState(false);
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [counter, setCounter] = useState({ monthlyRent: '', depositAmount: '', utilityDepositAmount: '', renovationDepositAmount: '', startDate: '', termMonths: '' });
  const [track, setTrack] = useState<'LEGAL' | 'SHARIAH'>('LEGAL');
  const [paying, setPaying] = useState<string | null>(null);
  const [renewal, setRenewal] = useState({ termMonths: '', monthlyRent: '' });
  const [payment, setPayment] = useState({ reference: '', paidAt: today() });
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const reload = useCallback(() => { apiClient.getLease(id).then(setLease).catch((cause) => setError(errorText(cause, t('The lease could not be loaded.')))); }, [id, t]);
  useEffect(reload, [reload]);
  const open = (next: typeof mode) => {
    setMode(next);
    setNote('');
    setConfirmed(false);
    setDeclared(false);
    setError('');
    if (lease && (next === 'renew' || next === 'offer')) setRenewal({ termMonths: String(lease.termMonths), monthlyRent: String(lease.monthlyRent) });
    if (lease && next === 'counter') setCounter({ monthlyRent: String(lease.monthlyRent), depositAmount: String(lease.depositAmount), utilityDepositAmount: String(lease.utilityDepositAmount), renovationDepositAmount: String(lease.renovationDepositAmount), startDate: lease.startDate, termMonths: String(lease.termMonths) });
  };
  const act = async (call: () => Promise<AssetLeaseView>) => {
    setBusy(true);
    setError('');
    try { setLease(await call()); setMode(''); setPaying(null); setRejecting(null); } catch (cause) { setError(errorText(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };

  if (!lease) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm font-bold text-emerald-700 dark:text-emerald-400"><ArrowLeft className="w-4 h-4" />{t('Leasing')}</button>
        {error ? <ErrorNote text={error} /> : <p className="text-sm text-slate-500">{t('Loading...')}</p>}
      </div>
    );
  }

  const waitingText = lease.status === 'PROPOSED'
    ? (lease.canRespond ? t('Your turn: accept, propose other terms or decline.') : lease.awaiting === 'OWNER' ? t('Waiting for the owner to answer.') : t('Waiting for the tenant to answer.'))
    : lease.status === 'ACCEPTED'
      ? reviewProgress(t('Both sides agreed. Waiting for Legal ({legal}) and Shariah ({shariah}) approval.', { legal: '\u0001L\u0001', shariah: '\u0001S\u0001' }), { L: Boolean(lease.legalApprovedAt), S: Boolean(lease.shariahApprovedAt) }, t('done'), t('pending'))
      : lease.status === 'APPROVED' ? t('Approved. Sign the Ijarah agreement; rent is paid to the owner\'s bank account each month and the owner records it here.') : '';
  const isSuperAdmin = currentRole === 'Super Admin';
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-500">{label}</dt><dd className="font-bold text-right">{value}</dd></div>;
  const declarationMissing = Boolean(lease.needsShariahDeclaration) && !declared;
  // A renewal the owner offered: the tenant declares here what it would have declared when asking itself.
  const declaration = lease.needsShariahDeclaration && <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={declared} onChange={(event) => setDeclared(event.target.checked)} className="mt-0.5 w-4 h-4" /><span>{t('Our business and our use of the space remain Shariah-compliant.')}</span></label>;
  const noteBox = (required: boolean, placeholder: string) => <textarea required={required} minLength={required ? 3 : undefined} maxLength={2000} rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder={placeholder} className={input} />;

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm font-bold text-emerald-700 dark:text-emerald-400"><ArrowLeft className="w-4 h-4" />{t('Leasing')}</button>
      <div>
        <h1 className="text-lg font-black in-[.leasing-web]:text-2xl in-[.leasing-web]:font-extrabold in-[.leasing-web]:tracking-tight">{lease.unit.label} · {lease.asset.name}</h1>
        <p className="text-[11px] text-slate-500 font-mono">{lease.id}</p>
        <span className={`inline-block mt-1 text-[10px] font-black rounded-full px-2 py-0.5 ${STATUS_STYLE[lease.status]}`}>{t(STATUS_LABEL[lease.status])}</span>
      </div>
      {lease.renewsLeaseId && (
        <div className="rounded-xl bg-sky-50 dark:bg-sky-500/10 p-3 text-xs text-sky-900 dark:text-sky-100 space-y-1">
          <p className="font-bold">{t('Renewal of')} <button type="button" onClick={() => onOpen(lease.renewsLeaseId!)} className="font-mono underline">{lease.renewsLeaseId}</button></p>
          {!lease.deposit.carriedIn && ['PROPOSED', 'ACCEPTED'].includes(lease.status) && <p>{t('Once this renewal is approved, the deposits held under the earlier lease carry over. Only a difference is paid or refunded.')}</p>}
        </div>
      )}
      {lease.renewal && <p className="rounded-xl bg-sky-50 dark:bg-sky-500/10 p-3 text-xs font-bold text-sky-900 dark:text-sky-100">{t('Renewal')}: <button type="button" onClick={() => onOpen(lease.renewal!.id)} className="font-mono underline">{lease.renewal.id}</button> · {t(STATUS_LABEL[lease.renewal.status])}</p>}
      {waitingText && <p className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 p-3 text-xs font-bold text-emerald-800 dark:text-emerald-200">{waitingText}</p>}

      <div className="space-y-4 in-[.leasing-web]:lg:grid in-[.leasing-web]:lg:grid-cols-2 in-[.leasing-web]:lg:gap-6 in-[.leasing-web]:lg:space-y-0 in-[.leasing-web]:lg:items-start">
      <div className="space-y-4">
      <section className={card}>
        <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {row(t('Owner'), lease.ownerOrganisationName)}
          {row(t('Tenant'), lease.tenantOrganisationName ?? '-')}
          {lease.asset.location && row(t('Address'), lease.asset.location)}
          {row(t('Rent a month'), money(lease.currency, lease.monthlyRent))}
          {row(t('Security deposit'), money(lease.currency, lease.depositAmount))}
          {lease.utilityDepositAmount > 0 && row(t('Utility deposit'), money(lease.currency, lease.utilityDepositAmount))}
          {lease.renovationDepositAmount > 0 && row(t('Renovation deposit'), money(lease.currency, lease.renovationDepositAmount))}
          {leaseKind(lease.asset.assetType) === 'space' && row(t('Electricity and water'), lease.utilitiesPaidBy === 'OWNER_RECHARGE' ? t('Owner pays, billed at cost') : t('Tenant pays directly'))}
          {row(t('Period'), `${lease.startDate} – ${lease.endDate}`)}
          {row(t('Months'), lease.termMonths)}
          {row(t('Use'), lease.intendedUse)}
          {row(t("Tenant's business"), lease.tenantActivity)}
          {lease.counterparty && row(lease.myParty === 'OWNER' ? t('Tenant contact') : t('Owner contact'), <span className="block">{lease.counterparty.name}<a href={`mailto:${lease.counterparty.email}`} className="block text-emerald-700 dark:text-emerald-400">{lease.counterparty.email}</a>{lease.counterparty.phone && <a href={`tel:${lease.counterparty.phone}`} className="block text-emerald-700 dark:text-emerald-400">{lease.counterparty.phone}</a>}</span>)}
        </dl>
        {lease.shariahFlags && lease.shariahFlags.length > 0 && <p className="mt-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 p-3 text-xs font-bold text-amber-800 dark:text-amber-200">{t('Check the activity: it may involve {flags}.', { flags: lease.shariahFlags.join(', ') })}</p>}
      </section>

      {error && <ErrorNote text={error} />}

      {!mode && (lease.canRespond || lease.canWithdraw || lease.canReview || lease.canEnd || lease.canRenew || lease.canOfferRenewal) && (
        <div className="grid grid-cols-2 gap-2">
          {lease.canRespond && <button type="button" onClick={() => open('accept')} className={primary}>{t('Accept')}</button>}
          {lease.canRespond && <button type="button" onClick={() => open('counter')} className={secondary}>{t('Propose other terms')}</button>}
          {lease.canRespond && <button type="button" onClick={() => open('decline')} className={secondary}>{t('Decline')}</button>}
          {lease.canWithdraw && <button type="button" onClick={() => open('withdraw')} className={secondary}>{t('Withdraw')}</button>}
          {lease.canReview && <button type="button" onClick={() => open('review')} className={`${primary} col-span-2`}>{t('Review')}</button>}
          {lease.canRenew && <button type="button" onClick={() => open('renew')} className={`${primary} col-span-2`}>{t('Ask to renew')}</button>}
          {lease.canOfferRenewal && <button type="button" onClick={() => open('offer')} className={`${primary} col-span-2`}>{t('Offer to renew')}</button>}
          {lease.canEnd && <button type="button" onClick={() => open('end')} className={`${secondary} col-span-2`}>{t('End the lease early')}</button>}
        </div>
      )}

      {mode === 'accept' && (
        <section className={`${card} space-y-3`}>
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 w-4 h-4" /><span>{t('I accept these terms on behalf of my organisation.')}</span></label>
          {declaration}
          {noteBox(false, t('Note (optional)'))}
          <button type="button" disabled={busy || !confirmed || declarationMissing} onClick={() => act(() => apiClient.respondLease(lease.id, { action: 'ACCEPT', confirmed: true, note: note || undefined, ...(lease.needsShariahDeclaration ? { shariahDeclaration: true } : {}) }))} className={primary}>{t('Accept')}</button>
          <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
        </section>
      )}

      {mode === 'counter' && (
        <form className={`${card} space-y-3`} onSubmit={(event) => { event.preventDefault(); act(() => apiClient.respondLease(lease.id, { action: 'COUNTER', monthlyRent: Number(counter.monthlyRent), ...(Number(counter.depositAmount) !== lease.depositAmount ? { depositAmount: Number(counter.depositAmount) } : {}), ...(Number(counter.utilityDepositAmount) !== lease.utilityDepositAmount ? { utilityDepositAmount: Number(counter.utilityDepositAmount) } : {}), ...(Number(counter.renovationDepositAmount) !== lease.renovationDepositAmount ? { renovationDepositAmount: Number(counter.renovationDepositAmount) } : {}), startDate: counter.startDate, termMonths: Number(counter.termMonths), note: note || undefined, ...(lease.needsShariahDeclaration ? { shariahDeclaration: true } : {}) })); }}>
          <label className="block text-xs font-bold text-slate-500">{t('Rent a month (RM)')}<input required type="number" min={1} step="0.01" value={counter.monthlyRent} onChange={(event) => setCounter(current => ({ ...current, monthlyRent: event.target.value }))} className={input} /></label>
          <label className="block text-xs font-bold text-slate-500">{t('Deposit (RM)')}<input required type="number" min={0} step="0.01" value={counter.depositAmount} onChange={(event) => setCounter(current => ({ ...current, depositAmount: event.target.value }))} className={input} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-500">{t('Utility deposit (RM)')}<input required type="number" min={0} step="0.01" value={counter.utilityDepositAmount} onChange={(event) => setCounter(current => ({ ...current, utilityDepositAmount: event.target.value }))} className={input} /></label>
            <label className="block text-xs font-bold text-slate-500">{t('Renovation deposit (RM)')}<input required type="number" min={0} step="0.01" value={counter.renovationDepositAmount} onChange={(event) => setCounter(current => ({ ...current, renovationDepositAmount: event.target.value }))} className={input} /></label>
          </div>
          <p className="text-[11px] text-slate-500">{t('Leave the deposit as it is to work it out again from the new rent.')}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-500">{t('Start date')}<input required type="date" min={today()} value={counter.startDate} onChange={(event) => setCounter(current => ({ ...current, startDate: event.target.value }))} className={input} /></label>
            <label className="block text-xs font-bold text-slate-500">{t('Months')}<input required type="number" min={1} max={360} value={counter.termMonths} onChange={(event) => setCounter(current => ({ ...current, termMonths: event.target.value }))} className={input} /></label>
          </div>
          {noteBox(false, t('Note (optional)'))}
          {declaration}
          <button type="submit" disabled={busy || declarationMissing} className={primary}>{t('Send the new terms')}</button>
          <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
        </form>
      )}

      {(mode === 'decline' || mode === 'withdraw' || mode === 'end') && (
        <form className={`${card} space-y-3`} onSubmit={(event) => { event.preventDefault(); act(() => (mode === 'decline' ? apiClient.respondLease(lease.id, { action: 'DECLINE', note: note || undefined }) : mode === 'withdraw' ? apiClient.withdrawLease(lease.id, note || undefined) : apiClient.endLease(lease.id, note))); }}>
          {noteBox(mode === 'end', mode === 'end' ? t('Why the lease ends early, as both sides agreed') : t('Reason (optional)'))}
          <button type="submit" disabled={busy} className={primary}>{mode === 'decline' ? t('Decline') : mode === 'withdraw' ? t('Withdraw') : t('End the lease')}</button>
          <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
        </form>
      )}

      {mode === 'renew' && (
        <form className={`${card} space-y-3`} onSubmit={(event) => { event.preventDefault(); setBusy(true); setError(''); apiClient.renewLease(lease.id, { termMonths: Number(renewal.termMonths), ...(Number(renewal.monthlyRent) !== lease.monthlyRent ? { monthlyRent: Number(renewal.monthlyRent) } : {}), message: note || undefined, shariahDeclaration: true }).then((created) => onOpen(created.id)).catch((cause) => setError(errorText(cause, t('That did not go through.')))).finally(() => setBusy(false)); }}>
          <h2 className="text-sm font-black">{t('Ask to renew')}</h2>
          <p className="text-[11px] text-slate-500">{t('A new lease from {date}, the day after this one ends, with the same use and deposits. The owner answers, then Legal and Shariah review it and both sides sign a new agreement.', { date: nextDay(lease.endDate) })}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-500">{t('Months')}<input required type="number" min={lease.unit.minTermMonths} max={360} value={renewal.termMonths} onChange={(event) => setRenewal(current => ({ ...current, termMonths: event.target.value }))} className={input} /></label>
            <label className="block text-xs font-bold text-slate-500">{t('Rent a month (RM)')}<input required type="number" min={1} step="0.01" value={renewal.monthlyRent} onChange={(event) => setRenewal(current => ({ ...current, monthlyRent: event.target.value }))} className={input} /></label>
          </div>
          {noteBox(false, t('Message to the owner (optional)'))}
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 w-4 h-4" /><span>{t('Our business and our use of the space remain Shariah-compliant.')}</span></label>
          <button type="submit" disabled={busy || !confirmed} className={primary}>{t('Send the renewal request')}</button>
          <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
        </form>
      )}

      {mode === 'offer' && (
        <form className={`${card} space-y-3`} onSubmit={(event) => { event.preventDefault(); setBusy(true); setError(''); apiClient.offerLeaseRenewal(lease.id, { termMonths: Number(renewal.termMonths), ...(Number(renewal.monthlyRent) !== lease.monthlyRent ? { monthlyRent: Number(renewal.monthlyRent) } : {}), message: note || undefined }).then((created) => onOpen(created.id)).catch((cause) => setError(errorText(cause, t('That did not go through.')))).finally(() => setBusy(false)); }}>
          <h2 className="text-sm font-black">{t('Offer to renew')}</h2>
          <p className="text-[11px] text-slate-500">{t('A new lease from {date}, the day after this one ends, with the same use and deposits. The tenant answers, then Legal and Shariah review it and both sides sign a new agreement.', { date: nextDay(lease.endDate) })}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-500">{t('Months')}<input required type="number" min={1} max={360} value={renewal.termMonths} onChange={(event) => setRenewal(current => ({ ...current, termMonths: event.target.value }))} className={input} /></label>
            <label className="block text-xs font-bold text-slate-500">{t('Rent a month (RM)')}<input required type="number" min={1} step="0.01" value={renewal.monthlyRent} onChange={(event) => setRenewal(current => ({ ...current, monthlyRent: event.target.value }))} className={input} /></label>
          </div>
          {noteBox(false, t('Message to the tenant (optional)'))}
          <button type="submit" disabled={busy} className={primary}>{t('Send the offer')}</button>
          <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
        </form>
      )}

      {mode === 'review' && (
        <section className={`${card} space-y-3`}>
          {isSuperAdmin && (
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('Approval')}>
              {(['LEGAL', 'SHARIAH'] as const).map(value => <button key={value} type="button" role="radio" aria-checked={track === value} onClick={() => setTrack(value)} className={`py-2 rounded-xl text-xs font-black border ${track === value ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-600'}`}>{value === 'LEGAL' ? t('Legal') : t('Shariah')}</button>)}
            </div>
          )}
          {noteBox(true, t('Your review note (required)'))}
          {(['APPROVE', 'REQUEST_CHANGES', 'REJECT'] as const).map(decision => (
            <button key={decision} type="button" disabled={busy || note.trim().length < 3} onClick={() => act(() => apiClient.reviewLease(lease.id, { decision, note, ...(isSuperAdmin ? { track } : {}) }))} className={decision === 'APPROVE' ? primary : secondary}>
              {decision === 'APPROVE' ? t('Approve') : decision === 'REQUEST_CHANGES' ? t('Ask for changes') : t('Reject')}
            </button>
          ))}
          <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
        </section>
      )}

      {['APPROVED', 'ENDED'].includes(lease.status) && lease.myParty && <LeaseAgreementCard lease={lease} onChanged={reload} />}
      {['APPROVED', 'ENDED'].includes(lease.status) && (lease.myParty || lease.deposit.receivedAt) && <DepositCard lease={lease} onChanged={setLease} />}
      {['APPROVED', 'ENDED'].includes(lease.status) && lease.utilitiesPaidBy === 'OWNER_RECHARGE' && (lease.canChargeUtilities || (lease.utilities?.length ?? 0) > 0) && <UtilityBillsCard lease={lease} onChanged={setLease} />}
      {['APPROVED', 'ENDED'].includes(lease.status) && lease.myParty && <LeaseStatementCard lease={lease} />}
      {['APPROVED', 'ENDED'].includes(lease.status) && lease.myParty && <LeaseReminderLetters leaseId={lease.id} />}
      </div>

      <div className="space-y-4">
      {lease.payments.length > 0 && (
        <section className={`${card} space-y-2`}>
          <h2 className="text-sm font-black">{t('Rent schedule')}</h2>
          <p className="text-[11px] text-slate-500">{t('Paid {paid} · overdue {overdue} · still due {due}', { paid: money(lease.currency, lease.rent.paid), overdue: money(lease.currency, lease.rent.overdue), due: money(lease.currency, lease.rent.due) })}</p>
          {(lease.rent.recorded ?? 0) > 0 && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">{t('{amount} recorded, waiting for Accounts to confirm it.', { amount: money(lease.currency, lease.rent.recorded ?? 0) })}</p>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {lease.payments.map(item => (
              <li key={item.period} className="py-2 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold">{new Date(`${item.period}-01T00:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</p>
                    <p className="text-[11px] text-slate-500">{item.status === 'PAID' || item.status === 'RECORDED' ? t('paid {date} · ref {reference}', { date: item.paidAt ?? '', reference: item.reference ?? '' }) : t('due {date}', { date: item.dueDate })}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-black">{money(item.currency, item.amount)}</p>
                    <p className={`text-[11px] font-black ${RENT_STYLE[item.status]}`}>{t(RENT_LABEL[item.status])}</p>
                  </div>
                </div>
                {item.canConfirm && rejecting !== item.period && (
                  <div className="flex gap-3">
                    <button type="button" disabled={busy} onClick={() => act(() => apiClient.confirmLeaseRent(lease.id, item.period))} className="text-[11px] font-black text-emerald-700 dark:text-emerald-400">{t('Confirm: found in the bank')}</button>
                    <button type="button" disabled={busy} onClick={() => { setRejecting(item.period); setRejectReason(''); }} className="text-[11px] font-black text-rose-700 dark:text-rose-400">{t('Not found')}</button>
                  </div>
                )}
                {rejecting === item.period && (
                  <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.rejectLeaseRent(lease.id, item.period, rejectReason)); }}>
                    <input required minLength={5} maxLength={500} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder={t('Why it is not confirmed, e.g. not in the bank statement')} className={input} />
                    <div className="grid grid-cols-2 gap-2">
                      <button type="submit" disabled={busy || rejectReason.trim().length < 5} className={primary}>{t('Send back as due')}</button>
                      <button type="button" onClick={() => setRejecting(null)} className={secondary}>{t('Cancel')}</button>
                    </div>
                  </form>
                )}
                {lease.canRecordPayment && (item.status === 'DUE' || item.status === 'OVERDUE') && paying !== item.period &&<button type="button" onClick={() => { setPaying(item.period); setPayment({ reference: '', paidAt: today() }); }} className="text-[11px] font-black text-emerald-700 dark:text-emerald-400">{t('Record as received')}</button>}
                {paying === item.period && (
                  <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.recordLeaseRent(lease.id, item.period, payment)); }}>
                    <input required minLength={3} maxLength={120} value={payment.reference} onChange={(event) => setPayment(current => ({ ...current, reference: event.target.value }))} placeholder={t('Transfer reference in your bank')} className={input} />
                    <input required type="date" max={today()} value={payment.paidAt} onChange={(event) => setPayment(current => ({ ...current, paidAt: event.target.value }))} className={input} />
                    <div className="grid grid-cols-2 gap-2">
                      <button type="submit" disabled={busy} className={primary}>{t('Save')}</button>
                      <button type="button" onClick={() => setPaying(null)} className={secondary}>{t('Cancel')}</button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={`${card} space-y-2`}>
        <h2 className="text-sm font-black">{t('History')}</h2>
        <ol className="space-y-2">
          {lease.history.map((entry, index) => (
            <li key={index} className="text-xs">
              <p className="font-bold">{t(HISTORY_LABEL[entry.action] ?? entry.action)} · {entry.byName}</p>
              <p className="text-[11px] text-slate-500">{new Date(entry.at).toLocaleString(locale)}</p>
              {entry.terms && <p className="text-[11px]">{t('{amount} a month', { amount: money(lease.currency, entry.terms.monthlyRent) })} · {t('Deposit')} {money(lease.currency, entry.terms.depositAmount)} · {entry.terms.startDate} – {entry.terms.endDate}</p>}
              {entry.note && <p className="text-[11px] italic">“{entry.note}”</p>}
            </li>
          ))}
        </ol>
      </section>
      </div>
      </div>
    </div>
  );
};

/**
 * The statement of account (SOA): every charge billed so far and the balance, as a PDF in Malay or English. It goes
 * to the tenant automatically each month; the owner's SOA team can send it again now.
 */
const LeaseStatementCard: React.FC<{ lease: AssetLeaseView }> = ({ lease }) => {
  const { t } = useT();
  const money = useMoney();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const download = (lang: 'ms' | 'en') => void apiClient.downloadLeaseStatement(lease.id, lang).catch((cause) => setError(errorText(cause, t('The statement could not be opened.'))));
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.sendLeaseStatement(lease.id);
      setSent(t('Statement for {month} sent to the tenant. Outstanding: {amount}.', { month: result.month, amount: money(result.currency, result.outstanding) }));
    } catch (cause) { setError(errorText(cause, t('The statement was not sent.'))); } finally { setBusy(false); }
  };
  return (
    <section className={`${card} space-y-2`}>
      <h2 className="text-sm font-black">{t('Statement of account')}</h2>
      <p className="text-[11px] text-slate-500">{lease.myParty === 'OWNER' ? t('Sent to the tenant automatically at the start of each month, with the outstanding balance.') : t('The owner sends it at the start of each month, with your outstanding balance.')}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => download('ms')} className={secondary}>{t('Statement (BM)')}</button>
        <button type="button" onClick={() => download('en')} className={secondary}>{t('Statement (EN)')}</button>
      </div>
      {lease.canSendStatement && <button type="button" disabled={busy} onClick={() => void send()} className={primary}>{t('Send the statement to the tenant now')}</button>}
      {sent && <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">{sent}</p>}
      {error && <ErrorNote text={error} />}
    </section>
  );
};

const AGREEMENT_STATUS: Record<AgreementStatus, string> = {
  DRAFT: 'Draft: both sides agree to it', LEGAL_REVIEW: 'In legal review', SHARIAH_REVIEW: 'In Shariah review', APPROVED: 'Approved: sign on paper',
  CHANGES_REQUESTED: 'Changes requested', EXECUTION: 'Signed by both sides',
};

/**
 * The lease's Ijarah agreement: the owner drafts it from the approved terms, both sides agree to the text,
 * the owner sends it to legal and Shariah review, then both sides sign it on paper and one uploads the signed
 * copy, which a Legal Officer checks. Reviewers work
 * under Reviews (MobileAgreementReview) or on the web portal; the parties do everything here.
 */
const LeaseAgreementCard: React.FC<{ lease: AssetLeaseView; onChanged: () => void }> = ({ lease, onChanged }) => {
  const { t } = useT();
  const [agreement, setAgreement] = useState<AgreementDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signedFile, setSignedFile] = useState<File | null>(null);
  const agreementId = lease.agreement?.id;
  const load = useCallback(() => { if (agreementId) apiClient.getAgreement(agreementId).then(setAgreement).catch((cause) => setError(errorText(cause, t('The agreement could not be loaded.')))); }, [agreementId, t]);
  useEffect(load, [load]);
  const act = async (call: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try { await call(); onChanged(); load(); } catch (cause) { setError(errorText(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };

  const isOwner = lease.myParty === 'OWNER';
  const actions = agreement?.partyActions ?? [];
  const canConsent = actions.some(item => item.action === 'CONSENT');
  const canUpload = actions.some(item => item.action === 'UPLOAD_SIGNED');
  const copies = agreement?.signedCopies ?? [];
  const pending = copies.find(copy => copy.status === 'PENDING');
  const lastRejected = !pending && agreement?.status === 'APPROVED' ? copies.find(copy => copy.status === 'REJECTED') : undefined;
  const canSubmit = agreement?.availableActions.some(item => item.action === 'LEGAL_REVIEW') ?? false;
  const canRevise = isOwner && agreement?.status === 'CHANGES_REQUESTED';
  const status = agreement?.status ?? lease.agreement?.status;

  return (
    <section className={`${card} space-y-2`}>
      <h2 className="text-sm font-black">{t('Ijarah agreement')}</h2>
      {!agreementId && (isOwner
        ? <>
            <p className="text-xs text-slate-500">{t('Draft the agreement from the approved terms: rent, deposit, period and permitted use. The tenant then agrees to it, Legal and Shariah review the text, and both sides sign it on paper.')}</p>
            <button type="button" disabled={busy} onClick={() => act(() => apiClient.draftLeaseAgreement(lease.id))} className={primary}>{t('Draft the Ijarah agreement')}</button>
          </>
        : <p className="text-xs text-slate-500">{t('Waiting for the owner to draft the agreement.')}</p>)}
      {agreementId && (
        <>
          <p className="text-xs"><span className="font-mono">{lease.agreement?.contractNumber}</span>{agreement ? ` · ${t('version {version}', { version: agreement.latestVersion ?? 1 })}` : ''}</p>
          {status && <p className="text-xs font-black">{t(AGREEMENT_STATUS[status])}</p>}
          {agreement?.parties?.filter(party => party.role).map(party => (
            <p key={party.displayName} className="text-[11px] text-slate-500">{party.displayName}: {party.signedAt ? t('signed on paper') : party.consentedVersion === agreement.latestVersion ? t('agreed to this version') : t('not agreed yet')}</p>
          ))}
          <button type="button" onClick={() => act(() => apiClient.downloadAgreement(agreementId, 'pdf'))} className={secondary}>{t('Read the agreement (PDF)')}</button>
          {canConsent && <button type="button" disabled={busy} onClick={() => act(() => apiClient.agreementPartyAction(agreementId, { action: 'CONSENT' }))} className={primary}>{t('Agree to version {version}', { version: agreement?.latestVersion ?? 1 })}</button>}
          {canSubmit && <button type="button" disabled={busy} onClick={() => act(() => apiClient.reviewAgreement(agreementId, { reviewStatus: 'LEGAL_REVIEW' }))} className={primary}>{t('Send for legal review')}</button>}
          {canRevise && <button type="button" disabled={busy} onClick={() => act(() => apiClient.draftLeaseAgreement(lease.id))} className={primary}>{t('Draft a new version')}</button>}
          {status === 'APPROVED' && <p className="text-[11px] text-slate-500">{t('Print the agreement (PDF above), and both sides sign it on paper. Each side then uploads its scan of every page as one PDF; once both have, a Legal Officer checks them.')}</p>}
          {lastRejected && <p className="text-[11px] text-rose-700 dark:text-rose-300">{t('Legal rejected the last signed copy: {reason}', { reason: lastRejected.reviewNote ?? '' })}</p>}
          {canUpload && !agreement?.signingBlocked && (
            <div className="space-y-2">
              <input type="file" accept="application/pdf,.pdf" onChange={(event) => setSignedFile(event.target.files?.[0] ?? null)} className={input} />
              <button type="button" disabled={busy || !signedFile} onClick={() => signedFile && act(async () => { await apiClient.uploadSignedAgreementCopy(agreementId, signedFile); setSignedFile(null); })} className={primary}>{t('Upload the signed copy')}</button>
            </div>
          )}
          {pending && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{(agreement?.signedCopySidesToUpload ?? []).length ? t('Signed copy uploaded by {name}; waiting for the other side to upload theirs.', { name: copies.filter(copy => copy.status === 'PENDING').map(copy => copy.uploadedByName).join(', ') }) : t('Every side uploaded its signed copy; waiting for Legal to check them.')}</p>}
          {agreement?.signingBlocked && <p className="text-[11px] text-amber-700 dark:text-amber-300">{agreement.signingBlocked}</p>}
          {status === 'EXECUTION' && <button type="button" onClick={() => act(() => apiClient.downloadSignedAgreement(agreementId))} className={secondary}>{t('Signed copy (PDF)')}</button>}
          {status === 'EXECUTION' && <p className="text-[11px] text-slate-500">{t('Pay the stamp duty (LHDN STAMPS) within 30 days of signing.')}</p>}
        </>
      )}
      {error && <ErrorNote text={error} />}
    </section>
  );
};

const DEPOSIT_LABEL: Record<DepositKind, string> = { SECURITY: 'Security deposit', UTILITY: 'Utility deposit', RENOVATION: 'Renovation deposit' };
const DEPOSIT_HINT: Record<DepositKind, string> = {
  SECURITY: 'Deduct only rent still unpaid and the actual cost of repairing damage beyond fair wear and tear. The tenant sees each reason.',
  UTILITY: 'Deduct only electricity, water and sewerage bills for the lease that are still unpaid, with the bill as the reason.',
  RENOVATION: 'Refund once the fit-out is done and inspected. Deduct only the actual cost of making good damage caused by the works.',
};

/**
 * The deposits: security, utility (electricity and water) and renovation. The owner records them as received
 * (usually one transfer), then refunds each with reasoned deductions: the security and utility deposits within
 * 30 days after the lease, the renovation deposit once the fit-out is inspected.
 */
const DepositCard: React.FC<{ lease: AssetLeaseView; onChanged: (lease: AssetLeaseView) => void }> = ({ lease, onChanged }) => {
  const { t, locale } = useT();
  const deposit = lease.deposit;
  const [mode, setMode] = useState<'' | 'receive' | DepositKind>('');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today());
  const [deductions, setDeductions] = useState<Array<{ reason: string; amount: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const money = (amount: number) => `${lease.currency === 'MYR' ? 'RM' : lease.currency} ${amount.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const deducted = deductions.reduce((total, item) => total + (Number(item.amount) || 0), 0);
  const amountOf = (kind: DepositKind) => (kind === 'SECURITY' ? deposit.amount : kind === 'UTILITY' ? deposit.utility : deposit.renovation);
  /** What can still be refunded here: a part carried over to the renewal is held there. */
  const refundableAmount = (kind: DepositKind) => Math.round((amountOf(kind) - (deposit.carriedOut?.amounts[kind] ?? 0)) * 100) / 100;
  const carriedTotal = (carry: { amounts: Record<DepositKind, number> }) => carry.amounts.SECURITY + carry.amounts.UTILITY + carry.amounts.RENOVATION;
  const toCollect = deposit.toCollect ?? deposit.total;
  const act = async (call: () => Promise<AssetLeaseView>) => {
    setBusy(true);
    setError('');
    try { onChanged(await call()); setMode(''); } catch (cause) { setError(errorText(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };
  const open = (next: 'receive' | DepositKind) => { setMode(next); setReference(''); setDate(today()); setDeductions([]); setError(''); };
  const kinds = (['SECURITY', 'UTILITY', 'RENOVATION'] as DepositKind[]).filter(kind => amountOf(kind) > 0);
  const refundKind = mode !== '' && mode !== 'receive' ? mode : null;

  return (
    <section className={`${card} space-y-2`}>
      <div className="flex justify-between gap-2">
        <h2 className="text-sm font-black">{t('Deposits')}</h2>
        <p className="text-sm font-black">{money(deposit.total)}</p>
      </div>
      <p className="text-[11px] text-slate-500">{deposit.receivedAt ? t('received {date} · ref {reference}', { date: deposit.receivedAt, reference: deposit.reference ?? '' }) : t('not received yet')}</p>
      {deposit.carriedIn && <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300">{t('{amount} carried over from {lease}', { amount: money(carriedTotal(deposit.carriedIn)), lease: deposit.carriedIn.leaseId })}{!deposit.receivedAt && toCollect > 0 ? ` · ${t('{amount} still to pay', { amount: money(toCollect) })}` : ''}</p>}
      {deposit.carriedOut && <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300">{t('{amount} carried over to {lease}', { amount: money(carriedTotal(deposit.carriedOut)), lease: deposit.carriedOut.leaseId })}</p>}
      {(lease.utilitiesUnpaid ?? 0) > 0 && lease.deposit.refundable.includes('UTILITY') && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('Utility bills unpaid: {amount}', { amount: money(lease.utilitiesUnpaid!) })}</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {kinds.map(kind => {
          const refund = deposit.refunds.find(item => item.kind === kind);
          return (
            <li key={kind} className="py-1.5 text-xs space-y-0.5">
              <div className="flex justify-between gap-2"><span>{t(DEPOSIT_LABEL[kind])}</span><span className="font-bold">{money(amountOf(kind))}</span></div>
              {refund && <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">{t('Refunded {amount} · ref {reference}', { amount: money(refund.amount), reference: refund.reference })}</p>}
              {refund?.deductions.map((item, index) => <p key={index} className="text-[11px] text-slate-500">− {money(item.amount)}: {item.reason}</p>)}
              {!refund && deposit.refundable.includes(kind) && mode !== kind && <button type="button" onClick={() => open(kind)} className="text-[11px] font-black text-emerald-700 dark:text-emerald-400">{t('Refund this deposit')}</button>}
            </li>
          );
        })}
      </ul>
      {deposit.refundDueBy && !deposit.returnedAt && <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{t('Security and utility deposits to be refunded by {date}.', { date: deposit.refundDueBy })}</p>}

      {lease.canRecordDeposit && mode !== 'receive' && <button type="button" onClick={() => open('receive')} className={secondary}>{t('Record deposits received ({amount})', { amount: money(toCollect) })}</button>}

      {mode === 'receive' && (
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.recordLeaseDeposit(lease.id, { reference: reference.trim(), receivedAt: date })); }}>
          <input required minLength={3} maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} placeholder={t('Transfer reference in your bank')} className={input} />
          <input required type="date" max={today()} value={date} onChange={(event) => setDate(event.target.value)} className={input} />
          <div className="grid grid-cols-2 gap-2">
            <button type="submit" disabled={busy} className={primary}>{t('Save')}</button>
            <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
          </div>
        </form>
      )}

      {refundKind && (
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.refundLeaseDeposit(lease.id, { kind: refundKind, deductions: deductions.map(item => ({ reason: item.reason.trim(), amount: Number(item.amount) })), reference: reference.trim(), paidAt: date })); }}>
          <p className="text-xs font-black">{t('Refund the {deposit}', { deposit: t(DEPOSIT_LABEL[refundKind]).toLowerCase() })}</p>
          <p className="text-[11px] text-slate-500">{t(DEPOSIT_HINT[refundKind])}</p>
          {deductions.map((item, index) => (
            <div key={index} className="grid grid-cols-[1fr_7rem_auto] gap-2 items-end">
              <input required minLength={3} maxLength={300} value={item.reason} onChange={(event) => setDeductions(current => current.map((row, i) => (i === index ? { ...row, reason: event.target.value } : row)))} placeholder={t('Reason')} className={input} />
              <input required type="number" min={0.01} step="0.01" inputMode="decimal" value={item.amount} onChange={(event) => setDeductions(current => current.map((row, i) => (i === index ? { ...row, amount: event.target.value } : row)))} placeholder={t('Amount')} className={input} />
              <button type="button" aria-label={t('Remove')} onClick={() => setDeductions(current => current.filter((_, i) => i !== index))} className="mb-1 text-xs font-black text-slate-500">✕</button>
            </div>
          ))}
          <button type="button" onClick={() => setDeductions(current => [...current, { reason: '', amount: '' }])} className="text-xs font-black text-emerald-700 dark:text-emerald-400">{t('+ Add a deduction')}</button>
          <p className={`text-xs font-black ${deducted > refundableAmount(refundKind) ? 'text-rose-700 dark:text-rose-400' : ''}`}>{t('To refund: {amount}', { amount: money(Math.max(0, refundableAmount(refundKind) - deducted)) })}</p>
          <input required minLength={3} maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} placeholder={t('Transfer reference in your bank')} className={input} />
          <input required type="date" max={today()} value={date} onChange={(event) => setDate(event.target.value)} className={input} />
          <div className="grid grid-cols-2 gap-2">
            <button type="submit" disabled={busy || deducted > refundableAmount(refundKind)} className={primary}>{t('Record the refund')}</button>
            <button type="button" onClick={() => setMode('')} className={secondary}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {error && <ErrorNote text={error} />}
    </section>
  );
};

const UTILITY_KINDS: UtilityChargeKind[] = ['ELECTRICITY', 'WATER', 'SEWERAGE', 'OTHER'];
const UTILITY_LABEL: Record<UtilityChargeKind, string> = { ELECTRICITY: 'Electricity', WATER: 'Water', SEWERAGE: 'Sewerage', OTHER: 'Other' };

/**
 * Bills the owner paid and recharges at cost, when the lease says the owner pays: one per month and kind, with the
 * bill's number so the tenant can check it. The tenant pays the owner's bank account and the owner records it.
 */
const UtilityBillsCard: React.FC<{ lease: AssetLeaseView; onChanged: (lease: AssetLeaseView) => void }> = ({ lease, onChanged }) => {
  const { t, locale } = useT();
  const money = useMoney();
  const [adding, setAdding] = useState(false);
  const [bill, setBill] = useState({ period: today().slice(0, 7), kind: 'ELECTRICITY' as UtilityChargeKind, amount: '', billReference: '', dueDate: '' });
  const [paying, setPaying] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [payment, setPayment] = useState({ reference: '', paidAt: today() });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (call: () => Promise<AssetLeaseView>) => {
    setBusy(true);
    setError('');
    try { onChanged(await call()); setAdding(false); setPaying(null); setRemoving(null); } catch (cause) { setError(errorText(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };
  const open = () => { setBill({ period: today().slice(0, 7), kind: 'ELECTRICITY', amount: '', billReference: '', dueDate: '' }); setError(''); setAdding(true); };
  const label = (row: LeaseUtilityRow) => new Date(`${row.period}-01T00:00:00`).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const rows = lease.utilities ?? [];
  return (
    <section className={`${card} space-y-2`}>
      <h2 className="text-sm font-black">{t('Utility bills')}</h2>
      <p className="text-[11px] text-slate-500">{t('The owner pays the bills and charges them at cost. Unpaid: {amount}', { amount: money(lease.currency, lease.utilitiesUnpaid ?? 0) })}</p>
      {rows.length === 0 && <p className="text-xs text-slate-500">{t('No bill recorded yet.')}</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map(row => (
          <li key={row.id} className="py-2 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold">{t(UTILITY_LABEL[row.kind])} · {label(row)}</p>
                <p className="text-[11px] text-slate-500">{t('bill {reference}', { reference: row.billReference })} · {row.status === 'PAID' ? t('paid {date} · ref {reference}', { date: row.paidAt ?? '', reference: row.reference ?? '' }) : t('due {date}', { date: row.dueDate })}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-black">{money(row.currency, row.amount)}</p>
                <p className={`text-[11px] font-black ${RENT_STYLE[row.status]}`}>{t(RENT_LABEL[row.status])}</p>
              </div>
            </div>
            {lease.canChargeUtilities && row.status !== 'PAID' && paying !== row.id && removing !== row.id && (
              <div className="flex gap-4">
                <button type="button" onClick={() => { setPaying(row.id); setRemoving(null); setPayment({ reference: '', paidAt: today() }); }} className="text-[11px] font-black text-emerald-700 dark:text-emerald-400">{t('Record as received')}</button>
                <button type="button" onClick={() => { setRemoving(row.id); setPaying(null); setReason(''); }} className="text-[11px] font-black text-slate-500">{t('Remove')}</button>
              </div>
            )}
            {paying === row.id && (
              <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.recordLeaseUtilityPayment(lease.id, row.id, payment)); }}>
                <input required minLength={3} maxLength={120} value={payment.reference} onChange={(event) => setPayment(current => ({ ...current, reference: event.target.value }))} placeholder={t('Transfer reference in your bank')} className={input} />
                <input required type="date" max={today()} value={payment.paidAt} onChange={(event) => setPayment(current => ({ ...current, paidAt: event.target.value }))} className={input} />
                <div className="grid grid-cols-2 gap-2">
                  <button type="submit" disabled={busy} className={primary}>{t('Save')}</button>
                  <button type="button" onClick={() => setPaying(null)} className={secondary}>{t('Cancel')}</button>
                </div>
              </form>
            )}
            {removing === row.id && (
              <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.removeLeaseUtilityCharge(lease.id, row.id, reason.trim())); }}>
                <input required minLength={3} maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('Why this bill is removed')} className={input} />
                <div className="grid grid-cols-2 gap-2">
                  <button type="submit" disabled={busy} className={primary}>{t('Remove')}</button>
                  <button type="button" onClick={() => setRemoving(null)} className={secondary}>{t('Cancel')}</button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      {lease.canChargeUtilities && !adding && <button type="button" onClick={open} className={secondary}>{t('Add a bill')}</button>}
      {adding && (
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); act(() => apiClient.addLeaseUtilityCharge(lease.id, { period: bill.period, kind: bill.kind, amount: Number(bill.amount), billReference: bill.billReference.trim(), ...(bill.dueDate ? { dueDate: bill.dueDate } : {}) })); }}>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold text-slate-500">{t('Month of the bill')}<input required type="month" value={bill.period} onChange={(event) => setBill(current => ({ ...current, period: event.target.value }))} className={input} /></label>
            <label className="block text-xs font-bold text-slate-500">{t('Bill for')}<select value={bill.kind} onChange={(event) => setBill(current => ({ ...current, kind: event.target.value as UtilityChargeKind }))} className={input}>{UTILITY_KINDS.map(kind => <option key={kind} value={kind}>{t(UTILITY_LABEL[kind])}</option>)}</select></label>
          </div>
          <label className="block text-xs font-bold text-slate-500">{t('Amount on the bill (RM)')}<input required type="number" min={0.01} step="0.01" inputMode="decimal" value={bill.amount} onChange={(event) => setBill(current => ({ ...current, amount: event.target.value }))} className={input} /></label>
          <label className="block text-xs font-bold text-slate-500">{t('Bill number')}<input required minLength={3} maxLength={120} value={bill.billReference} onChange={(event) => setBill(current => ({ ...current, billReference: event.target.value }))} className={input} /></label>
          <label className="block text-xs font-bold text-slate-500">{t('Pay by (14 days if left empty)')}<input type="date" min={today()} value={bill.dueDate} onChange={(event) => setBill(current => ({ ...current, dueDate: event.target.value }))} className={input} /></label>
          <div className="grid grid-cols-2 gap-2">
            <button type="submit" disabled={busy} className={primary}>{t('Save')}</button>
            <button type="button" onClick={() => setAdding(false)} className={secondary}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {error && <ErrorNote text={error} />}
    </section>
  );
};

/** Super Admin and Country Admin set the utility deposit a new unit starts with in each state. The owner can still change it. */
const UtilityDepositSettings: React.FC = () => {
  const { t } = useT();
  const [data, setData] = useState<UtilityDepositRules | null>(null);
  const [form, setForm] = useState({ state: '', months: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { apiClient.getUtilityDepositRules().then(setData).catch((cause) => setError(errorText(cause, t('The settings could not be loaded.')))); }, [t]);
  const act = async (call: () => Promise<UtilityDepositRules>) => {
    setBusy(true);
    setError('');
    try { setData(await call()); setForm({ state: '', months: '' }); } catch (cause) { setError(errorText(cause, t('That did not go through.'))); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 in-[.leasing-web]:max-w-2xl">
      <p className="text-xs text-slate-500">{t('The utility deposit, in months of rent, that a new unit starts with in each state. The owner can change it, and units already listed keep theirs.')}</p>
      {error && <ErrorNote text={error} />}
      {!data && !error && <p className="text-sm text-slate-500">{t('Loading...')}</p>}
      {data && (
        <section className={`${card} space-y-2`}>
          <p className="text-xs font-bold">{t('Every other state: {months} month(s)', { months: data.defaultMonths })}</p>
          {data.rules.length === 0 && <p className="text-xs text-slate-500">{t('No state has its own rule yet.')}</p>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.rules.map(rule => (
              <li key={rule.state} className="flex items-center justify-between gap-2 py-2 text-xs">
                <button type="button" onClick={() => setForm({ state: rule.state, months: String(rule.months) })} className="font-bold text-left">{rule.state}: {t('{months} month(s)', { months: rule.months })}</button>
                <button type="button" disabled={busy} onClick={() => act(() => apiClient.removeUtilityDepositRule(rule.state))} className="font-black text-slate-500 disabled:opacity-50">{t('Remove')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form className={`${card} space-y-2`} onSubmit={(event) => { event.preventDefault(); act(() => apiClient.setUtilityDepositRule({ state: form.state.trim(), months: Number(form.months) })); }}>
        <div className="grid grid-cols-[1fr_7rem] gap-2">
          <label className="block text-xs font-bold text-slate-500">{t('State')}<input required minLength={2} maxLength={80} value={form.state} onChange={(event) => setForm(current => ({ ...current, state: event.target.value }))} placeholder={t('as written on the asset, e.g. Pulau Pinang')} className={input} /></label>
          <label className="block text-xs font-bold text-slate-500">{t('Months')}<input required type="number" min={0} max={12} step="0.5" value={form.months} onChange={(event) => setForm(current => ({ ...current, months: event.target.value }))} className={input} /></label>
        </div>
        <button type="submit" disabled={busy} className={primary}>{t('Save')}</button>
      </form>
    </div>
  );
};
