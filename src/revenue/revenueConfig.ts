import { 
  MembershipPlan, 
  PDPPlan, 
  ProjectPromotionPackage, 
  FutureRevenueItem 
} from './revenueTypes';

export const MEMBERSHIP_PLANS_CONFIG: MembershipPlan[] = [
  {
    id: 'plan_free',
    tier: 'FREE',
    name: 'Wealth Pooling Free',
    badge: 'Standard Access',
    monthlyPriceMYR: 0,
    annualPriceMYR: 0,
    monthlyPriceUSD: 0,
    annualPriceUSD: 0,
    aiCreditsMonthly: 20,
    description: 'Everything you need to invest in Shariah wealth pools and manage your wealth. AI tools included with a small monthly credit allowance.',
    featureAccess: [
      'Invest in approved Shariah wealth pools',
      'Portfolio, wallet and profit tracking',
      'Investor statements and tax summary (PDF)',
      'Zakat calculator with online payment to your zakat authority',
      'Beneficiaries, hibah and estate planning',
      'AI Wealth Engine: 20 AI credits a month',
      'Sponsors: the first feasibility analysis of each project is free'
    ],
    projectAccess: 'Same approved pools for every plan',
    reportsAccess: 'Investor statements and tax summary (PDF)',
    analyticsAccess: 'Portfolio and profit tracking',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Retail Investor'],
    isPopular: false
  },
  {
    id: 'plan_plus',
    tier: 'PLUS',
    name: 'Wealth Pooling Plus',
    badge: 'Popular for Active Investors',
    monthlyPriceMYR: 39,
    annualPriceMYR: 390,
    monthlyPriceUSD: 9,
    annualPriceUSD: 90,
    aiCreditsMonthly: 100,
    description: 'Everything in Free, plus an AI risk check on any pool before you invest, and 5 times the AI credits.',
    featureAccess: [
      'Everything in Free',
      'AI risk check on any pool before you invest',
      '100 AI credits a month (5 times Free)'
    ],
    projectAccess: 'Same approved pools for every plan',
    reportsAccess: 'Investor statements and tax summary (PDF)',
    analyticsAccess: 'Portfolio and profit tracking',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Retail Investor', 'HNWI Investor'],
    isPopular: true
  },
  {
    id: 'plan_pro',
    tier: 'PROFESSIONAL',
    name: 'Wealth Pooling Professional',
    badge: 'For Wealth Managers & Family Offices',
    monthlyPriceMYR: 149,
    annualPriceMYR: 1490,
    monthlyPriceUSD: 35,
    annualPriceUSD: 350,
    aiCreditsMonthly: 400,
    description: 'Everything in Plus, plus a full AI due diligence report on any pool before you invest, and 20 times the AI credits.',
    featureAccess: [
      'Everything in Plus',
      'AI due diligence report on any pool: financial model, evidence gaps, tranches and results so far',
      '400 AI credits a month (20 times Free)'
    ],
    projectAccess: 'Same approved pools for every plan',
    reportsAccess: 'Investor statements and tax summary (PDF)',
    analyticsAccess: 'Portfolio and profit tracking',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Professional Investor', 'Family Office', 'Corporate Investor', 'HNWI Investor'],
    isPopular: false
  },
  {
    id: 'plan_enterprise',
    tier: 'ENTERPRISE',
    name: 'Wealth Pooling Enterprise',
    badge: 'Institutional & Sovereign Nodes',
    monthlyPriceMYR: 999,
    annualPriceMYR: 9990,
    monthlyPriceUSD: 240,
    annualPriceUSD: 2400,
    aiCreditsMonthly: 2500,
    description: 'Everything in Professional, with a large AI credit allowance for institutions. Pricing agreed with our team.',
    featureAccess: [
      'Everything in Professional',
      '2,500 AI credits a month',
      'Pricing agreed with our team'
    ],
    projectAccess: 'Same approved pools for every plan',
    reportsAccess: 'Investor statements and tax summary (PDF)',
    analyticsAccess: 'Portfolio and profit tracking',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Institutional Investor', 'Corporate Investor', 'Organisation', 'Enterprise'],
    isPopular: false,
    isCustomPricing: true
  }
];

