import 'server-only';
import { prisma } from '@/lib/prisma';
import { requireCapability } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS, FACILITY_TYPE_LABELS } from '@/lib/constants';
import { facilitySchema } from '@/lib/validation';
import {
  ApiError,
  ERROR_CODES,
  badRequest,
  conflict,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  withApi,
} from '@/lib/api';

/**
 * PATCH /api/facilities/[id]
 *
 * Partial update. `facilitySchema.partial()` is validated first, then ONLY the
 * keys the caller actually sent are applied.
 *
 * That second step matters: `facilitySchema` declares a default for `level`, and
 * a zod default is materialised during parsing even when the key is absent from
 * the request. Writing the parsed object straight through would silently reset
 * an untouched facility's level to PRIMARY. Comparing against the raw body
 * keeps a PATCH a genuine partial update.
 */

type FacilityUpdateData = {
  code?: string;
  name?: string;
  type?: string;
  level?: string;
  district?: string | null;
  state?: string | null;
  address?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  isActive?: boolean;
};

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

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const actor = await requireCapability('facility:manage');
    const { id } = await params;

    const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw badRequest('Send a JSON object with the facility fields to change.');
    }

    const body = facilitySchema.partial().parse(raw);
    const provided = new Set(Object.keys(raw));

    const target = await prisma.facility.findUnique({
      where: { id },
      select: {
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
      },
    });
    if (!target) throw notFound('That facility could not be found.');

    if (body.code !== undefined && body.code !== target.code) {
      const duplicate = await prisma.facility.findUnique({
        where: { code: body.code },
        select: { id: true },
      });
      if (duplicate) {
        throw conflict(`Facility code ${body.code} is already in use.`);
      }
    }

    const data: FacilityUpdateData = {};
    if (provided.has('code') && body.code !== undefined) data.code = body.code;
    if (provided.has('name') && body.name !== undefined) data.name = body.name;
    if (provided.has('type') && body.type !== undefined) data.type = body.type;
    if (provided.has('level') && body.level !== undefined) data.level = body.level;
    if (provided.has('district')) data.district = body.district ?? null;
    if (provided.has('state')) data.state = body.state ?? null;
    if (provided.has('address')) data.address = body.address ?? null;
    if (provided.has('contactPhone')) data.contactPhone = body.contactPhone ?? null;
    if (provided.has('contactEmail')) data.contactEmail = body.contactEmail ?? null;
    if (provided.has('isActive') && body.isActive !== undefined) data.isActive = body.isActive;

    const changedFields = Object.keys(data);
    if (changedFields.length === 0) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'Nothing to update. Send at least one field to change.',
      );
    }

    const updated = await prisma.facility.update({
      where: { id: target.id },
      data,
      select: FACILITY_SELECT,
    });

    await recordAudit({
      actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
      action: AUDIT_ACTIONS.FACILITY_UPDATED,
      entityType: 'Facility',
      entityId: target.id,
      summary: `${actor.fullName} updated facility ${target.name} (${changedFields.join(', ')})`,
      previousValue: {
        code: target.code,
        name: target.name,
        type: target.type,
        level: target.level,
        district: target.district,
        state: target.state,
        address: target.address,
        contactPhone: target.contactPhone,
        contactEmail: target.contactEmail,
        isActive: target.isActive,
      },
      newValue: {
        code: updated.code,
        name: updated.name,
        type: updated.type,
        level: updated.level,
        district: updated.district,
        state: updated.state,
        address: updated.address,
        contactPhone: updated.contactPhone,
        contactEmail: updated.contactEmail,
        isActive: updated.isActive,
      },
      metadata: { changedFields, typeLabel: FACILITY_TYPE_LABELS[updated.type as keyof typeof FACILITY_TYPE_LABELS] ?? updated.type },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    return ok({
      facility: {
        ...updated,
        typeLabel:
          FACILITY_TYPE_LABELS[updated.type as keyof typeof FACILITY_TYPE_LABELS] ?? updated.type,
      },
      changedFields,
    });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
