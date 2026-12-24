import React, { useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { MembershipPlan, MembershipTier, BillingInterval, FeatureMatrixItem } from '../../revenue/revenueTypes';
import { COMPREHENSIVE_FEATURE_MATRIX } from '../../revenue/featureMatrixConfig';
import { useT } from '../../mobile/i18n';

const MEMBER_CATEGORIES = ['Core Access', 'AI Intelligence', 'Risk & Due Diligence', 'Ecosystem & Governance'];
// Which matrix column each plan reads: PDP Standard the free column, Professional and Apex the last two.
const MATRIX_KEY: Record<MembershipTier, 'free' | 'plus' | 'professional' | 'enterprise'> = { FREE: 'free', PLUS: 'plus', PROFESSIONAL: 'professional', ENTERPRISE: 'enterprise', FREE_PDP: 'free', PRO_PDP: 'professional', ENTERPRISE_PDP: 'enterprise' };

interface PlanComparisonTableProps {
  plans: MembershipPlan[];
  currentTier: MembershipTier;
  onSelectPlan: (plan: MembershipPlan, interval: BillingInterval) => void;
  /** Rows and their categories; the investor plans' by default. */
  matrix?: FeatureMatrixItem[];
  categories?: string[];
  title?: string;
  subtitle?: string;
}

export const PlanComparisonTable: React.FC<PlanComparisonTableProps> = ({
  plans,
  currentTier,
  onSelectPlan,
  matrix = COMPREHENSIVE_FEATURE_MATRIX,
  categories = MEMBER_CATEGORIES,
  title = 'Transparent Membership & Intelligence Tiers',
  subtitle = 'Every plan can invest, track its portfolio, pay zakat and use the AI assistant. Paid plans add AI checks of a pool before you invest, and more AI credits each month.'
}) => {
  const { t } = useT();
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [currency, setCurrency] = useState<'MYR' | 'USD'>('MYR');

  const renderValue = (value: string | boolean) => {
    if (value === true) return <span className="inline-flex p-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><Check className="w-4 h-4" /></span>;
    if (value === false) return <span className="inline-flex p-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400"><X className="w-4 h-4" /></span>;
    return <span className={`text-xs font-semibold ${value === 'Coming soon' ? 'text-slate-400 italic' : 'text-slate-800 dark:text-slate-200'}`}>{t(value)}</span>;
  };

  // Paid plans are not auto-renewed, so they return to Free on their own when the period ends.
  const renderAction = (plan: MembershipPlan) => {
    if (plan.tier === currentTier) return <div className="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 font-bold text-[11px] flex items-center justify-center gap-1"><Check className="w-3.5 h-3.5" />{t('Current Active Plan')}</div>;
    if (plan.monthlyPriceMYR === 0) return <p className="text-[10px] text-slate-500">{plan.tier === 'FREE' ? t('Your plan returns to Free when it ends without renewal') : t('Your plan returns to {plan} when it ends without renewal', { plan: t(plan.name) })}</p>;
    return (
      <button onClick={() => onSelectPlan(plan, interval)} className={`w-full py-2 rounded-xl font-bold text-[11px] cursor-pointer ${plan.isPopular ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-slate-900 hover:bg-black dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900'}`}>
        {t('Select {plan}', { plan: t(plan.name) })}
      </button>
    );
  };

  return (
    <div className="space-y-8">
      {/* Header & Toggles */}
      <div className="text-center space-y-3 max-w-3xl mx-auto">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t('Configurable Islamic Wealth Intelligence Plans')}</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
          {t(title)}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {t(subtitle)}
        </p>

        {/* Interval & Currency Selector Controls */}
        <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
          {/* Monthly / Annual Toggle */}
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
            <button
              onClick={() => setInterval('monthly')}
              className={`px-4 py-1.5 rounded-xl transition-all cursor-pointer ${
                interval === 'monthly'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {t('Monthly Billing')}
            </button>
            <button
              onClick={() => setInterval('annual')}
              className={`px-4 py-1.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer ${
                interval === 'annual'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <span>{t('Annual (Save 17%)')}</span>
              <span className="px-1.5 py-0.5 bg-emerald-700 text-white rounded text-[10px]">{t('2 mo free')}</span>
            </button>
          </div>

          {/* Currency Toggle */}
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
            <button
              onClick={() => setCurrency('MYR')}
              className={`px-3 py-1.5 rounded-xl cursor-pointer ${
                currency === 'MYR' 
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' 
                  : 'text-slate-500'
              }`}
            >
              {t('MYR (Ringgit)')}
            </button>
            <button
              onClick={() => setCurrency('USD')}
              className={`px-3 py-1.5 rounded-xl cursor-pointer ${
                currency === 'USD' 
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' 
                  : 'text-slate-500'
              }`}
            >
              {t('USD ($)')}
            </button>
          </div>
        </div>
      </div>

      {/* One table: plans across, features down, so each feature reads across the four plans. */}
      <div className="overflow-x-auto rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
        <table className="w-full min-w-195 text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 align-top">
              <th className="p-4 w-[28%] text-[10px] uppercase font-black text-slate-400 tracking-wider align-bottom">{t('Compare plans')}</th>
              {plans.map(plan => {
                const price = currency === 'MYR'
                  ? (interval === 'monthly' ? plan.monthlyPriceMYR : Math.round(plan.annualPriceMYR / 12))
                  : (interval === 'monthly' ? plan.monthlyPriceUSD : Math.round(plan.annualPriceUSD / 12));
                return (
                  <th key={plan.id} className={`p-4 font-normal ${plan.isPopular ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''}`}>
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-black text-slate-900 dark:text-white">{t(plan.name)}</span>
                        {plan.isPopular && <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-600 text-white">{t('Most Popular')}</span>}
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl font-black text-slate-900 dark:text-white">{plan.isCustomPricing ? t('Custom') : (price === 0 ? t('Free') : `${currency === 'MYR' ? 'RM' : '$'} ${price}`)}</span>
                        {!plan.isCustomPricing && price > 0 && <span className="text-[11px] text-slate-500">{t('/ month')}</span>}
                      </div>
                      <p className="text-[11px] min-h-4">
                        {plan.isCustomPricing
                          ? <span className="text-purple-600 dark:text-purple-400 font-semibold">{t('Pricing agreed with our team')}</span>
                          : interval === 'annual' && price > 0
                            ? <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{t('Billed annually ({amount}/yr)', { amount: currency === 'MYR' ? `RM ${plan.annualPriceMYR}` : `$${plan.annualPriceUSD}` })}</span>
                            : null}
                      </p>
                      {renderAction(plan)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {categories.map(category => (
              <React.Fragment key={category}>
                <tr className="bg-slate-50 dark:bg-slate-800/60">
                  <td colSpan={plans.length + 1} className="px-4 py-2 text-[10px] uppercase font-black text-slate-500 tracking-wider">{t(category)}</td>
                </tr>
                {matrix.filter(item => item.category === category).map(item => (
                  <tr key={item.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="p-4">
                      <p className="font-bold text-slate-900 dark:text-white">{t(item.name)}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{t(item.description)}</p>
                    </td>
                    {plans.map(plan => (
                      <td key={plan.id} className={`p-4 text-center ${plan.isPopular ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''}`}>{renderValue(item[MATRIX_KEY[plan.tier]])}</td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
