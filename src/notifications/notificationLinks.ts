import { NavTab } from '../types';
import { openAiEngineSection, preferAiProject, preferAiProjectSection } from '../ai/aiEngineNavigation';

/** Where a notification leads, by the record it is about. */
export const TAB_FOR_RESOURCE: Record<string, NavTab> = {
  AssetEngagement: 'asset-partnerships',
  ProjectAssetNeed: 'asset-partnerships',
  Asset: 'assets',
  AssetLease: 'leasing',
  LeasableUnit: 'leasing',
  Project: 'sponsor-portal',
  // A feasibility stage or evidence waiting for a reviewer: AI Wealth Engine › Project Feasibility on that project.
  ProjectFeasibility: 'ai-engine',
  ProjectEvidence: 'ai-engine',
  ProjectDocument: 'sponsor-portal',
  Contract: 'contracts',
  KycApplication: 'profile',
  OrganisationKyb: 'dashboard',
  ProjectSafeguardReview: 'dashboard',
  ProjectSafeguard: 'sponsor-portal',
  PdpApplication: 'sponsor-portal',
  PdpApplicationReview: 'admin-center',
  PaymentTransaction: 'billing-transactions',
};

/** Before opening the notification's tab: points the AI Wealth Engine at the project and tab it is about. */
export function prepareNotificationTarget(notification: { resourceType?: string | null; resourceId?: string | null }): void {
  if (!notification.resourceId || (notification.resourceType !== 'ProjectFeasibility' && notification.resourceType !== 'ProjectEvidence')) return;
  preferAiProject(notification.resourceId);
  preferAiProjectSection(notification.resourceType === 'ProjectEvidence' ? 'evidence' : 'review');
  openAiEngineSection('project-analyzer');
}

type Translate = (text: string, vars?: Record<string, string | number>) => string;
const plain: Translate = (text, vars) => text.replace(/\{(\w+)\}/g, (match, key: string) => String(vars?.[key] ?? match));

/** "5 d ago"; pass the screen's t() for Malay. */
export function timeAgo(iso: string, t: Translate = plain): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return t('just now');
  if (minutes < 60) return t('{count} min ago', { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('{count} h ago', { count: hours });
  return t('{count} d ago', { count: Math.round(hours / 24) });
}
