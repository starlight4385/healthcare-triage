import 'server-only';
import { prisma } from '@/lib/prisma';
import { AuthorizationError, requireUser } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS, ROLE_LABELS, type RoleKey } from '@/lib/constants';
import {
  ALL_CAPABILITIES,
  CAPABILITIES,
  CAPABILITY_GROUPS,
  DEFAULT_ROLE_CAPABILITIES,
  canAny,
  type Capability,
} from '@/lib/permissions';
import { parseJsonArray, stringifyJson } from '@/lib/json';
import { rolePermissionsSchema } from '@/lib/validation';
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
 * GET   /api/roles   — roles with their capabilities, plus the full capability
 *                      catalogue so the permission editor can render checkboxes
 *                      without hardcoding a list.
 * PATCH /api/roles   — replace one role's capability set.
 *
 * TWO GUARDS MAKE THE PERMISSION EDITOR SAFE
 *  1. Unknown capability keys are rejected (422) and listed back, so a typo
 *     cannot quietly grant nothing — or, worse, be persisted as if it meant
 *     something.
 *  2. `role:manage` cannot be stripped from SYSTEM_ADMIN (409). If it could, the
 *     next person to open the permissions screen would not be able to open it
 *     at all and the system would be unadministrable.
 */

function capabilityCatalogue() {
  return CAPABILITY_GROUPS.map((group) => ({
    group: group.group,
    items: group.items.map((key) => ({ key, label: CAPABILITIES[key] })),
  }));
}

export const GET = withApi(async () => {
  const actor = await requireUser();
  if (!canAny(actor.capabilities, ['role:manage', 'user:manage'])) {
    throw new AuthorizationError('Your role does not permit this action.', 'role:manage');
  }

  const roles = await prisma.role.findMany({
    orderBy: { key: 'asc' },
    include: { _count: { select: { users: true } } },
  });

  return ok({
    roles: roles.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      dashboardRoute: role.dashboardRoute,
      isSystem: role.isSystem,
      label: ROLE_LABELS[role.key as RoleKey] ?? role.name,
      userCount: role._count.users,
      permissions: parseJsonArray<string>(role.permissionsJson),
    })),
    capabilityGroups: capabilityCatalogue(),
    allCapabilities: ALL_CAPABILITIES.map((key) => ({ key, label: CAPABILITIES[key] })),
    defaults: DEFAULT_ROLE_CAPABILITIES,
  });
});

export const PATCH = withApi(async (request: Request) => {
  const actor = await requireUser();
  if (!actor.capabilities.includes('role:manage')) {
    throw new AuthorizationError('Your role does not permit this action.', 'role:manage');
  }

  const body = await parseBody(request, rolePermissionsSchema);

  const unknown = body.permissions.filter(
    (permission) => !(ALL_CAPABILITIES as string[]).includes(permission),
  );
  if (unknown.length > 0) {
    throw new ApiError(
      422,
      ERROR_CODES.VALIDATION_FAILED,
      `Unknown capability key${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}`,
      { details: { unknownCapabilities: unknown } },
    );
  }

  if (body.roleKey === 'SYSTEM_ADMIN' && !body.permissions.includes('role:manage')) {
    throw conflict(
      'SYSTEM_ADMIN must keep the "role:manage" capability, otherwise nobody could administer permissions again.',
    );
  }

  const role = await prisma.role.findUnique({ where: { key: body.roleKey } });
  if (!role) {
    throw notFound('That role could not be found. Run the database seed to load the system roles.');
  }

  // De-duplicate while preserving the caller's ordering, and store the
  // capability keys exactly as the catalogue defines them.
  const nextPermissions = Array.from(new Set(body.permissions)) as Capability[];
  const previousPermissions = parseJsonArray<string>(role.permissionsJson);
  const nextSet = new Set<string>(nextPermissions);
  const previousSet = new Set<string>(previousPermissions);

  const updated = await prisma.role.update({
    where: { key: role.key },
    data: { permissionsJson: stringifyJson(nextPermissions) },
  });

  await recordAudit({
    actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
    action: AUDIT_ACTIONS.ROLE_PERMISSIONS_UPDATED,
    entityType: 'Role',
    entityId: role.id,
    summary: `${actor.fullName} updated the permissions of ${ROLE_LABELS[role.key as RoleKey] ?? role.name}`,
    previousValue: { roleKey: role.key, permissions: previousPermissions },
    newValue: { roleKey: role.key, permissions: nextPermissions },
    metadata: {
      added: nextPermissions.filter((permission) => !previousSet.has(permission)),
      removed: previousPermissions.filter((permission) => !nextSet.has(permission)),
    },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return ok({
    role: {
      id: updated.id,
      key: updated.key,
      name: updated.name,
      label: ROLE_LABELS[updated.key as RoleKey] ?? updated.name,
      permissions: nextPermissions,
    },
  });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
