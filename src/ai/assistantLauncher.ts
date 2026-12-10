import { useRBAC } from '../rbac/RBACContext';
import { IS_STATIC_DEMO } from '../services/apiFetch';
import { earningsStarter, factListStarter, ASSET_MATCH_STARTER } from './components/FactListCards';

/** Fired by openAssistant(); the floating AssistantLauncher listens for it. */
export const OPEN_ASSISTANT_EVENT = 'how:open-assistant';

/** Opens the floating AI chat from any page, optionally asking a question straight away. */
export function openAssistant(question?: string): void {
  window.dispatchEvent(new CustomEvent<{ question?: string }>(OPEN_ASSISTANT_EVENT, { detail: { question } }));
}

/**
 * Questions to offer this role: their own records first (answered from the database, no credits), then
 * knowledge-base questions (answered from approved references).
 */
export function assistantQuestions(role: string): string[] {
  const own = factListStarter(role);
  const knowledge = own === 'Which pools are open for investment?'
    ? ['How is profit shared in Mudarabah?', 'How is zakat on investments calculated?']
    : own === 'List my assets'
      ? ['What is Ijarah?', 'What makes an investment Shariah-compliant?']
      : ['What makes an investment Shariah-compliant?', 'What is Ijarah?'];
  const earnings = earningsStarter(role);
  // Owners: their assets, the projects that need them, and their rent.
  if (own === 'List my assets' && earnings) return [own, ASSET_MATCH_STARTER, earnings];
  return own && earnings ? [own, earnings, knowledge[0]] : knowledge;
}

/**
 * The chat needs a signed-in account and the live API: not the DEMO role switcher, not the static demo
 * (which cannot send questions), not a guest.
 */
export function useAssistantAvailable(): boolean {
  const { isAuthenticated, authMode, currentRole } = useRBAC();
  return isAuthenticated && authMode !== 'DEMO' && !IS_STATIC_DEMO && currentRole !== 'Guest';
}
