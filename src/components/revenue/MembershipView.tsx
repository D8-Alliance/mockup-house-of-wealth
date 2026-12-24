import React, { useState, useEffect } from 'react';
import { 
  Sparkles, 
  CreditCard, 
  Coins, 
  Building2
} from 'lucide-react';
import { 
  MembershipPlan, 
  UserMembership, 
  HoWCreditBalance, 
  CreditTransaction, 
  BillingInterval,
  MembershipTier
} from '../../revenue/revenueTypes';
import { revenueService } from '../../revenue/revenueService';
import { MembershipCard } from './MembershipCard';
import { PlanComparisonTable } from './PlanComparisonTable';
import { PDP_MEMBERSHIP_PLANS } from '../../revenue/revenueConfig';
import { PDP_FEATURE_MATRIX, PDP_MATRIX_CATEGORIES } from '../../revenue/featureMatrixConfig';
import { UpgradeModal } from './UpgradeModal';
import { CreditBalanceModal } from './CreditBalanceModal';
import { toCreditEntry } from './creditHistory';
import { BillingTransactionsView } from './BillingTransactionsView';
import { apiClient, apiErrorMessage, BackendMembershipStatus } from '../../services/apiClient';
import { formatDate } from './membershipFormat';
import { useT } from '../../mobile/i18n';

interface MembershipViewProps {
  userId?: string;
  userRole?: string;
}

