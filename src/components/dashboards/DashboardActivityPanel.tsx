import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, ChevronRight } from 'lucide-react';
import { useRBAC } from '../../rbac/RBACContext';
import { apiClient, BackendNotification } from '../../services/apiClient';
import { NavTab } from '../../types';
import { prepareNotificationTarget, TAB_FOR_RESOURCE, timeAgo } from '../../notifications/notificationLinks';
import { useT } from '../../mobile/i18n';

/** The user's latest notifications. What needs their action is in the dashboard's to-do list. */
export const DashboardActivityPanel: React.FC<{ setTab: (tab: NavTab) => void }> = ({ setTab }) => {
  const { currentRole, canAccessTab } = useRBAC();
  const [notifications, setNotifications] = useState<BackendNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const { t, serverText } = useT();

  const load = useCallback(() => {
    apiClient.getNotifications().then((list) => setNotifications(list.slice(0, 4))).catch(() => setNotifications([]));
    apiClient.getUnreadNotificationCount().then((result) => setUnread(result.count)).catch(() => setUnread(0));
  }, []);

  useEffect(() => { load(); }, [load, currentRole]);

  const open = (notification: BackendNotification) => {
    if (!notification.readAt) void apiClient.markNotificationRead(notification.id).then(load).catch(() => undefined);
    const tab = notification.resourceType ? TAB_FOR_RESOURCE[notification.resourceType] : undefined;
    if (tab && canAccessTab(tab)) { prepareNotificationTarget(notification); setTab(tab); }
  };

  return (
      <section className="p-5 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2">
            <Bell className="w-5 h-5 text-blue-500" />{t('Recent notifications')}
            {unread > 0 && <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px]">{t('{count} new', { count: unread })}</span>}
          </h3>
          {unread > 0 && <button type="button" onClick={() => void apiClient.markAllNotificationsRead().then(load).catch(() => undefined)} className="text-[11px] font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1 cursor-pointer"><CheckCheck className="w-3.5 h-3.5" />{t('Mark all read')}</button>}
        </div>
        {notifications === null ? (
          <p className="text-xs text-slate-400">{t('Loading...')}</p>
        ) : notifications.length === 0 ? (
          <p className="text-xs text-slate-400">{t('No notifications yet.')}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-700">
            {notifications.map((item) => {
              const tab = item.resourceType ? TAB_FOR_RESOURCE[item.resourceType] : undefined;
              const linked = Boolean(tab && canAccessTab(tab));
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => open(item)} className={`w-full text-left py-2.5 flex items-start gap-2 ${linked || !item.readAt ? 'cursor-pointer' : 'cursor-default'}`}>
                    <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${item.readAt ? 'bg-transparent' : 'bg-blue-600'}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-xs ${item.readAt ? 'text-slate-600 dark:text-slate-300' : 'font-bold text-slate-900 dark:text-white'}`}>{serverText(item.title)}</span>
                      <span className="block text-[11px] text-slate-500 line-clamp-2">{serverText(item.message)}</span>
                      <span className="block text-[10px] text-slate-400">{timeAgo(item.createdAt, t)}</span>
                    </span>
                    {linked && <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
  );
};
