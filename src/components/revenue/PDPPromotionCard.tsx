import React, { useState, useEffect } from 'react';
import { 
  Megaphone, 
  Sparkles, 
  Calendar, 
  Eye, 
  MousePointerClick, 
  Users, 
  ShieldAlert
  ,Receipt, RefreshCw
} from 'lucide-react';
import { marketplaceMonetisationService } from '../../revenue/marketplaceMonetisationService';
import { PROMOTION_DISCLAIMER_TEXT } from '../../revenue/marketplaceMonetisationConfig';
import { PromoteProjectModal } from './PromoteProjectModal';
import { apiClient } from '../../services/apiClient';
import { authService } from '../../auth/services/authService';
import { useT } from '../../mobile/i18n';

interface PDPPromotionCardProps {
  projectId: string;
  /** The reference number shown instead of the internal id. */
  projectCode?: string;
  projectTitle: string;
  currentStatus: string;
  orgName: string;
  onRefresh?: () => void;
}

export const PDPPromotionCard: React.FC<PDPPromotionCardProps> = ({
  projectId, projectCode,
  projectTitle,
  currentStatus,
  orgName,
  onRefresh
}) => {
  const { t } = useT();
  const [showPromoteModal, setShowPromoteModal] = useState(false);
  // Starts empty: figures come only from the project's own campaigns on the server.
  const [pdpDetails, setPdpDetails] = useState<ReturnType<typeof marketplaceMonetisationService.getPDPPromotionDetails>>({ hasPromotion: false, promotionStatus: 'Organic (Free Listing)', badgeType: null, packageName: 'Free Project Listing', startDate: '-', endDate: 'Continuous', views: 0, clicks: 0, leads: 0, promotionCost: 0, currency: 'MYR', campaignId: null, ctr: 0, conversionRate: 0 });
  const promotable = ['Approved', 'Funding Open', 'Pooling', 'Funded'].includes(currentStatus);
  const [paymentHistory, setPaymentHistory] = useState<Awaited<ReturnType<typeof apiClient.getProjectPromotions>>>([]);

  const refreshPromotionDetails = async () => {
    try {
      const campaigns = await apiClient.getProjectPromotions(projectId);
      setPaymentHistory(campaigns);
      const campaign = campaigns.find((item) => item.status === 'ACTIVE' || item.status === 'PENDING_PAYMENT');
      if (!campaign) {
        setPdpDetails({ hasPromotion: false, promotionStatus: 'Organic (Free Listing)', badgeType: null, packageName: 'Free Project Listing', startDate: '-', endDate: 'Continuous', views: 0, clicks: 0, leads: 0, promotionCost: 0, currency: 'MYR', campaignId: null, ctr: 0, conversionRate: 0 });
        return;
      }
      const views = campaign.views || 0;
      const clicks = campaign.clicks || 0;
      setPdpDetails({ hasPromotion: true, promotionStatus: `${campaign.badgeType} (${campaign.status})`, badgeType: campaign.badgeType, packageName: campaign.packageName, startDate: campaign.startDate.slice(0, 10), endDate: campaign.endDate?.slice(0, 10) || 'Continuous', views, clicks, leads: campaign.investorLeads || 0, promotionCost: Number(campaign.priceMYR), currency: 'MYR', campaignId: campaign.id, ctr: views ? Number(((clicks / views) * 100).toFixed(2)) : 0, conversionRate: 0 });
    } catch {
      // Not readable for this role: the card stays at zero rather than showing sample figures.
    }
  };

  useEffect(() => {
    void refreshPromotionDetails();
    const update = () => {
      if (authService.getAuthState().session?.user.activeRole !== 'Project Sponsor') {
        setPdpDetails(marketplaceMonetisationService.getPDPPromotionDetails(projectId, projectTitle, orgName));
      }
    };
    const unsub = marketplaceMonetisationService.subscribe(update);
    return unsub;
  }, [projectId, projectTitle, orgName]);

  const handlePromotionSuccess = () => {
    void refreshPromotionDetails();
    if (onRefresh) onRefresh();
  };

  const confirmPayment = async (campaignId: string) => { await apiClient.confirmProjectPromotionPayment(projectId, campaignId); await refreshPromotionDetails(); if (onRefresh) onRefresh(); };

  const getBadgeStyle = () => {
    if (pdpDetails.badgeType === 'Featured') {
      return 'bg-amber-500 text-slate-950 border-amber-600 font-black';
    }
    if (pdpDetails.badgeType === 'Sponsored') {
      return 'bg-blue-600 text-white border-blue-700 font-black';
    }
    if (pdpDetails.badgeType === 'Promoted') {
      return 'bg-purple-600 text-white border-purple-700 font-black';
    }
    return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 font-bold';
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('Marketplace Monetisation & PDP Visibility')}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] border ${getBadgeStyle()}`}>
                {t(pdpDetails.badgeType || 'Free Listing')}
              </span>
            </div>
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              {t('Project Promotion & Campaign Analytics')}
            </h3>
          </div>
        </div>

        <button
          onClick={() => setShowPromoteModal(true)}
          disabled={!promotable}
          title={promotable ? t('Promote this project in the marketplace') : t('Promotion opens once the project is approved')}
          className="px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"
        >
          <Sparkles className="w-4 h-4" />
          <span>{t('Promote Project')}</span>
        </button>
      </div>

      {/* Grid of Key PDP Fields */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        {/* Project Name */}
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
          <span className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">{t('Project')}</span>
          <span className="font-extrabold text-slate-900 dark:text-white line-clamp-1" title={projectTitle}>
            {projectTitle}
          </span>
          <span className="text-[10px] text-slate-400 font-mono block mt-0.5">{projectCode ?? projectId}</span>
        </div>

        {/* Current Status */}
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
          <span className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">{t('Current Status')}</span>
          <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
            {currentStatus}
          </span>
          <span className="text-[10px] text-slate-400 block mt-0.5">{orgName}</span>
        </div>

        {/* Promotion Status */}
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
          <span className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">{t('Promotion Status')}</span>
          <span className="font-extrabold text-amber-600 dark:text-amber-400">
            {t(pdpDetails.promotionStatus)}
          </span>
          <span className="text-[10px] text-slate-400 block mt-0.5">{t(pdpDetails.packageName)}</span>
        </div>

        {/* Promotion Cost */}
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
          <span className="text-[10px] font-bold text-slate-400 uppercase block mb-0.5">{t('Promotion Cost')}</span>
          <span className="font-black text-slate-900 dark:text-white text-sm">
            {pdpDetails.promotionCost === 0 ? t('Free (RM0)') : `RM ${pdpDetails.promotionCost.toLocaleString()}`}
          </span>
          <span className="text-[10px] text-slate-400 block mt-0.5">{pdpDetails.currency}</span>
        </div>
      </div>

      {paymentHistory.length > 0 && (
        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
          <div className="flex items-center gap-2 font-black text-sm text-slate-900 dark:text-white"><Receipt className="w-4 h-4 text-amber-500" /> {t('Payment & Receipt History')}</div>
          {paymentHistory.map((campaign) => (
            <div key={campaign.id} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div><div className="font-bold text-slate-900 dark:text-white">{t(campaign.packageName)}</div><div className="text-[10px] text-slate-500">MYR {Number(campaign.priceMYR).toLocaleString()} • {campaign.payment?.method || campaign.paymentMethod} • {campaign.payment?.status || campaign.paymentStatus}</div></div>
              <div className="flex gap-2">
                {campaign.payment?.status === 'PENDING' && <button onClick={() => void confirmPayment(campaign.id)} className="px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-[10px] flex items-center gap-1"><RefreshCw className="w-3 h-3" /> {t('Confirm Payment')}</button>}
                {campaign.payment?.status === 'PAID' && <button onClick={() => void apiClient.downloadPromotionReceipt(projectId, campaign.id)} className="px-3 py-2 rounded-xl bg-slate-900 text-white font-bold text-[10px] flex items-center gap-1"><Receipt className="w-3 h-3" /> {t('Download Receipt')}</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Date & Performance Metrics Shelf */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-1">
        {/* Start Date */}
        <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
          <div>
            <span className="text-[10px] font-bold text-slate-400 block">{t('Start Date')}</span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{pdpDetails.startDate}</span>
          </div>
        </div>

        {/* End Date */}
        <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
          <div>
            <span className="text-[10px] font-bold text-slate-400 block">{t('End Date')}</span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{t(pdpDetails.endDate)}</span>
          </div>
        </div>

        {/* Views */}
        <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <Eye className="w-4 h-4 text-blue-500 shrink-0" />
          <div>
            <span className="text-[10px] font-bold text-slate-400 block">{t('Views')}</span>
            <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
              {pdpDetails.views.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Clicks */}
        <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <MousePointerClick className="w-4 h-4 text-purple-500 shrink-0" />
          <div>
            <span className="text-[10px] font-bold text-slate-400 block">{t('Clicks (CTR)')}</span>
            <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
              {pdpDetails.clicks.toLocaleString()} <span className="text-[10px] font-normal text-purple-500">({pdpDetails.ctr}%)</span>
            </span>
          </div>
        </div>

        {/* Leads */}
        <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2.5 col-span-2 sm:col-span-1">
          <Users className="w-4 h-4 text-emerald-500 shrink-0" />
          <div>
            <span className="text-[10px] font-bold text-slate-400 block">{t('Investor Leads')}</span>
            <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
              {pdpDetails.leads} inquiries
            </span>
          </div>
        </div>
      </div>

      {/* Regulatory & Commercial Disclosure Bar */}
      <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 text-[10px] text-slate-500 dark:text-slate-400 flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-slate-700 dark:text-slate-300">{t('Regulatory Placement Disclosure:')} </span>
          <span>{PROMOTION_DISCLAIMER_TEXT}</span>
        </div>
      </div>

      {/* Promote Modal */}
      {showPromoteModal && (
        <PromoteProjectModal
          projectId={projectId}
          projectTitle={projectTitle}
          orgName={orgName}
          onClose={() => setShowPromoteModal(false)}
          onSuccess={handlePromotionSuccess}
        />
      )}
    </div>
  );
};
