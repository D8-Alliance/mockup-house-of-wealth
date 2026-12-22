import React, { useState } from 'react';
import { 
  Coins, 
  FileText, 
  Calculator, 
  Download, 
  Search, 
  ShieldCheck, 
  ArrowUpRight, 
  ArrowDownLeft, 
  CheckCircle2, 
  Building, 
  Globe2, 
  Clock, 
  FileSpreadsheet,
  HelpCircle
} from 'lucide-react';
import { LanguageCode } from '../types';
import { TRANSLATIONS } from '../data/translations';
import { ZakatCalculatorCard } from './financials/ZakatCalculatorCard';
import { StatementsPanel } from './financials/StatementsPanel';
import { TaxStatementPanel } from './financials/TaxStatementPanel';
import { useRBAC } from '../rbac/RBACContext';
import { canInvest } from '../rbac/menuVisibility';
import { apiClient, BackendInvestmentOrder } from '../services/apiClient';
import { ProfitDistributionPanel } from './finance/ProfitDistributionPanel';
import { useT } from '../mobile/i18n';

interface FinancialTransaction {
  id: string;
  type: string;
  amount: number;
  /** Outside the demo, each ledger transaction keeps its own currency; amounts are never added across currencies. */
  currency?: string;
  date: string;
  counterparty: string;
  status: string;
  referenceHash: string;
}

