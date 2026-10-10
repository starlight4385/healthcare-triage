import 'server-only';
import { requireUser } from '@/lib/auth';
import { listPatients } from '@/server/queries';
import { ok, parseQuery, withApi } from '@/lib/api';
import { z } from 'zod';

/**
 * GET /api/patients?search=…
 *
 * Patient list for the staff pickers (case intake, follow-up assignment).
 * Facility scoping is applied inside `listPatients`, so a user without
 * `case:read:all` only ever sees patients registered at their own facility.
 */
const querySchema = z.object({
  search: z.string().trim().max(120).optional(),
});

export const GET = withApi(async (request: Request) => {
  const user = await requireUser();
  const { search } = parseQuery(request, querySchema);
  const patients = await listPatients(user, search);
  return ok({ patients, count: patients.length });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