export const MembershipView: React.FC<MembershipViewProps> = ({ 
  userId = 'USR-8821',
  userRole = 'investor'
}) => {
  const { t } = useT();
  // Sponsors (delivery partners) are on the PDP plans; everyone else on the member plans. The server holds the same split.
  const isSponsor = ['Project Sponsor', 'Project Manager', 'sponsor', 'pdp'].includes(userRole);
  // Read from the role on every render, so switching role while this page is open shows the right plans.
  const [memberPlans, setMemberPlans] = useState<MembershipPlan[]>(revenueService.getPlans());
  const plans = isSponsor ? PDP_MEMBERSHIP_PLANS : memberPlans;
  const [membership, setMembership] = useState<UserMembership>(revenueService.getUserMembership(userId));
  const [creditBalance, setCreditBalance] = useState<HoWCreditBalance>({ userId, totalCredits: 0, usedCredits: 0, availableCredits: 0, monthlyAllowance: 0, purchasedCredits: 0, resetDate: '' });
  // The member's real credit history and billing count, from the server.
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [billingCount, setBillingCount] = useState(0);
  const [aiModuleDisabled, setAiModuleDisabled] = useState(false);

  const [activeTab, setActiveTab] = useState<'plans' | 'credits' | 'billing'>('plans');

  const [selectedPlanForUpgrade, setSelectedPlanForUpgrade] = useState<{ plan: MembershipPlan; interval: BillingInterval } | null>(null);
  const [showCreditModal, setShowCreditModal] = useState(false);

  useEffect(() => {
    const unsub = revenueService.subscribe(() => {
      setMemberPlans(revenueService.getPlans());
    });
    return unsub;
  }, [userId]);

  const refreshCreditHistory = () => Promise.all([
    apiClient.getMembershipCreditUsage().then(rows => setTransactions(rows.map(row => toCreditEntry(row, t)))),
    apiClient.getMembershipTransactions().then(rows => setBillingCount(rows.length)),
  ]).catch(() => undefined);

  const refreshCreditBalance = () => apiClient.getMembershipCreditSummary().then(summary => setCreditBalance({
    userId: summary.userId,
    totalCredits: summary.totalPoolCredits,
    usedCredits: summary.usedThisMonth,
    availableCredits: summary.availableBalance,
    monthlyAllowance: summary.monthlyAllowance,
    purchasedCredits: summary.purchasedCredits ?? summary.additionalCredits,
    resetDate: summary.resetDate,
  })).catch(() => undefined);

  const [membershipStatus, setMembershipStatus] = useState<BackendMembershipStatus | null>(null);
  const refreshMembership = () => apiClient.getMembershipStatus().then((status) => {
    setMembershipStatus(status);
    setMembership({
      userId: status.userId,
      planId: status.planId,
      tier: status.tier as MembershipTier,
      billingInterval: status.billingInterval,
      status: 'Active',
      currentPeriodStart: status.currentPeriodStart,
      currentPeriodEnd: status.currentPeriodEnd,
      autoRenew: status.autoRenew,
      paymentMethodSummary: status.paymentMethodSummary,
      aiCreditsRemaining: status.aiCreditsRemaining,
      aiCreditsTotal: status.aiCreditsTotal,
    });
  }).catch(() => undefined);

  useEffect(() => {
    void refreshCreditBalance();
    void refreshMembership();
    void refreshCreditHistory();
  }, []);

  // ToyyibPay sends the payer back with ?status_id=&billcode=&order_id=. Confirm the
  // payment with the API (which re-checks ToyyibPay) instead of trusting the query string.
  const [paymentNotice, setPaymentNotice] = useState<{ tone: 'success' | 'pending' | 'error'; text: string } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentId = params.get('order_id');
    if (!paymentId) return;
    window.history.replaceState(null, '', window.location.pathname);
    setPaymentNotice({ tone: 'pending', text: t('Confirming your ToyyibPay payment…') });
    void apiClient.verifyMembershipPayment(paymentId)
      .then((result) => {
        const paid = result.productType === 'MEMBERSHIP' ? t('Your membership plan is now active.')
          : result.productType === 'PROJECT_PROMOTION' ? t('Your project promotion is now active.')
          : t('Your AI credits have been added.');
        if (result.status === 'PAID') setPaymentNotice({ tone: 'success', text: `${t('Payment received.')} ${paid}` });
        else if (result.status === 'FAILED') setPaymentNotice({ tone: 'error', text: t('ToyyibPay reported the payment as unsuccessful. You have not been charged for this order.') });
        else setPaymentNotice({ tone: 'pending', text: t('ToyyibPay has not confirmed this payment yet. Refresh this page in a few minutes.') });
        void refreshCreditBalance();
        void refreshMembership();
      })
      .catch((cause) => setPaymentNotice({ tone: 'error', text: apiErrorMessage(cause, t('Unable to confirm the payment.')) }));
  }, []);

  useEffect(() => {
    void apiClient.getFeatureModules()
      .then(modules => setAiModuleDisabled(modules.some(module => module.moduleKey === 'AI_INTELLIGENCE' && module.mode === 'DISABLED')))
      .catch(() => setAiModuleDisabled(false));
  }, []);

  if (aiModuleDisabled) {
    return (
      <div className="p-8 rounded-3xl bg-slate-900 text-white border border-amber-500/30 shadow-xl space-y-3">
        <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">{t('AI Membership Unavailable')}</span>
        <h1 className="text-2xl font-black">{t('AI plans and credits are temporarily hidden')}</h1>
        <p className="text-sm text-slate-300 max-w-2xl">
          {t('AI Intelligence is not active while its provider integration is being completed. AI subscriptions, credit purchases, and AI allowances are unavailable until Platform Administration re-enables the module.')}
        </p>
      </div>
    );
  }

  const currentPlan = plans.find(p => p.id === membership.planId) || plans[0];

  const handleSelectPlan = (plan: MembershipPlan, interval: BillingInterval) => {
    setSelectedPlanForUpgrade({ plan, interval });
  };

  // Errors propagate so UpgradeModal can show them to the user.
  const handleConfirmUpgrade = async (planId: string, interval: BillingInterval, method: string, creditsToApply = 0) => {
    const result = await apiClient.upgradeMembership({ planId, billingInterval: interval, paymentMethod: method, creditsToApply }) as { paymentUrl?: string };
    if (result.paymentUrl) {
      window.location.assign(result.paymentUrl);
      return;
    }
    await Promise.all([refreshMembership(), refreshCreditBalance(), refreshCreditHistory()]);
    window.dispatchEvent(new Event('ai-credits-changed'));
    setSelectedPlanForUpgrade(null);
  };

  // Renewal re-buys the current plan and interval; the backend extends from the current end date.
  const handleRenew = () => {
    if (currentPlan.monthlyPriceMYR === 0) return;
    setSelectedPlanForUpgrade({ plan: currentPlan, interval: membership.billingInterval });
  };

  const handleTopUpCredits = async (packageId: string, method: string) => {
    const payment = await apiClient.topUpMembershipCredits(packageId, method);
    if (payment.paymentUrl) {
      window.location.assign(payment.paymentUrl);
      return;
    }
    await Promise.all([refreshCreditBalance(), refreshCreditHistory()]);
  };

  return (
    <div className="space-y-8 animate-fade-in pb-12">
      {paymentNotice && (
        <div className={`p-4 rounded-2xl border text-sm font-semibold flex items-start justify-between gap-3 ${
          paymentNotice.tone === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800/50 dark:text-emerald-300'
            : paymentNotice.tone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800/50 dark:text-rose-300'
              : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800/50 dark:text-amber-300'
        }`}>
          <span>{paymentNotice.text}</span>
          <button onClick={() => setPaymentNotice(null)} className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer">{t('Dismiss')}</button>
        </div>
      )}
      {membershipStatus && (membershipStatus.lifecycleStatus === 'EXPIRING_SOON' || membershipStatus.lifecycleStatus === 'GRACE') && (
        <div className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          membershipStatus.lifecycleStatus === 'GRACE'
            ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800/50 dark:text-rose-300'
            : 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-800/50 dark:text-amber-300'
        }`}>
          <div className="text-sm">
            <div className="font-black">
              {membershipStatus.lifecycleStatus === 'GRACE'
                ? t('Your {plan} plan ended on {date}', { plan: t(membershipStatus.planName), date: formatDate(membershipStatus.currentPeriodEnd) })
                : t('Your {plan} plan ends in {count} day(s)', { plan: t(membershipStatus.planName), count: membershipStatus.daysRemaining })}
            </div>
            <div className="text-xs mt-0.5 opacity-90">
              {membershipStatus.lifecycleStatus === 'GRACE'
                ? t('Plan features stay available until {date}. After that the account moves to the Free plan.', { date: formatDate(membershipStatus.graceEndsAt) })
                : t('Renew before {date} to keep your plan. Renewing early adds a full period after the current end date.', { date: formatDate(membershipStatus.currentPeriodEnd) })}
            </div>
          </div>
          <button onClick={handleRenew} className="shrink-0 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">{t('Renew now')}</button>
        </div>
      )}
      {/* Membership Dashboard Header Card */}
      <MembershipCard
        membershipStatus={membershipStatus}
        onRenew={handleRenew}
        membership={membership}
        currentPlan={currentPlan}
        creditBalance={creditBalance}
        onOpenUpgradeModal={() => setSelectedPlanForUpgrade({ plan: currentPlan.monthlyPriceMYR === 0 ? plans[1] : plans[2] ?? plans[1], interval: 'monthly' })}
        onOpenCreditModal={() => setShowCreditModal(true)}
      />

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-bold overflow-x-auto">
        {[
          isSponsor
            ? { id: 'plans', label: 'PDP Sponsor Plans', icon: <Building2 className="w-4 h-4 text-blue-500" /> }
            : { id: 'plans', label: 'Intelligence Plans', icon: <Sparkles className="w-4 h-4 text-emerald-500" /> },
          { id: 'credits', label: t('AI Credits ({count})', { count: creditBalance.availableCredits }), icon: <Coins className="w-4 h-4 text-amber-500" /> },
          { id: 'billing', label: t('Billing & Receipts ({count})', { count: billingCount }), icon: <CreditCard className="w-4 h-4 text-blue-500" /> }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl transition-all cursor-pointer whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {tab.icon}
            <span>{t(tab.label)}</span>
          </button>
        ))}
      </div>

      {/* Plans View */}
      {activeTab === 'plans' && isSponsor && membershipStatus?.pdp && <PdpUsageStrip usage={membershipStatus.pdp} credits={currentPlan.aiCreditsMonthly} />}
      {activeTab === 'plans' && (isSponsor ? (
        <PlanComparisonTable
          plans={plans}
          currentTier={membership.tier}
          onSelectPlan={handleSelectPlan}
          matrix={PDP_FEATURE_MATRIX}
          categories={PDP_MATRIX_CATEGORIES}
          title="PDP Sponsor Plans"
          subtitle="Every sponsor gets the feasibility analysis, Shariah review, funding tranches and profit distribution. Paid plans add more projects at once, more AI credits, free feasibility re-runs and included promotions."
        />
      ) : (
        <PlanComparisonTable
          plans={plans}
          currentTier={membership.tier}
          onSelectPlan={handleSelectPlan}
        />
      ))}

      {/* Credits Ledger Tab */}
      {activeTab === 'credits' && (
        <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="font-black text-lg text-slate-900 dark:text-white">
                {t('Wealth Pooling AI Credits Usage & Ledger')}
              </h3>
              <p className="text-xs text-slate-500">
                {t('Every credit used, bought, applied to a plan or expired, newest first.')}
              </p>
            </div>
            <button
              onClick={() => setShowCreditModal(true)}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow cursor-pointer flex items-center gap-1.5"
            >
              <Coins className="w-4 h-4" />
              <span>{t('Purchase Credits')}</span>
            </button>
          </div>

          <div className="space-y-2">
            {transactions.length === 0 && <p className="text-xs text-slate-500">{t('No credit activity yet.')}</p>}
            {transactions.map(tx => (
              <div key={tx.id} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">{tx.description}</div>
                  <div className="text-[11px] text-slate-400 font-mono mt-0.5">{tx.timestamp} • {tx.type}</div>
                </div>
                <div className="text-right">
                  <div className={`font-mono font-black text-sm ${tx.isDebit ? 'text-rose-500' : 'text-emerald-500'}`}>
                    {tx.isDebit ? `-${tx.amount}` : `+${tx.amount}`}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">{t('Bal:')} {tx.balanceAfter}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Billing & Invoices Tab */}
      {activeTab === 'billing' && (
        <BillingTransactionsView />
      )}

      {/* Upgrade Checkout Modal */}
      {selectedPlanForUpgrade && (
        <UpgradeModal
          plan={selectedPlanForUpgrade.plan}
          interval={selectedPlanForUpgrade.interval}
          membershipStatus={membershipStatus}
          onClose={() => setSelectedPlanForUpgrade(null)}
          onConfirm={handleConfirmUpgrade}
        />
      )}

      {/* Credits Top-up Modal */}
      {showCreditModal && (
        <CreditBalanceModal
          creditBalance={creditBalance}
          transactions={transactions}
          onClose={() => setShowCreditModal(false)}
          onTopUp={handleTopUpCredits}
        />
      )}

    </div>
  );
};

/** What the sponsor's PDP plan allows and how much the organisation has used, from the server. */
const PdpUsageStrip: React.FC<{ usage: NonNullable<BackendMembershipStatus['pdp']>; credits: number }> = ({ usage, credits }) => {
  const { t } = useT();
  const promo = usage.includedPromotions;
  const items = [
    { label: t('Active projects'), value: usage.activeProjectLimit === null ? t('{count} (unlimited)', { count: usage.activeProjects }) : `${usage.activeProjects} / ${usage.activeProjectLimit}` },
    { label: t('AI credits a month'), value: credits.toLocaleString() },
    { label: t('Free feasibility re-runs'), value: usage.freeFeasibilityReruns === null ? t('Unlimited') : usage.freeFeasibilityReruns === 0 ? t('None (paid with credits)') : t('{count} per version', { count: usage.freeFeasibilityReruns }) },
    { label: t('Included promotions left'), value: promo.count ? t('{left} of {count} (every {days} days)', { left: promo.remaining, count: promo.count, days: promo.periodDays }) : t('None') },
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {items.map(item => (
        <div key={item.label} className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
          <p className="text-[10px] uppercase font-black text-slate-400 tracking-wider">{item.label}</p>
          <p className="text-sm font-black text-slate-900 dark:text-white mt-1">{item.value}</p>
        </div>
      ))}
    </div>
  );
};
