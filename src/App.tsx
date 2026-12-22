import { IS_STATIC_DEMO } from './services/apiFetch';
import type { AssetTypeCode } from './services/apiClient';
import React, { useState, useEffect } from 'react';
import { NavTab, LanguageCode, UserProfile, AssetItem, ContractItem, MarketplaceItem, BeneficiaryItem, LedgerTransaction } from './types';
import { LANGUAGES } from './data/translations';
import { 
  INITIAL_ASSETS, 
  INITIAL_CONTRACTS, 
  INITIAL_MARKETPLACE, 
  INITIAL_BENEFICIARIES
} from './data/initialData';

import { RBACProvider, useRBAC } from './rbac/RBACContext';
import { PrivacyConsentGate } from './legal/PrivacyConsentGate';
import { TenancyProvider } from './tenancy/TenancyContext';
import { RoleSwitcherBar } from './rbac/RoleSwitcherBar';
import { LanguageProvider } from './mobile/i18n';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicLandingPage } from './components/landing/PublicLandingPage';

import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { MainTabViews } from './components/MainTabViews';
import { AssistantLauncher } from './ai/components/AssistantLauncher';
import { OPEN_PAGE_EVENT, PageId, WEB_ADMIN_SECTION, WEB_PAGE_ANCHOR, WEB_PAGE_TAB } from './ai/pageCommands';
import { openAdminSection } from './components/adminNavigation';
import { requestProjectRegistration } from './components/sponsor/sponsorNavigation';
import { requestProfileSection } from './components/profileNavigation';

import { CodeReviewModal } from './components/CodeReviewModal';
import { ContractWizardModal } from './components/ContractWizardModal';
import { ContractFinancialPerfModal } from './components/ContractFinancialPerfModal';
import { PDPRegistrationModal } from './pdp/components/PDPRegistrationModal';
import { LoginModal } from './components/auth/LoginModal';
import { MembershipExpiryBanner } from './components/revenue/MembershipExpiryBanner';
import { apiClient, BackendFinancialAccount, BackendLedgerTransaction } from './services/apiClient';