const money = (value: number, currency = 'USD') => `${currency === 'MYR' ? 'RM ' : currency === 'USD' ? '$' : currency + ' '}${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const words = (code: string) => code.toLowerCase().split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

export const FinancialsView: React.FC = () => {
  const { t } = useT();
  const [activeTab, setActiveTab] = useState<'transactions' | 'statements' | 'profit' | 'zakat' | 'settlement' | 'distribution'>('transactions');
  const [searchTerm, setSearchTerm] = useState('');
  const { authMode, currentRole } = useRBAC();
  const live = authMode !== 'DEMO';
  const investor = canInvest(currentRole);
  // The distribution endpoints accept these two roles only.
  const distributes = live && (currentRole === 'Super Admin' || currentRole === 'Settlement Officer');
  // Outside the demo: the double-entry ledger and the investor orders, from the server.
  const [ledgerRows, setLedgerRows] = useState<FinancialTransaction[] | null>(null);
  const [orders, setOrders] = useState<BackendInvestmentOrder[] | null>(null);
  const [loadError, setLoadError] = useState('');
  React.useEffect(() => {
    if (!live) return;
    setLoadError('');
    if (investor) {
      // An investor's transactions are their own orders and profit; the platform ledger is for staff.
      void Promise.all([apiClient.getInvestmentOrders(), apiClient.getMyDistributions()])
        .then(([mine, profit]) => {
          setOrders(mine);
          const rows = [
            ...mine.map((order) => ({
              id: order.orderNumber,
              type: order.status === 'CANCELLED' ? 'Investment (cancelled)' : 'Investment',
              amount: Number(order.amount),
              currency: order.currency,
              at: order.settledAt ?? order.createdAt,
              counterparty: order.pool?.poolName ?? order.poolId,
              status: order.status === 'SETTLED' ? 'Settled' : order.status === 'PENDING' ? 'Waiting for transfer' : 'Cancelled',
              referenceHash: order.paymentReference ? t('Bank ref {ref}', { ref: order.paymentReference }) : t('Order {number}', { number: order.orderNumber }),
            })),
            ...profit.map((row) => ({
              id: row.id,
              type: 'Profit',
              amount: row.amount,
              currency: row.currency,
              at: row.paidAt ?? row.earnedAt,
              counterparty: `${row.poolName} · ${row.periodName}`,
              status: row.paid ? 'Paid' : 'Earned, payout pending',
              referenceHash: t('Distribution {id}', { id: row.id }),
            })),
          ];
          setLedgerRows(rows.sort((a, b) => b.at.localeCompare(a.at)).map(({ at, ...row }) => ({ ...row, date: new Date(at).toLocaleString() })));
        })
        .catch((cause) => { setLedgerRows([]); setLoadError(cause instanceof Error ? cause.message : t('Your transactions could not be loaded.')); });
      return;
    }
    void apiClient.getFinancialLedger()
      .then((items) => setLedgerRows(items.map((item) => ({
        id: item.transactionNumber,
        type: words(item.transactionType),
        // A balanced transaction: its debits equal its credits, so the debit side is its amount.
        amount: item.entries.filter((entry) => entry.direction === 'DEBIT').reduce((sum, entry) => sum + Number(entry.amount), 0),
        currency: item.currency,
        date: new Date(item.createdAt).toLocaleString(),
        counterparty: item.description,
        status: item.status === 'POSTED' ? 'Settled' : words(item.status),
        referenceHash: words(item.referenceType) + ' ' + item.referenceId,
      }))))
      .catch((cause) => { setLedgerRows([]); setLoadError(cause instanceof Error ? cause.message : t('The ledger could not be loaded.')); });
    void apiClient.getInvestmentOrders().then(setOrders).catch(() => setOrders([]));
  }, [live, investor]);


  // Transactions list
  const [transactions] = useState<FinancialTransaction[]>([
    {
      id: 'TX-8081',
      type: 'Profit Disbursement',
      amount: 28500,
      date: '2026-07-28 14:22',
      counterparty: 'KL Logistics Sukuk Mudarib',
      status: 'Settled',
      referenceHash: '0x9a8f...32b1'
    },
    {
      id: 'TX-8082',
      type: 'Zakat Channeling',
      amount: 12500,
      date: '2026-07-20 09:15',
      counterparty: 'D-8 Central Zakat & Waqf Foundation',
      status: 'Settled',
      referenceHash: '0x4c21...87e9'
    },
    {
      id: 'TX-8083',
      type: 'Capital Injection',
      amount: 250000,
      date: '2026-07-15 11:00',
      counterparty: 'Malayan Islamic Banking Corp',
      status: 'Settled',
      referenceHash: '0x1e55...09a4'
    },
    {
      id: 'TX-8084',
      type: 'SWIFT Settlement',
      amount: 50000,
      date: '2026-08-01 16:40',
      counterparty: 'Meezan Bank - SWIFT OUT',
      status: 'Pending Clearance',
      referenceHash: '0x7b34...12c8'
    }
  ]);

  const filteredTx = (live ? ledgerRows ?? [] : transactions).filter(t => 
    t.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
    t.counterparty.toLowerCase().includes(searchTerm.toLowerCase()) ||
    t.type.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-8 animate-fade-in">
      
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 mb-2 border border-cyan-500/20">
            {t('Islamic Financial Accounting & Audit')}
          </span>
          <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">
            {t('Financial Module & Zakat Reporting')}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('Complete transaction accounting, Mudarabah profit sharing splits, Nisab-verified Zakat calculations, and SWIFT settlements.')}
          </p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => setActiveTab('statements')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl shadow-md text-white bg-emerald-600 hover:bg-emerald-700 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t('Export Statement')}</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white dark:bg-slate-800 p-2 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm flex flex-wrap gap-2">
        <button
          onClick={() => setActiveTab('transactions')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'transactions' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          {investor && live ? t('My transactions') : t('Transactions Ledger')}
        </button>
        <button
          onClick={() => setActiveTab('zakat')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'zakat' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          {t('Zakat')}
        </button>
        <button
          onClick={() => setActiveTab('profit')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'profit' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          {t('Profit Sharing Calculator')}
        </button>
        <button
          onClick={() => setActiveTab('settlement')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'settlement' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          {live ? t('Settlement') : t('SWIFT Clearance Queue')}
        </button>
        {distributes && (
          <button
            onClick={() => setActiveTab('distribution')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'distribution' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {t('Profit distribution')}
          </button>
        )}
        <button
          onClick={() => setActiveTab('statements')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'statements' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          {t('Statements')}
        </button>
      </div>

      {/* Content based on Active Tab */}
      {live && loadError && <p role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-xs font-bold text-rose-700 dark:text-rose-300">{loadError}</p>}

      {activeTab === 'transactions' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm overflow-hidden space-y-4 p-5">
          <div className="flex flex-col sm:flex-row gap-4 justify-between items-center">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input 
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder={t('Search transactions...')}
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <span className="text-xs text-slate-400 font-bold">{t('{count} Entries Found', { count: filteredTx.length })}</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900/60 text-[11px] font-extrabold text-slate-400 uppercase tracking-wider border-b border-slate-200/60 dark:border-slate-700/60">
                  <th className="p-3.5">{t('ID & Reference')}</th>
                  <th className="p-3.5">{t('Transaction Type')}</th>
                  <th className="p-3.5">{t('Counterparty')}</th>
                  <th className="p-3.5">{t('Date & Time')}</th>
                  <th className="p-3.5">{t('Amount')}</th>
                  <th className="p-3.5 text-right">{t('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 text-xs">
                {filteredTx.map(tx => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-700/30">
                    <td className="p-3.5 font-bold text-slate-900 dark:text-white">
                      <div>{tx.id}</div>
                      <div className="text-[10px] text-slate-400 font-mono">{tx.referenceHash}</div>
                    </td>
                    <td className="p-3.5 font-semibold text-slate-700 dark:text-slate-300">{t(tx.type)}</td>
                    <td className="p-3.5 text-slate-600 dark:text-slate-400">{tx.counterparty}</td>
                    <td className="p-3.5 text-slate-500">{tx.date}</td>
                    <td className="p-3.5 font-black text-slate-900 dark:text-white whitespace-nowrap">{money(tx.amount, tx.currency)}</td>
                    <td className="p-3.5 text-right">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border ${
                        tx.status === 'Settled' ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20' : 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                      }`}>
                        {t(tx.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredTx.length === 0 && <p className="p-4 text-xs text-slate-500">{live && !ledgerRows ? t('Loading...') : investor && live ? t('No investment or profit yet.') : t('No ledger transaction yet.')}</p>}
          </div>
        </div>
      )}

      {activeTab === 'zakat' && (
        <ZakatCalculatorCard />
      )}

      {activeTab === 'profit' && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-sm max-w-2xl space-y-5">
          <h3 className="text-lg font-black text-slate-900 dark:text-white">{t('Mudarabah Profit Split Calculator')}</h3>
          <p className="text-xs text-slate-500">{t('Calculate profit sharing ratios between Capital Provider (Rab-ul-Mal) and Enterprise Manager (Mudarib).')}</p>
          
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="font-bold text-slate-400 mb-1">{t('Capital Provider Share')}</div>
              <div className="text-xl font-black text-emerald-600">70%</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="font-bold text-slate-400 mb-1">{t('Mudarib Manager Share')}</div>
              <div className="text-xl font-black text-blue-600">30%</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'distribution' && distributes && <ProfitDistributionPanel />}

      {activeTab === 'settlement' && live && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-sm space-y-4">
          <h3 className="text-lg font-black text-slate-900 dark:text-white">{t('Investor Payment Settlement')}</h3>
          <p className="text-xs text-slate-500">{t('Investor transfers and whether Finance has matched each to the bank statement. Newest first.')}</p>
          {!orders && <p className="text-xs text-slate-500">{t('Loading...')}</p>}
          {orders && orders.length === 0 && <p className="text-xs text-slate-500">{t('No investor order yet.')}</p>}
          {orders?.map(order => (
            <div key={order.id} className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 text-xs">
              <div>
                <div className="font-bold text-slate-900 dark:text-white">{order.orderNumber} · {order.pool?.poolName ?? order.poolId}</div>
                <div className="text-slate-400">{money(Number(order.amount), order.currency)} · {t('placed {date}', { date: new Date(order.createdAt).toLocaleDateString() })}{order.paymentReference ? ` · ${t('bank ref {ref}', { ref: order.paymentReference })}` : ''}</div>
              </div>
              <span className={`px-3 py-1 rounded-full font-bold border self-start sm:self-auto ${order.status === 'SETTLED' ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20' : order.status === 'PENDING' ? 'bg-amber-500/10 text-amber-600 border-amber-500/20' : 'bg-slate-500/10 text-slate-500 border-slate-500/20'}`}>
                {order.status === 'SETTLED' ? t('Settled') + (order.settledAt ? ' ' + new Date(order.settledAt).toLocaleDateString() : '') : order.status === 'PENDING' ? t('Waiting for Finance') : t('Cancelled')}
              </span>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'settlement' && !live && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-6 shadow-sm space-y-4">
          <h3 className="text-lg font-black text-slate-900 dark:text-white">{t('SWIFT Interbank Settlement Clearance')}</h3>
          <p className="text-xs text-slate-500">{t('Cross-border transfers cleared via central D-8 node clearance network.')}</p>
          <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 flex justify-between items-center text-xs">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">{t('SWIFT Transfer #SW-9021')}</div>
              <div className="text-slate-400">{t('$50,000 USD → Malayan Banking Berhad')}</div>
            </div>
            <span className="px-3 py-1 rounded-full bg-amber-500/10 text-amber-600 font-bold border border-amber-500/20">
              {t('Clearing Stage 2/3')}
            </span>
          </div>
        </div>
      )}

      {activeTab === 'statements' && <div className="space-y-6"><StatementsPanel /><TaxStatementPanel /></div>}

    </div>
  );
};