export const PDP_PLANS_CONFIG: PDPPlan[] = [
  {
    id: 'pdp_free',
    tier: 'FREE_PDP',
    name: 'PDP Standard',
    priceMYR: 0,
    priceUSD: 0,
    billingInterval: 'monthly',
    activeProjectLimit: 1,
    listingAllowanceMonthly: 1,
    aiCreditsMonthly: 50,
    featuredAllowanceMonthly: 0,
    reportAllowanceMonthly: 1,
    supportLevel: 'Standard Community Support',
    features: [
      '1 Active Capital Campaign',
      'Basic Investor Q&A Channel',
      'Standard Milestone Tracking & Escrow',
      '50 AI Assistance Credits/mo'
    ]
  },
  {
    id: 'pdp_pro',
    tier: 'PRO_PDP',
    name: 'PDP Professional Sponsor',
    priceMYR: 99,
    priceUSD: 24,
    billingInterval: 'monthly',
    activeProjectLimit: 5,
    listingAllowanceMonthly: 5,
    aiCreditsMonthly: 300,
    featuredAllowanceMonthly: 1,
    reportAllowanceMonthly: 5,
    supportLevel: 'Priority Sponsor Desk (< 12h)',
    features: [
      'Up to 5 Active Capital Campaigns',
      '1 Free Featured Project Promotion per quarter',
      'Automated Shariah Milestone Signoff Engine',
      'Investor Analytics & Lead Management CRM',
      '300 AI Credits for Prospectus Drafting'
    ]
  },
  {
    id: 'pdp_enterprise',
    tier: 'ENTERPRISE_PDP',
    name: 'PDP Apex & GLC Sponsor',
    priceMYR: 499,
    priceUSD: 120,
    billingInterval: 'monthly',
    activeProjectLimit: 50,
    listingAllowanceMonthly: 20,
    aiCreditsMonthly: 1500,
    featuredAllowanceMonthly: 4,
    reportAllowanceMonthly: 20,
    supportLevel: 'Dedicated Apex Account Manager',
    features: [
      'Unlimited / Up to 50 Active Capital Campaigns',
      'Cooperative / Plantation Multi-estate Hierarchy (FELDA, FELCRA, RISDA, MARA)',
      '4 Featured Promotion Slots per month',
      'Priority Shariah Scholar Board Vetting Queue',
      'Dedicated Custom Escrow & IsDB Clearing Gateway'
    ]
  }
];

export const PROJECT_PROMOTION_PACKAGES: ProjectPromotionPackage[] = [
  {
    id: 'promo_standard',
    title: 'Standard Organic Placement',
    durationDays: 0,
    priceMYR: 0,
    priceUSD: 0,
    creditsCost: 0,
    badgeText: 'Promoted',
    placement: 'Regular Marketplace Search & Category Feed',
    description: 'Standard organic listing displayed across relevant category filters and search results.'
  },
  {
    id: 'promo_featured_7d',
    title: 'Featured Boost (7 Days)',
    durationDays: 7,
    priceMYR: 99,
    priceUSD: 24,
    creditsCost: 50,
    badgeText: 'Featured',
    placement: 'Top 3 Carousel on Marketplace & Category Banner',
    description: 'Pinned placement in top discovery shelf with prominent "Featured" badge and category spotlight for 7 days.'
  },
  {
    id: 'promo_featured_30d',
    title: 'High-Impact Sponsor Spotlight (30 Days)',
    durationDays: 30,
    priceMYR: 299,
    priceUSD: 70,
    creditsCost: 150,
    badgeText: 'Sponsored',
    placement: 'Prime Hero Carousel, Top Category Ranking & Weekly D-8 Investor Digest',
    description: 'Maximum visibility with sponsored spotlight tag, 30 days prominent placement, and inclusion in weekly investor newsletters.'
  }
];

export const CREDIT_TOPUP_PACKAGES = [
  { id: 'topup_50', credits: 50, priceMYR: 25, priceUSD: 6, bonusCredits: 0, popular: false },
  { id: 'topup_250', credits: 250, priceMYR: 99, priceUSD: 24, bonusCredits: 25, popular: true },
  { id: 'topup_1000', credits: 1000, priceMYR: 349, priceUSD: 85, bonusCredits: 150, popular: false }
];

