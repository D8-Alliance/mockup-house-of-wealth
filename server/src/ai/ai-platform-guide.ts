/**
 * Questions about the platform itself ("what does a Finance Officer do?", "di mana saya semak KYC?") are answered
 * from the role guides (knowledge/platform-guide, category PLATFORM_GUIDE), not from the AAOIFI standards: the
 * role-based test of 11 December 2026 found such questions answered with accounting standards.
 */
import { GroundedAnswer, noSourcesAnswer } from './ai-citations';
import type { ChatLanguage } from './ai-chat-language';

export const PLATFORM_GUIDE_CATEGORY = 'PLATFORM_GUIDE';

/** Each guide, by its title's role, and how a question names the role (English or Malay). */
const GUIDE_ROLES: Array<{ guide: string; named: RegExp }> = [
  { guide: 'Super Admin', named: /\bsuper\s*admin\b/i },
  { guide: 'Country Admin', named: /\bcountry\s*admin\b|\bpentadbir\s+negara\b/i },
  { guide: 'Organization Admin', named: /\borgani[sz]ation\s*admin\b|\bpentadbir\s+organisasi\b/i },
  { guide: 'Project Sponsor', named: /\bproject\s+(sponsor|manager)\b|\bpenaja(\s+projek)?\b|\bpdp\b/i },
  { guide: 'Asset Owner', named: /\basset\s+(owner|manager)s?\b|\bpemilik\s+aset\b/i },
  { guide: 'Investor', named: /\binvestors?\b|\bpelabur\b/i },
  { guide: 'Shariah Committee', named: /\bshariah\s+committee\b|\bjawatankuasa\s+shariah\b|\binvestment\s+committee\b/i },
  { guide: 'Shariah Reviewer', named: /\bshariah\s+(reviewer|advis[oe]r)s?\b|\b(penyemak|penasihat)\s+shariah\b/i },
  { guide: 'Compliance Officer', named: /\bcompliance\s+officer\b|\bpegawai\s+pematuhan\b/i },
  { guide: 'KYC Officer', named: /\bkyc\s+officer\b|\bpegawai\s+kyc\b/i },
  { guide: 'Risk Officer', named: /\brisk\s+officer\b|\bpegawai\s+risiko\b/i },
  { guide: 'Legal Officer', named: /\blegal\s+officer\b|\bpegawai\s+undang(-|\s)?undang\b/i },
  { guide: 'Finance Officer', named: /\bfinance\s+officer\b|\bpegawai\s+kewangan\b/i },
  { guide: 'Settlement Officer', named: /\bsettlement\s+officer\b|\bpegawai\s+penyelesaian\b/i },
  { guide: 'Auditor', named: /\bauditors?\b|\bjuruaudit\b/i },
  { guide: 'Estate Officer', named: /\bestate\s+officer\b|\bpegawai\s+pusaka\b/i },
  { guide: 'AI Administrator', named: /\bai\s+admin(istrator)?\b|\bpentadbir\s+ai\b/i },
  { guide: 'AML Officer', named: /\baml\s+officer\b|\bpegawai\s+aml\b/i },
  { guide: 'Fraud Analyst', named: /\bfraud\s+analyst\b|\bpenganalisis\s+penipuan\b/i },
  { guide: 'Customer Support', named: /\bcustomer\s+support\b|\bkhidmat\s+pelanggan\b/i },
];

/** The guide for a signed-in role, by its database name ("Finance_Officer"); guideForRole also takes "Finance Officer". */
const ROLE_GUIDE: Record<string, string> = {
  Super_Admin: 'Super Admin', Country_Admin: 'Country Admin', Organization_Admin: 'Organization Admin',
  Project_Sponsor: 'Project Sponsor', Project_Manager: 'Project Sponsor', Asset_Owner: 'Asset Owner', Asset_Manager: 'Asset Owner',
  Retail_Investor: 'Investor', HNWI_Investor: 'Investor', Institutional_Investor: 'Investor', Corporate_Investor: 'Investor', Family_Office: 'Investor',
  Shariah_Advisor: 'Shariah Reviewer', Shariah_Reviewer: 'Shariah Reviewer', Shariah_Committee: 'Shariah Committee',
  Compliance_Officer: 'Compliance Officer', KYC_Officer: 'KYC Officer', Risk_Officer: 'Risk Officer', Legal_Officer: 'Legal Officer',
  Finance_Officer: 'Finance Officer', Treasury_Officer: 'Finance Officer', Settlement_Officer: 'Settlement Officer', Reconciliation_Officer: 'Settlement Officer',
  Auditor: 'Auditor', Estate_Officer: 'Estate Officer', AI_Administrator: 'AI Administrator', AML_Officer: 'AML Officer',
  Fraud_Analyst: 'Fraud Analyst', Customer_Support: 'Customer Support',
};

