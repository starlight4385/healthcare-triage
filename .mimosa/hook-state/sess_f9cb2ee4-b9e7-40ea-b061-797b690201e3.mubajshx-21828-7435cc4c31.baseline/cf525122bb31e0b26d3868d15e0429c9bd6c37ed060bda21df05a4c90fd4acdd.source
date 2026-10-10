import 'server-only';
import { prisma } from '@/lib/prisma';
import { hashPassword, requireCapability } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS, ROLES } from '@/lib/constants';
import { updateUserSchema } from '@/lib/validation';
import {
  ApiError,
  ERROR_CODES,
  conflict,
  getClientIp,
  getUserAgent,
  notFound,
  ok,
  parseBody,
  withApi,
} from '@/lib/api';

/**
 * PATCH /api/users/[id]
 *
 * Edit an account: name, role, facility, designation, language, active flag and
 * password. Nothing is changed that the caller did not send.
 *
 * SAFETY — ADMINISTRATION MUST NEVER LOCK ITSELF OUT
 * A change that would disable or demote an administrator is refused (409) when
 * it would leave the system with zero active administrators. The check covers
 * the caller's own account and every other administrator account, because an
 * admin who demotes the last colleague can lock the organisation out just as
 * thoroughly as one who demotes themselves. At least one active SYSTEM_ADMIN
 * must always remain.
 *
 * A password is hashed before it reaches the database and is never audited; the
 * audit entry only records THAT the password changed.
 */

type UserUpdateData = {
  fullName?: string;
  roleKey?: string;
  facilityId?: string | null;
  phone?: string | null;
  designation?: string | null;
  isActive?: boolean;
  preferredLanguage?: string;
  passwordHash?: string;
};

const USER_SELECT = {
  id: true,
  fullName: true,
  email: true,
  roleKey: true,
  phone: true,
  designation: true,
  registrationNo: true,
  preferredLanguage: true,
  facilityId: true,
  facility: { select: { id: true, name: true, code: true } },
  isActive: true,
  isDemoUser: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const PATCH = withApi(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const actor = await requireCapability('user:manage');
    const { id } = await params;
    const body = await parseBody(request, updateUserSchema);

    const target = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        fullName: true,
        roleKey: true,
        facilityId: true,
        phone: true,
        designation: true,
        preferredLanguage: true,
        isActive: true,
      },
    });
    if (!target) throw notFound('That user account could not be found.');

    const nextRoleKey = body.roleKey ?? target.roleKey;
    const nextIsActive = body.isActive ?? target.isActive;
    const removesAnAdmin =
      target.roleKey === ROLES.SYSTEM_ADMIN &&
      (nextRoleKey !== ROLES.SYSTEM_ADMIN || nextIsActive === false);

    if (removesAnAdmin) {
      const otherActiveAdmins = await prisma.user.count({
        where: { roleKey: ROLES.SYSTEM_ADMIN, isActive: true, id: { not: target.id } },
      });
      if (otherActiveAdmins === 0) {
        throw conflict(
          target.id === actor.id
            ? 'You are the only active administrator. At least one active administrator must remain, so another administrator has to be appointed before your account can be disabled or its role changed.'
            : 'This is the last active administrator account. At least one active administrator must remain, so appoint another administrator first.',
        );
      }
    }

    if (body.roleKey) {
      const role = await prisma.role.findUnique({
        where: { key: body.roleKey },
        select: { id: true },
      });
      if (!role) {
        throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Select a valid role.', {
          fieldErrors: { roleKey: ['That role does not exist.'] },
        });
      }
    }

    if (body.facilityId) {
      const facility = await prisma.facility.findUnique({
        where: { id: body.facilityId },
        select: { id: true },
      });
      if (!facility) {
        throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Select a valid facility.', {
          fieldErrors: { facilityId: ['That facility does not exist.'] },
        });
      }
    }

    const data: UserUpdateData = {};
    if (body.fullName !== undefined) data.fullName = body.fullName;
    if (body.roleKey !== undefined) data.roleKey = body.roleKey;
    if (body.facilityId !== undefined) data.facilityId = body.facilityId ?? null;
    if (body.phone !== undefined) data.phone = body.phone ?? null;
    if (body.designation !== undefined) data.designation = body.designation ?? null;
    if (body.preferredLanguage !== undefined) data.preferredLanguage = body.preferredLanguage;
    if (body.isActive !== undefined) data.isActive = body.isActive;
    if (body.password !== undefined) data.passwordHash = await hashPassword(body.password);

    const changedFields = Object.keys(data);
    if (changedFields.length === 0) {
      throw new ApiError(
        422,
        ERROR_CODES.VALIDATION_FAILED,
        'Nothing to update. Send at least one field to change.',
      );
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data,
      select: USER_SELECT,
    });

    const wasDisabled = body.isActive === false && target.isActive;
    await recordAudit({
      actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
      action: AUDIT_ACTIONS.USER_UPDATED,
      entityType: 'User',
      entityId: target.id,
      summary: `${actor.fullName} updated the account of ${target.fullName}`,
      previousValue: {
        fullName: target.fullName,
        roleKey: target.roleKey,
        facilityId: target.facilityId,
        phone: target.phone,
        designation: target.designation,
        preferredLanguage: target.preferredLanguage,
        isActive: target.isActive,
      },
      newValue: {
        fullName: updated.fullName,
        roleKey: updated.roleKey,
        facilityId: updated.facilityId,
        phone: updated.phone,
        designation: updated.designation,
        preferredLanguage: updated.preferredLanguage,
        isActive: updated.isActive,
      },
      metadata: {
        changedFields,
        passwordChanged: body.password !== undefined,
      },
      ipAddress: getClientIp(request),
      userAgent: getUserAgent(request),
    });

    // Disabling an account is a distinct governance event worth its own entry.
    if (wasDisabled) {
      await recordAudit({
        actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
        action: AUDIT_ACTIONS.USER_DISABLED,
        entityType: 'User',
        entityId: target.id,
        summary: `${actor.fullName} disabled the account of ${target.fullName}`,
        previousValue: { isActive: true },
        newValue: { isActive: false },
        metadata: { roleKey: updated.roleKey },
        ipAddress: getClientIp(request),
        userAgent: getUserAgent(request),
      });
    }

    return ok({ user: updated });
  },
);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
