import { BackendCreditTransaction } from '../../services/apiClient';
import { CreditTransaction } from '../../revenue/revenueTypes';
import { platformTimeZone } from '../../utils/platformTime';

/** Plain names of the AI tools and other things credits are spent on (server operation keys). */
const OPERATION_NAMES: Record<string, string> = {
  SIMPLE_QUERY: 'AI assistant question',
  PROJECT_SUMMARY: 'Project summary',
  FULL_FEASIBILITY_ANALYSIS: 'Feasibility analysis',
  INVESTMENT_ANALYSIS: 'Investment analysis',
  RISK_ANALYSIS: 'Risk analysis',
  CONTRACT_ANALYSIS: 'Contract analysis',
  DUE_DILIGENCE: 'Due diligence',
  FULL_PROJECT_INTELLIGENCE: 'Full project analysis',
  PROJECT_PROMOTION: 'Project promotion',
};

type Translate = (text: string, values?: Record<string, string | number>) => string;

function when(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-MY', { timeZone: platformTimeZone(), day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** One entry of the member's real credit history (server: AiCreditTransaction) for the Credits tab and modal. */
export function toCreditEntry(row: BackendCreditTransaction, t: Translate): CreditTransaction {
  const credits = Number(row.credits) || 0;
  const operation = row.operationKey ? t(OPERATION_NAMES[row.operationKey] ?? row.operationKey) : t('AI tool');
  const [type, description] =
    row.type === 'TOP_UP' ? [t('Bought'), t('AI credits bought')]
    : row.type === 'REDEMPTION' ? [t('Membership'), t('AI credits applied to a membership payment')]
    : row.type === 'REFUND' ? [t('Returned'), t('AI credits returned (membership payment not completed)')]
    : row.type === 'EXPIRY' ? [t('Expired'), t('Unused free monthly AI credits expired')]
    : row.operationKey === 'PROJECT_PROMOTION' ? [t('Promotion'), t('Project promotion paid with AI credits')]
    : [t('AI use'), operation];
  return { id: row.id, userId: row.userId ?? '', amount: Math.abs(credits), isDebit: credits < 0, type, description, timestamp: when(row.createdAt), balanceAfter: row.balanceAfter };
}
