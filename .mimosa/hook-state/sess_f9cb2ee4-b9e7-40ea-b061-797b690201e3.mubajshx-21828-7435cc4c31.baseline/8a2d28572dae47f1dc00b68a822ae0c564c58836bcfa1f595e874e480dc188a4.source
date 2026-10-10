import type * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  ClipboardList,
  Inbox,
  Info,
  UserPlus,
} from 'lucide-react';
import { getCurrentUser } from '@/lib/auth';
import { listNotifications } from '@/server/queries';
import { Panel } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/feedback';
import { SectionHeading } from '@/components/ui/stat-card';
import { MarkAllReadButton, NotificationReadToggle } from '@/components/dashboard/worklist-controls';
import { NotPermitted } from '@/components/dashboard/shared';
import { cn, formatDateTime, relativeTime } from '@/lib/utils';
import { TONE_CLASSES, type ToneKey } from '@/lib/constants';

export const metadata = { title: 'Notifications' };

/**
 * NOTIFICATIONS
 * -------------
 * Reminders and alerts addressed to this person, or broadcast to their role.
 *
 * Unread items are grouped first. A notification is never a clinical record: it
 * points at the case, and the case holds the history. Notifications that are
 * role broadcasts are shared rows, so marking one read affects everyone in the
 * role — which is why "mark all as read" only ever touches items addressed to
 * this user directly (the API enforces that).
 */

const TYPE_META: Record<string, { label: string; tone: ToneKey; icon: React.ElementType }> = {
  INFO: { label: 'Information', tone: 'neutral', icon: Info },
  ACTION_REQUIRED: { label: 'Action required', tone: 'warning', icon: ClipboardList },
  URGENT: { label: 'Urgent', tone: 'urgent', icon: AlertTriangle },
  ASSIGNMENT: { label: 'Assignment', tone: 'indigo', icon: UserPlus },
  FOLLOWUP: { label: 'Follow-up', tone: 'followup', icon: CalendarClock },
};

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('notification:read')) {
    return <NotPermitted capability="notification:read" />;
  }

  const notifications = await listNotifications(user);
  const unread = notifications.filter((item) => !item.isRead);
  const read = notifications.filter((item) => item.isRead);

  function renderList(items: typeof notifications, emptyTitle: string, emptyDescription: string) {
    if (items.length === 0) {
      return (
        <div className="p-5">
          <EmptyState icon={<Inbox className="size-5" />} title={emptyTitle} description={emptyDescription} />
        </div>
      );
    }

    return (
      <ul className="divide-y divide-border/70">
        {items.map((item) => {
          const meta = TYPE_META[item.type] ?? TYPE_META.INFO;
          const Icon = meta.icon;
          const href = item.case ? `/cases/${item.case.id}` : item.link;
          return (
            <li
              key={item.id}
              className={cn(
                'flex flex-wrap items-start gap-3 px-5 py-3.5 transition-colors',
                item.isRead ? 'hover:bg-muted/40' : 'bg-primary-subtle/40 hover:bg-primary-subtle/60',
              )}
            >
              {/* Type icon tile — the same tone vocabulary used by the badges. */}
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset [&_svg]:size-4',
                  TONE_CLASSES[meta.tone].badge,
                )}
              >
                <Icon />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className={cn('text-sm text-foreground', !item.isRead ? 'font-semibold' : 'font-medium')}>
                    {item.title}
                  </p>
                  <Badge tone={meta.tone} dot>
                    {meta.label}
                  </Badge>
                  {item.severity !== 'NORMAL' ? (
                    <Badge tone={item.severity === 'CRITICAL' ? 'critical' : 'urgent'}>
                      {item.severity.toLowerCase()}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.message}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span title={formatDateTime(item.createdAt)}>{relativeTime(item.createdAt)}</span>
                  {item.case ? (
                    <Link
                      href={`/cases/${item.case.id}`}
                      className="font-mono font-medium text-primary hover:underline"
                    >
                      {item.case.caseCode}
                    </Link>
                  ) : href ? (
                    <Link href={href} className="font-medium text-primary hover:underline">
                      Open
                    </Link>
                  ) : null}
                  {item.roleKey ? (
                    <span>Broadcast to {item.roleKey.replace(/_/g, ' ').toLowerCase()}</span>
                  ) : null}
                </div>
              </div>

              <div className="shrink-0">
                <NotificationReadToggle id={item.id} isRead={item.isRead} />
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow={`${user.facilityName ?? 'All facilities'} · Your alerts`}
        title="Notifications"
        description={`${unread.length} unread of ${notifications.length} shown. A notification points at a case; the case holds the history, and nothing here is a clinical record.`}
        action={<MarkAllReadButton unreadCount={unread.length} />}
      />

      <Panel
        title={`Unread (${unread.length})`}
        hint="Newest first. Opening the case does not mark a notification read — use the button."
        icon={<Bell />}
        action={unread.length > 0 ? <Badge tone="warning" dot>{unread.length} new</Badge> : undefined}
        bodyClassName="p-0"
      >
        {renderList(unread, 'Nothing unread', 'You are up to date. Read notifications are listed below.')}
      </Panel>

      <Panel
        title={`Read (${read.length})`}
        hint="Kept for reference. Shared role broadcasts are marked read for the whole role."
        icon={<CheckCheck />}
        tone="muted"
        bodyClassName="p-0"
      >
        {renderList(read, 'No read notifications yet', 'Notifications you have read are kept here for reference.')}
      </Panel>
    </div>
  );
}
