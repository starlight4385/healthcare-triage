import { KeyRound, ShieldCheck, Users } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { parseJsonArray } from '@/lib/json';
import { Panel } from '@/components/ui/card';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import { PermissionsEditor, type RoleRow } from '@/components/admin/permissions-editor';
import { NotPermitted } from '@/components/dashboard/shared';
import { ROLE_LABELS, type RoleKey } from '@/lib/constants';
import { DEFAULT_ROLE_CAPABILITIES } from '@/lib/permissions';

export const metadata = { title: 'Permissions' };

/**
 * ROLE PERMISSIONS
 * ----------------
 * Reads each role's capability set from the database (`Role.permissionsJson`,
 * parsed defensively) and hands it to the editor together with the shipped
 * defaults, so a reviewer can see at a glance what an administrator has changed.
 */

export default async function PermissionsPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('role:manage')) {
    return <NotPermitted capability="role:manage" />;
  }

  const roles = await prisma.role.findMany({
    orderBy: { key: 'asc' },
    include: { _count: { select: { users: true } } },
  });

  const rows: RoleRow[] = roles.map((role) => {
    const stored = parseJsonArray<string>(role.permissionsJson);
    const fallback = DEFAULT_ROLE_CAPABILITIES[role.key as RoleKey] ?? [];
    return {
      key: role.key,
      label: ROLE_LABELS[role.key as RoleKey] ?? role.name,
      isSystem: role.isSystem,
      userCount: role._count.users,
      // A role with no stored set falls back to the shipped defaults, exactly as
      // the authorisation layer does at request time.
      permissions: stored.length > 0 ? stored : [...fallback],
    };
  });

  const customisedRoles = rows.filter((row) => {
    const defaults = DEFAULT_ROLE_CAPABILITIES[row.key as RoleKey] ?? [];
    if (row.permissions.length !== defaults.length) return true;
    const set = new Set<string>(defaults);
    return row.permissions.some((capability) => !set.has(capability));
  });

  const totalAssignments = rows.reduce((sum, row) => sum + row.permissions.length, 0);

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="Administration"
        title="Role permissions"
        description={`${rows.length} roles · ${totalAssignments} capability assignments · ${
          customisedRoles.length === 0
            ? 'every role matches the shipped defaults'
            : `${customisedRoles.length} role${customisedRoles.length === 1 ? '' : 's'} customised from the defaults`
        }.`}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Roles"
          value={rows.length}
          hint="System roles cannot be deleted"
          icon={<ShieldCheck />}
          tone="indigo"
        />
        <StatCard
          label="Customised roles"
          value={customisedRoles.length}
          hint="Differ from the shipped defaults"
          icon={<KeyRound />}
          tone={customisedRoles.length > 0 ? 'warning' : 'routine'}
        />
        <StatCard
          label="Accounts governed"
          value={rows.reduce((sum, row) => sum + row.userCount, 0)}
          hint="Every signed-in user has exactly one role"
          icon={<Users />}
          tone="neutral"
        />
        <StatCard
          label="Your own role"
          value={ROLE_LABELS[user.roleKey]}
          hint="You cannot remove your own access from here"
          icon={<ShieldCheck />}
          tone="processing"
        />
      </div>

      <PermissionsEditor roles={rows} />

      <Panel title="Where these permissions are checked" tone="muted" icon={<ShieldCheck />}>
        <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
          <li>
            API routes: every handler calls <code className="font-mono">requireCapability(...)</code>{' '}
            before touching data, and a refusal is returned as a 403 with the capability named.
          </li>
          <li>
            Server pages: the same capability check runs before a page renders, so a URL typed directly
            into the address bar is refused too.
          </li>
          <li>
            Scoping: holding <code className="font-mono">case:read:facility</code> limits every case
            query to the user&apos;s own facility;{' '}
            <code className="font-mono">case:read:all</code> is what removes that restriction.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