export const FUTURE_REVENUE_CONFIG: FutureRevenueItem[] = [
  {
    id: 'fut_tx_fee',
    name: 'Pooling & Syndication Success Fee',
    category: 'Success Fee',
    description: '0.25% - 0.75% transaction fee applied upon successful closing and disbursement of capital pooling campaigns.',
    regulatoryStatus: 'FUTURE / REGULATORY REVIEW REQUIRED',
    projectedTimeline: 'Phase 2 (Post Sandbox Regulatory Clearance)',
    targetJurisdictions: ['Securities Commission Malaysia (SC)', 'OJK Indonesia', 'CMB Turkey', 'Securities Commission Malaysia']
  },
  {
    id: 'fut_token_fee',
    name: 'Digital Sukuk Asset Tokenization Protocol Fee',
    category: 'Digital Asset / Token',
    description: 'Smart contract minting and on-chain ledger registry fee per tokenized Sukuk tranche issuance.',
    regulatoryStatus: 'FUTURE / REGULATORY REVIEW REQUIRED',
    projectedTimeline: 'Phase 3 (Post DLT License Authorization)',
    targetJurisdictions: ['Securities Commission Malaysia Regulatory Sandbox', 'SC Digital Asset Guidelines', 'Bappebti Indonesia']
  },
  {
    id: 'fut_secondary_fee',
    name: 'Secondary Market Liquidity & Matching Spread',
    category: 'Secondary Market Fee',
    description: '0.15% fee on peer-to-peer liquidity transfers and secondary trading of fractionalized assets.',
    regulatoryStatus: 'FUTURE / REGULATORY REVIEW REQUIRED',
    projectedTimeline: 'Phase 3 (Exchange Operator License)',
    targetJurisdictions: ['Labuan FSA', 'Bursa Malaysia', 'Borsa Istanbul']
  }
];

// ToyyibPay charges its FPX fee to the payer (server sets billChargeToCustomer=0).
// Keep in sync with TOYYIBPAY_FPX_FEE_MYR in server/src/membership/membership.service.ts.
export const TOYYIBPAY_FPX_FEE_MYR = 1;

/**
 * The PDP plans sponsors choose from on the Membership page, the same plans as the server's
 * (server/src/membership/membership.service.ts, pdp_*). Only what the platform does is listed;
 * planned items show as "Coming soon" in the comparison table.
 */
export const PDP_MEMBERSHIP_PLANS: MembershipPlan[] = [
  {
    id: 'pdp_free',
    tier: 'FREE_PDP',
    name: 'PDP Standard',
    badge: 'Every sponsor',
    monthlyPriceMYR: 0,
    annualPriceMYR: 0,
    monthlyPriceUSD: 0,
    annualPriceUSD: 0,
    aiCreditsMonthly: 50,
    description: 'Everything a sponsor needs to take one project through review, funding and profit distribution.',
    featureAccess: ['1 active project at a time', '50 AI credits a month', 'First feasibility analysis of each project version free'],
    projectAccess: '1 active project at a time',
    reportsAccess: 'Project statements and performance reports',
    analyticsAccess: 'Funding total',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Delivery Partner / Project Sponsor'],
    isPopular: false
  },
  {
    id: 'pdp_pro',
    tier: 'PRO_PDP',
    name: 'PDP Professional Sponsor',
    badge: 'Recommended for PDPs',
    monthlyPriceMYR: 99,
    annualPriceMYR: 990,
    monthlyPriceUSD: 24,
    annualPriceUSD: 240,
    aiCreditsMonthly: 300,
    description: 'For sponsors running several projects: more projects at once, more AI credits, free re-runs and an included featured promotion.',
    featureAccess: ['5 active projects at a time', '300 AI credits a month', '3 free feasibility re-runs per project version', '1 featured promotion (30 days) every 3 months'],
    projectAccess: '5 active projects at a time',
    reportsAccess: 'Project statements and performance reports',
    analyticsAccess: 'Funding total',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Delivery Partner / Project Sponsor'],
    isPopular: true
  },
  {
    id: 'pdp_enterprise',
    tier: 'ENTERPRISE_PDP',
    name: 'PDP Apex & GLC Sponsor',
    badge: 'Groups and GLCs',
    monthlyPriceMYR: 499,
    annualPriceMYR: 4990,
    monthlyPriceUSD: 120,
    annualPriceUSD: 1200,
    aiCreditsMonthly: 1500,
    description: 'For apex bodies, GLCs and groups: unlimited projects, unlimited free feasibility runs and two featured promotions a month.',
    featureAccess: ['Unlimited active projects', '1,500 AI credits a month', 'Every feasibility run free', '2 featured promotions (30 days) a month'],
    projectAccess: 'Unlimited active projects',
    reportsAccess: 'Project statements and performance reports',
    analyticsAccess: 'Funding total',
    alertsAccess: 'In-app notifications',
    organizationFeatures: 'Individual account',
    apiAccess: 'No API access yet',
    supportLevel: 'Help Center and in-app support',
    recommendedFor: ['Delivery Partner / Project Sponsor'],
    isPopular: false
  }
];
