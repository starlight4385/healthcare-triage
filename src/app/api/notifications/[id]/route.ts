import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser } from '@/lib/auth';
import { auditUnauthorizedAccess, type AuditActor } from '@/lib/audit';
import { forbidden, notFound, ok, parseBody, withApi } from '@/lib/api';
import type { AuthUser } from '@/lib/auth';

/**
 * PATCH /api/notifications/[id]   { "isRead": true }
 *
 * Only the addressed user may change read state, or a member of the role the
 * notification was broadcast to. Anything else is refused and recorded as a
 * blocked access attempt.
 *
 * A role broadcast is a single shared row, so marking it read affects the whole
 * role — that is the intended behaviour for an FYI broadcast, and it is why
 * targeted alerts (a specific case needing a specific person) are written with
 * a `userId` instead.
 */

const bodySchema = z.object({
  isRead: z.boolean(),
});

function auditActor(user: AuthUser): AuditActor {
  return { id: user.id, name: user.fullName, role: user.roleKey };
}

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = await requireUser();
    const { id } = await params;
    const body = await parseBody(request, bodySchema);

    const notification = await prisma.notification.findUnique({ where: { id } });
    if (!notification) throw notFound('That notification could not be found.');

    const isOwner = notification.userId === user.id;
    const isRoleBroadcast =
      notification.userId === null &&
      notification.roleKey !== null &&
      notification.roleKey === user.roleKey;

    if (!isOwner && !isRoleBroadcast) {
      await auditUnauthorizedAccess(
        auditActor(user),
        `notification:${notification.id}`,
        'Attempted to change a notification that is not addressed to the caller',
      );
      throw forbidden('That notification is not addressed to you.');
    }

    const updated = await prisma.notification.update({
      where: { id: notification.id },
      data: {
        isRead: body.isRead,
        readAt: body.isRead ? (notification.readAt ?? new Date()) : null,
      },
    });

    return ok({ notification: updated, sharedRoleBroadcast: isRoleBroadcast });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