function MainAppContent({ user, setUser }: { user: UserProfile; setUser: React.Dispatch<React.SetStateAction<UserProfile>> }) {
  // Returning from ToyyibPay checkout lands on /membership?order_id=…; open that tab so the payment is confirmed.
  const [currentTab, setTab] = useState<NavTab>(() => new URLSearchParams(window.location.search).has('order_id') ? 'membership' : 'dashboard');
  // The chosen language is remembered on this browser.
  const [lang, setLangState] = useState<LanguageCode>(() => {
    try { return (LANGUAGES.find(l => l.code === localStorage.getItem('how-web-language'))?.code ?? 'en') as LanguageCode; } catch { return 'en'; }
  });
  const setLang = (next: LanguageCode) => {
    setLangState(next);
    try { localStorage.setItem('how-web-language', next); } catch { /* lasts for this visit only */ }
  };

  const { showLoginModal, setShowLoginModal, currentRole, canAccessTab, authMode, activeUser } = useRBAC();

  // After signing in as someone else or switching role, leave a tab the new role cannot open.
  useEffect(() => {
    if (!canAccessTab(currentTab)) setTab('dashboard');
  }, [currentRole]);

  const [assets, setAssets] = useState<AssetItem[]>(INITIAL_ASSETS);
  const [contracts, setContracts] = useState<ContractItem[]>(INITIAL_CONTRACTS);
  const [marketplace] = useState<MarketplaceItem[]>(INITIAL_MARKETPLACE);
  const [ledger, setLedger] = useState<LedgerTransaction[]>([]);
  const [financialAccounts, setFinancialAccounts] = useState<BackendFinancialAccount[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<BeneficiaryItem[]>(INITIAL_BENEFICIARIES);
  // The sample people are for the demo only (the beneficiaries screen loads a signed-in user's own from the server),
  // and a signed-in user starts with an empty list of their own.
  useEffect(() => {
    setBeneficiaries(authMode === 'DEMO' ? INITIAL_BENEFICIARIES : []);
  }, [authMode, activeUser?.id]);

  const refreshFinancialData = async () => {
    const [accounts, transactions] = await Promise.all([apiClient.getFinancialAccounts(), apiClient.getFinancialLedger()]);
    setFinancialAccounts(accounts);
    setLedger(transactions.map((transaction: BackendLedgerTransaction) => {
      const amount = transaction.entries.reduce((sum, entry) => sum + Number(entry.amount), 0) / Math.max(1, transaction.entries.length);
      const isPositive = !['DISTRIBUTION', 'REFUND', 'INTERNAL_TRANSFER'].includes(transaction.transactionType);
      return { id: transaction.id, hash: transaction.transactionNumber, date: new Date(transaction.createdAt).toLocaleDateString(), time: new Date(transaction.createdAt).toLocaleTimeString(), type: isPositive ? 'Inflow' : 'Outflow', description: transaction.description, amount, isPositive, balanceAfter: 0, status: transaction.status === 'POSTED' ? 'Completed' : 'Pending', createdAt: transaction.createdAt };
    }));
  };

  useEffect(() => { void refreshFinancialData().catch(() => undefined); }, [user.id]);

  // Modal controls
  const [codeReviewOpen, setCodeReviewOpen] = useState(false);
  const [contractWizardOpen, setContractWizardOpen] = useState(false);
  // Set when a page asks for the asset form; the type comes from a project need the owner wants to answer.
  const [assetRegisterOpen, setAssetRegisterOpen] = useState<{ type?: AssetTypeCode } | null>(null);
  const [pdpRegisterOpen, setPdpRegisterOpen] = useState(false);

  // The AI chat opens pages ("buka page register asset"); it has already checked the role may open them.
  useEffect(() => {
    const listener = (event: Event) => {
      const page = (event as CustomEvent<{ page: PageId }>).detail?.page;
      const tab = page ? WEB_PAGE_TAB[page] : null;
      if (!page || !tab || !canAccessTab(tab)) return;
      if (page === 'register-asset') setAssetRegisterOpen({});
      if (page === 'register-project') requestProjectRegistration();
      if (page === 'kyc') requestProfileSection('kyc');
      const section = WEB_ADMIN_SECTION[page];
      if (section) openAdminSection(section);
      setTab(tab);
      const anchor = WEB_PAGE_ANCHOR[page];
      if (!anchor) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      // The dashboard boxes load after the tab renders; scroll once the box is there.
      let tries = 0;
      const scroll = () => {
        const box = document.getElementById(anchor);
        if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else if (++tries < 20) window.setTimeout(scroll, 150);
      };
      window.setTimeout(scroll, 150);
    };
    window.addEventListener(OPEN_PAGE_EVENT, listener);
    return () => window.removeEventListener(OPEN_PAGE_EVENT, listener);
  }, [canAccessTab]);
  const [selectedContractPerf, setSelectedContractPerf] = useState<ContractItem | null>(null);

  const currentLangObj = LANGUAGES.find(l => l.code === lang) || LANGUAGES[0];
  const isRtl = currentLangObj.dir === 'rtl';


  const handleAddContract = (newContract: ContractItem) => {
    setContracts(prev => [newContract, ...prev]);
    setContractWizardOpen(false);
    setTab('contracts');
  };

  return (
    <ErrorBoundary>
      {/* Screens written with t('English text') show in Malay when BM is chosen; the other languages translate the menu only. */}
      <LanguageProvider fixed={lang === 'ms' ? 'ms' : 'en'}>
      <div 
        dir={isRtl ? 'rtl' : 'ltr'} 
        className="min-h-screen min-w-0 max-w-full overflow-x-hidden bg-[#f8fafc] dark:bg-[#0f172a] text-slate-800 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200"
      >
      <RoleSwitcherBar />

      <Navbar
        currentTab={currentTab}
        setTab={setTab}
        lang={lang}
        setLang={setLang}
        user={user}
        onOpenCodeReview={() => setCodeReviewOpen(true)}
        onOpenPdpRegister={() => setPdpRegisterOpen(true)}
      />

      <main className="grow min-w-0 max-w-600 w-full mx-auto px-4 sm:px-6 lg:px-8 2xl:px-12 py-8">
        {currentTab === 'dashboard' && <MembershipExpiryBanner onRenew={() => setTab('membership')} />}
        <MainTabViews
          currentTab={currentTab}
          setTab={setTab}
          lang={lang}
          user={user}
          assets={assets}
          contracts={contracts}
          marketplace={marketplace}
          ledger={ledger}
          financialAccounts={financialAccounts}
          onFinancialRefresh={refreshFinancialData}
          beneficiaries={beneficiaries}
          setBeneficiaries={setBeneficiaries}
          onOpenAssetRegister={(type) => { setAssetRegisterOpen({ type }); setTab('assets'); }}
          assetRegisterRequested={assetRegisterOpen}
          onAssetRegisterStarted={() => setAssetRegisterOpen(null)}
          onOpenContractWizard={() => setContractWizardOpen(true)}
          onOpenFinancialPerf={(c) => setSelectedContractPerf(c)}
          onOpenPdpRegister={() => setPdpRegisterOpen(true)}
          setUser={setUser}
        />
      </main>

      <Footer setTab={setTab} />

      {/* AI chat on every page; AI Wealth Engine has its own chat button in the same corner. */}
      <AssistantLauncher hidden={currentTab === 'ai-engine'} currentPage={currentTab} />

      {codeReviewOpen && <CodeReviewModal onClose={() => setCodeReviewOpen(false)} />}
      {contractWizardOpen && (
        <ContractWizardModal 
          onClose={() => setContractWizardOpen(false)} 
          onComplete={handleAddContract}
        />
      )}
      {pdpRegisterOpen && (
        <PDPRegistrationModal
          isOpen={pdpRegisterOpen}
          onClose={() => setPdpRegisterOpen(false)}
        />
      )}
      {selectedContractPerf && (
        <ContractFinancialPerfModal 
          contract={selectedContractPerf} 
          onClose={() => setSelectedContractPerf(null)} 
        />
      )}
      {showLoginModal && <LoginModal isOpen={showLoginModal} onClose={() => setShowLoginModal(false)} />}
      </div>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

export default function App() {
  const initialUser: UserProfile = {
    id: 'GUEST-001',
    name: 'Guest Visitor',
    email: 'visitor@public-d8.org',
    role: 'Guest',
    organization: 'Prospective D-8 Participant',
    organizationName: 'Prospective D-8 Participant',
    country: 'Malaysia',
    countryCode: 'MY',
    verified: false,
    avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&q=80',
    joinedDate: '2026',
    kycLevel: 'Level 1',
    preferredCurrency: 'MYR',
    autoZakatPercent: 2.5,
    twoFactorEnabled: false,
    notifyEmail: false,
    notifyPush: false,
    notifySMS: false,
    timezone: 'Asia/Kuala_Lumpur'
  };

  const [user, setUser] = useState<UserProfile>(initialUser);

  const handleUserRoleChange = (updatedUser: UserProfile) => {
    setUser(updatedUser);
  };

  return (
    <RBACProvider currentUser={user} onUserRoleChange={handleUserRoleChange}>
      <TenancyProvider>
        <AppGate>
          <MainAppContent user={user} setUser={setUser} />
        </AppGate>
      </TenancyProvider>
    </RBACProvider>
  );
}

/**
 * Entry gate for the public index page.
 *
 * - Unauthenticated visitors land on the D-8 public landing page (Guest view),
 *   restricted to the 9 member-state country nodes. The landing page carries
 *   the identity-gateway login.
 * - After sign-in (or after choosing to continue browsing as a public Guest)
 *   the full role-scoped application renders.
 */
function AppGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, guestBrowsing, enterGuestMode } = useRBAC();

  if (!isAuthenticated && !guestBrowsing) {
    return <PublicLandingPage onEnterPublicGuest={enterGuestMode} />;
  }

  // Signed-in users accept the privacy notice (PDPA) before using the app; the static demo has no server to record it.
  if (isAuthenticated && !IS_STATIC_DEMO) return <PrivacyConsentGate>{children}</PrivacyConsentGate>;
  return <>{children}</>;
}