// The platform by name, or its screens.
const PLATFORM_WORDS = /\bwealth\s*pooling\b|\bplatform\b|\b(this|the|our)\s+(system|app)\b|\b(sistem|aplikasi)\s+ini\b|\bdalam\s+sistem\b|\bportal\b|\bdashboard\b|\bpapan\s+pemuka\b|\bmy\s+reviews\b|\badmin\s+center\b|\bmini-?app\b|\bmenu\b|\bbutang\b|\bbutton\b|\bskrin\b|\bscreen\b|\bhalaman\b/i;
// What a role does or where its work is.
// Not "can", "how" or "need": "can an investor lose capital?" is a Shariah question, not one about the platform.
const ROLE_TASK_WORDS = /\b(responsibilit\w*|tanggungjawab|role|peranan|tugas|tasks?|duties|duty|job|kerja|buat|where|di\s*mana|steps?|langkah|check|semak|menyemak|review|approve|lulus|meluluskan|verify|sahkan|mengesahkan|decide|memutuskan)\b|\bdo\s*\??\s*$/i;
// "As a Finance Officer, ..." / "Sebagai Pegawai Kewangan, ..."
const AS_ROLE = /\b(as\s+(a|an|the)?|sebagai)\s+\w+/i;
// "Where can I find / check ...", "Di mana saya boleh semak ...", "How do I register ..."
const WHERE_HOW_I = /\b(where\s+(can|do|should)\s+i|di\s*mana\s+(saya|nak|boleh|perlu)|how\s+(can|do|should)\s+i|macam\s+mana\s+(saya|nak)|bagaimana\s+(saya|nak|cara))\b/i;
const SCREEN_ACTIONS = /\b(find|see|view|check|open|upload|register|change|update|submit|approve|verify|review|track|cari|lihat|tengok|semak|buka|muat\s+naik|daftar|tukar|kemas\s+kini|hantar|lulus\w*|sahkan|jejak)\b/i;

/** The guides of the roles a question names. */
export function namedGuides(message: string): string[] {
  return GUIDE_ROLES.filter((role) => role.named.test(message)).map((role) => role.guide);
}

/** The guide for the asker's role, if there is one. */
export function guideForRole(role: string | undefined | null): string | null {
  // The signed-in user's role comes as "Finance Officer"; the map uses the database name "Finance_Officer".
  return (role && ROLE_GUIDE[role.trim().replace(/\s+/g, '_')]) || null;
}

/** "Platform guide: Finance Officer" */
export function guideTitle(guide: string): string {
  return `Platform guide: ${guide}`;
}

/** Whether a question is about the platform (its roles, screens and steps) rather than Islamic finance. */
export function isPlatformQuestion(message: string): boolean {
  if (PLATFORM_WORDS.test(message)) return true;
  const roles = namedGuides(message);
  if (roles.length && (ROLE_TASK_WORDS.test(message) || AS_ROLE.test(message))) return true;
  return WHERE_HOW_I.test(message) && SCREEN_ACTIONS.test(message);
}

/**
 * The guide sources to answer from: when the question names roles, those roles' guides only (if any matched);
 * otherwise the asker's own guide first, then the rest. Duplicates removed, at most `limit`.
 */
export function rankGuideSources<T extends { id: string; title: string }>(results: T[], named: string[], ownGuide: string | null, limit: number): T[] {
  const unique = [...new Map(results.map((result) => [result.id, result])).values()];
  const titles = (guides: string[]) => new Set(guides.map(guideTitle));
  if (named.length) {
    const wanted = titles(named);
    const matching = unique.filter((result) => wanted.has(result.title));
    if (matching.length) return matching.slice(0, limit);
  }
  if (ownGuide) {
    const own = guideTitle(ownGuide);
    return [...unique.filter((result) => result.title === own), ...unique.filter((result) => result.title !== own)].slice(0, limit);
  }
  return unique.slice(0, limit);
}

/** The answer when no approved platform guide matches: no model and no credits, and no AAOIFI text either. */
export function platformGuideMissingAnswer(language: ChatLanguage): GroundedAnswer {
  const base = noSourcesAnswer();
  return {
    ...base,
    answer: language === 'ms'
      ? 'Soalan ini tentang cara menggunakan platform Wealth Pooling, tetapi panduan platform yang berkaitan belum diluluskan dalam pangkalan pengetahuan, jadi saya tidak dapat memberi jawapan bersumber. Saya tidak menjawab daripada piawaian AAOIFI kerana ia tidak menerangkan platform ini. Minta pengurus pangkalan pengetahuan memuatkan dan meluluskan panduan platform bagi peranan anda.'
      : 'This question is about using the Wealth Pooling platform, but no matching platform guide has been approved in the knowledge base yet, so I cannot give a sourced answer. I do not answer it from the AAOIFI standards, because they do not describe this platform. Ask a knowledge-base manager to load and approve the platform guide for your role.',
    limitations: [language === 'ms' ? 'Tiada panduan platform yang diluluskan sepadan dengan soalan ini.' : 'No approved platform guide matched the question.'],
  };
}
