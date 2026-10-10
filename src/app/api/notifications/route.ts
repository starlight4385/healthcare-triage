import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth';
import { listNotifications } from '@/server/queries';
import { ok, parseBody, parseQuery, withApi } from '@/lib/api';

/**
 * GET  /api/notifications?unreadOnly=true
 * POST /api/notifications   { "markAllRead": true }
 *
 * Notifications are reminders, not clinical records — no audit entry is written
 * for a read-state change. (`AUDIT_ACTIONS` deliberately has no notification
 * action: the audit log records what happened to a CASE, and the case's own
 * history is untouched by reading your inbox.)
 *
 * ROLE BROADCASTS: a notification row with `roleKey` set is shared by everyone
 * in that role, so one person reading it marks it read for the whole group.
 * Mark-all therefore only ever touches rows addressed to this user directly
 * (`userId`), never a shared broadcast.
 */

const querySchema = z.object({
  unreadOnly: z.enum(['true', 'false']).optional(),
});

const bodySchema = z.object({
  markAllRead: z.literal(true, {
    message: 'Send { "markAllRead": true } to mark notifications read.',
  }),
});

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();
  const { unreadOnly } = parseQuery(request, querySchema);

  const notifications = await listNotifications(user, unreadOnly === 'true');
  const unreadCount = await prisma.notification.count({
    where: { isRead: false, OR: [{ userId: user.id }, { roleKey: user.roleKey }] },
  });

  return ok({ notifications, unreadCount, count: notifications.length });
});

export const POST = withApi(async (request: Request) => {
  const user = await requireUser();
  await parseBody(request, bodySchema);

  const result = await prisma.notification.updateMany({
    where: { userId: user.id, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });

  return ok({ markedRead: result.count });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
