import React from 'react';
import { Globe2, Coins, Users, ShieldCheck, Building2, FileCheck, TrendingUp, Zap, Lock, ChevronRight } from 'lucide-react';
import { useRBAC } from '../../rbac/RBACContext';
import { MetricCard } from './MetricCard';
import { NetworkDashboardWidgets } from './NetworkDashboardWidgets';
import { AssetItem, ContractItem, NavTab } from '../../types';
import { useT } from '../../mobile/i18n';

interface ExecutiveDashboardWidgetsProps {
  currentRole: string;
  assets: AssetItem[];
  contracts: ContractItem[];
  setTab: (tab: NavTab) => void;
}

/** Marks the sample figures the demo shows in place of the database ones. */
const DemoTag = () => { const { t } = useT(); return <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">{t('Demo data')}</p>; };

export const ExecutiveDashboardWidgets: React.FC<ExecutiveDashboardWidgetsProps> = ({
  currentRole,
  assets,
  contracts,
  setTab
}) => {
  const { t } = useT();
  const { canAccessTab, authMode } = useRBAC();
  // Outside the demo the figures come from the database; the sample figures below are for the demo only.
  if (authMode !== 'DEMO' && (currentRole === 'Super Admin' || currentRole === 'Country Admin')) {
    return <NetworkDashboardWidgets scope={currentRole === 'Super Admin' ? 'global' : 'country'} setTab={setTab} />;
  }
  if (currentRole === 'Super Admin') {
    return (
      <div className="space-y-3">
        <DemoTag />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label={t('Global D-8 Nodes')} value={t('8 / 8 Active')} sub={t('100% Uptime')} icon={<Globe2 className="w-5 h-5 text-purple-500" />} />
          <MetricCard label={t('Platform Total Value Locked')} value="$148.5M USD" sub={t('+18.4% YoY Growth')} icon={<Coins className="w-5 h-5 text-emerald-500" />} />
          <MetricCard label={t('Total D-8 System Users')} value="14,280" sub={t('across 8 Nations')} icon={<Users className="w-5 h-5 text-blue-500" />} />
          <MetricCard label={t('Root System Health')} value="99.98%" sub={t('0 Critical Alerts')} icon={<ShieldCheck className="w-5 h-5 text-teal-500" />} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-md space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-purple-500" />
              <span>{t('D-8 Regional Country Node Status')}</span>
            </h3>
            <div className="space-y-3">
              {[
                { country: t('Pakistan (PK)'), code: 'PK', tvl: '$42.1M', status: 'Optimal', latency: '12ms' },
                { country: t('Turkey (TR)'), code: 'TR', tvl: '$31.8M', status: 'Optimal', latency: '18ms' },
                { country: t('Indonesia (ID)'), code: 'ID', tvl: '$28.4M', status: 'Optimal', latency: '24ms' },
                { country: t('Malaysia (MY)'), code: 'MY', tvl: '$22.0M', status: 'Optimal', latency: '15ms' },
                { country: t('Nigeria (NG)'), code: 'NG', tvl: '$12.2M', status: 'Syncing', latency: '45ms' },
                { country: t('Egypt (EG)'), code: 'EG', tvl: '$12.0M', status: 'Optimal', latency: '32ms' }
              ].map((node, i) => (
                <div key={i} className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
                  <span className="font-extrabold text-slate-900 dark:text-white">{node.country}</span>
                  <div className="flex items-center gap-4">
                    <span className="font-mono text-slate-500">{node.tvl} TVL</span>
                    <span className="font-mono text-slate-400">{node.latency}</span>
                    <span className="px-2 py-0.5 rounded-md font-extrabold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                      {node.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-md space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-500" />
              <span>{t('Super-Admin Controls (MVP)')}</span>
            </h3>
            <div className="space-y-2 text-xs">
              <button disabled title={t('Global audit API is not available in the MVP')} className="w-full p-3 bg-slate-100/60 dark:bg-slate-700/40 text-slate-400 font-bold rounded-xl text-left flex items-center justify-between cursor-not-allowed">
                <span>{t('Global Audit Run (Unavailable)')}</span>
                <Lock className="w-4 h-4 text-slate-400" />
              </button>
              <button disabled title={t('Emergency freeze workflow is not available in the MVP')} className="w-full p-3 bg-rose-500/5 text-rose-400/70 font-bold rounded-xl text-left flex items-center justify-between cursor-not-allowed border border-rose-500/10">
                <span>{t('Emergency Protocol (Unavailable)')}</span>
                <Lock className="w-4 h-4" />
              </button>
              {canAccessTab('ledger') && (
                <button onClick={() => setTab('ledger')} title={t('Opens the MVP ledger view with demo data')} className="w-full p-3 bg-slate-100 dark:bg-slate-700/60 hover:bg-slate-200 font-bold rounded-xl text-left flex items-center justify-between cursor-pointer">
                  <span>{t('View Audit Ledger (Demo Data)')}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (currentRole === 'Country Admin') {
    return (
      <div className="space-y-3">
        <DemoTag />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard label={t('Regional Node TVL')} value="$42,100,000 USD" sub={t('Malaysia Node #1')} icon={<Building2 className="w-5 h-5 text-emerald-500" />} />
          <MetricCard label={t('Active Local Assets')} value={assets.length.toString()} sub={t('Verified & Registered')} icon={<Coins className="w-5 h-5 text-blue-500" />} />
          <MetricCard label={t('Active Smart Sukuk')} value={contracts.length.toString()} sub="Mudarabah & Musharakah" icon={<FileCheck className="w-5 h-5 text-teal-500" />} />
          <MetricCard label={t('Regional Yield YTD')} value={t('9.45% Avg')} sub={t('Net Distribution')} icon={<TrendingUp className="w-5 h-5 text-amber-500" />} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-md space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-emerald-500" />
                <span>{t('Regional Approval Queue')}</span>
              </h3>
              <span className="text-xs text-slate-500 font-bold">{t('Real approvals are in your to-do list above')}</span>
            </div>

            <div className="space-y-3">
              <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700/60 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <h4 className="text-xs font-black text-slate-900 dark:text-white">{t('Kuala Lumpur Logistics Hub Pool ($12,500,000)')}</h4>
                  <p className="text-[11px] text-slate-500">{t('Requested by Indus Logistics Group • Shariah Screened')}</p>
                </div>
                <span className="text-[11px] font-bold text-slate-400">{t('Sample listing')}</span>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700/60 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <h4 className="text-xs font-black text-slate-900 dark:text-white">{t('Lahore Green Sukuk Pool ($5,000,000)')}</h4>
                  <p className="text-[11px] text-slate-500">{t('Mudarabah Structure • AAOIFI Fatwa Verified')}</p>
                </div>
                <span className="text-[11px] font-bold text-slate-400">{t('Sample listing')}</span>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-md space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white">{t('Regional Quick Tools')}</h3>
            <div className="space-y-2 text-xs">
              {canAccessTab('assets') && (
                <button onClick={() => setTab('assets')} className="w-full p-3 bg-slate-100 dark:bg-slate-700/60 font-bold rounded-xl text-left flex justify-between cursor-pointer">
                  <span>{t('Manage Regional Assets ({assetsCount})', { assetsCount: assets.length })}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
              )}
              {canAccessTab('pooling') && (
                <button onClick={() => setTab('pooling')} className="w-full p-3 bg-slate-100 dark:bg-slate-700/60 font-bold rounded-xl text-left flex justify-between cursor-pointer">
                  <span>{t('National Waqf Pool Overview')}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
              )}
              {canAccessTab('ledger') && (
                <button onClick={() => setTab('ledger')} className="w-full p-3 bg-slate-100 dark:bg-slate-700/60 font-bold rounded-xl text-left flex justify-between cursor-pointer">
                  <span>{t('Inspect Audit Ledger')}</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
