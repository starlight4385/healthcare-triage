import 'server-only';

import { prisma } from '@/lib/prisma';
import { ok, withApi } from '@/lib/api';

/**
 * GET /api/public/facilities — the active facility list for the signup form.
 *
 * Deliberately unauthenticated (it powers self-service registration) and
 * deliberately minimal: name + id + type only. No contact details, no
 * workload figures, nothing operational leaves this endpoint.
 */
export const GET = withApi(async () => {
  const facilities = await prisma.facility.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, type: true, district: true },
  });

  return ok({ facilities });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
