import 'server-only';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireCapability, requireUser } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS, FACILITY_TYPE_LABELS } from '@/lib/constants';
import { facilitySchema } from '@/lib/validation';
import {
  conflict,
  created,
  getClientIp,
  getUserAgent,
  ok,
  parseBody,
  parseQuery,
  withApi,
} from '@/lib/api';

/**
 * GET  /api/facilities   — every authenticated user may read this list (the
 *                          case-intake and referral forms need it).
 * POST /api/facilities   — create a facility (`facility:manage`).
 *
 * `typeLabel` is returned alongside the stored key so the UI renders the
 * canonical name from constants.ts instead of hardcoding a map of its own.
 */

const querySchema = z.object({
  active: z.enum(['true', 'false']).optional(),
});

const FACILITY_SELECT = {
  id: true,
  code: true,
  name: true,
  type: true,
  level: true,
  district: true,
  state: true,
  address: true,
  contactPhone: true,
  contactEmail: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { users: true, cases: true } },
} as const;

export const GET = withApi(async (request: Request) => {
  await requireUser();
  const { active } = parseQuery(request, querySchema);

  const facilities = await prisma.facility.findMany({
    where: active === undefined ? {} : { isActive: active === 'true' },
    orderBy: { name: 'asc' },
    select: FACILITY_SELECT,
  });

  return ok({
    facilities: facilities.map((facility) => ({
      ...facility,
      typeLabel: FACILITY_TYPE_LABELS[facility.type as keyof typeof FACILITY_TYPE_LABELS] ?? facility.type,
    })),
    count: facilities.length,
  });
});

export const POST = withApi(async (request: Request) => {
  const actor = await requireCapability('facility:manage');
  const body = await parseBody(request, facilitySchema);

  const existing = await prisma.facility.findUnique({
    where: { code: body.code },
    select: { id: true, name: true },
  });
  if (existing) {
    throw conflict(`Facility code ${body.code} is already used by ${existing.name}.`);
  }

  const facility = await prisma.facility.create({
    data: {
      code: body.code,
      name: body.name,
      type: body.type,
      level: body.level,
      district: body.district ?? null,
      state: body.state ?? null,
      address: body.address ?? null,
      contactPhone: body.contactPhone ?? null,
      contactEmail: body.contactEmail ?? null,
      isActive: body.isActive ?? true,
    },
    select: FACILITY_SELECT,
  });

  await recordAudit({
    actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
    action: AUDIT_ACTIONS.FACILITY_CREATED,
    entityType: 'Facility',
    entityId: facility.id,
    summary: `${actor.fullName} created facility ${facility.name} (${facility.code})`,
    previousValue: null,
    newValue: {
      id: facility.id,
      code: facility.code,
      name: facility.name,
      type: facility.type,
      level: facility.level,
      district: facility.district,
      state: facility.state,
      isActive: facility.isActive,
    },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return created({
    facility: {
      ...facility,
      typeLabel: FACILITY_TYPE_LABELS[facility.type as keyof typeof FACILITY_TYPE_LABELS] ?? facility.type,
    },
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
