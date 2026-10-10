import { ShieldCheck, UserCog, UserPlus, Users, UserX } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  CreateUserDialog,
  LastLoginCell,
  UserRowActions,
  type AdminUserRow,
} from '@/components/admin/user-admin';
import { FilterSelect, SearchForm } from '@/components/dashboard/worklist-controls';
import { NotPermitted } from '@/components/dashboard/shared';
import { ALL_ROLES, ROLE_LABELS, ROLES, type RoleKey, type ToneKey } from '@/lib/constants';
import { cn, initials } from '@/lib/utils';

export const metadata = { title: 'Users' };

/**
 * USER ADMINISTRATION
 * -------------------
 * The account register for the whole deployment. It exposes identity and
 * configuration only — never a credential: the query selects explicit fields and
 * `passwordHash` is not among them.
 *
 * Search and role filters travel in the URL and are applied on the server.
 */

/** Identity colour per role, drawn from the shared tone system. */
const ROLE_TONE: Record<string, ToneKey> = {
  PATIENT: 'closed',
  HEALTH_WORKER: 'new',
  NURSE: 'indigo',
  DOCTOR: 'review',
  MEDICAL_OFFICER: 'processing',
  SYSTEM_ADMIN: 'referral',
};

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; role?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('user:manage')) {
    return <NotPermitted capability="user:manage" />;
  }

  const params = await searchParams;
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
  const search = first(params.q).slice(0, 120);
  const roleParam = first(params.role).slice(0, 40);
  const roleFilter = (ALL_ROLES as string[]).includes(roleParam) ? roleParam : '';

  const [users, roles, facilities, activeAdmins, totalUsers] = await Promise.all([
    prisma.user.findMany({
      where: {
        ...(roleFilter ? { roleKey: roleFilter } : {}),
        ...(search
          ? {
              OR: [
                { fullName: { contains: search } },
                { email: { contains: search } },
                { designation: { contains: search } },
              ],
            }
          : {}),
      },
      orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
      take: 300,
      select: {
        id: true,
        fullName: true,
        email: true,
        roleKey: true,
        designation: true,
        phone: true,
        preferredLanguage: true,
        facilityId: true,
        facility: { select: { name: true, code: true } },
        isActive: true,
        isDemoUser: true,
        lastLoginAt: true,
      },
    }),
    prisma.role.findMany({ orderBy: { key: 'asc' }, select: { key: true, name: true } }),
    prisma.facility.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true },
    }),
    prisma.user.count({ where: { roleKey: ROLES.SYSTEM_ADMIN, isActive: true } }),
    prisma.user.count(),
  ]);

  const roleOptions = roles.map((role) => ({
    key: role.key,
    label: ROLE_LABELS[role.key as RoleKey] ?? role.name,
  }));

  const rows: AdminUserRow[] = users.map((entry) => ({
    id: entry.id,
    fullName: entry.fullName,
    email: entry.email,
    roleKey: entry.roleKey,
    facilityId: entry.facilityId,
    facilityName: entry.facility?.name ?? null,
    designation: entry.designation,
    phone: entry.phone,
    preferredLanguage: entry.preferredLanguage,
    isActive: entry.isActive,
    isDemoUser: entry.isDemoUser,
    lastLoginAt: entry.lastLoginAt ? entry.lastLoginAt.toISOString() : null,
  }));

  const disabled = rows.filter((row) => !row.isActive).length;
  const demoAccounts = rows.filter((row) => row.isDemoUser).length;
  const filtered = Boolean(search || roleFilter);

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="Administration"
        title="Users"
        description={`${rows.length} of ${totalUsers} account${totalUsers === 1 ? '' : 's'} shown. Identity and configuration only — no credential is ever displayed on this screen.`}
        action={<CreateUserDialog roles={roleOptions} facilities={facilities} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Accounts shown"
          value={rows.length}
          hint={`${totalUsers} in total`}
          icon={<Users />}
          tone="indigo"
        />
        <StatCard
          label="Active"
          value={rows.length - disabled}
          hint="Can sign in today"
          icon={<ShieldCheck />}
          tone="routine"
        />
        <StatCard
          label="Disabled"
          value={disabled}
          hint="Kept for audit attribution"
          icon={<UserX />}
          tone="closed"
        />
        <StatCard
          label="Demo accounts"
          value={demoAccounts}
          hint="Ordinary accounts flagged for demonstration"
          icon={<UserCog />}
          tone="warning"
        />
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <SearchForm
            defaultValue={search}
            placeholder="Search by name, email or designation"
            label="Search users"
            className="min-w-0 flex-1"
          />
          <FilterSelect
            paramName="role"
            value={roleFilter}
            label="Filter by role"
            allLabel="All roles"
            options={ALL_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
            className="w-full sm:w-56"
          />
        </CardContent>
      </Card>

      <TableFrame>
        <Table>
          <TableHeader sticky>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Facility</TableHead>
              <TableHead>Designation</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last sign-in</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableEmpty
                colSpan={8}
                icon={<UserPlus className="size-5" />}
                title={filtered ? 'No accounts match' : 'No accounts yet'}
              >
                {filtered
                  ? 'Try a different search term or clear the role filter. Accounts are created here, not at sign-in.'
                  : 'Create the first account with the button above. Every account needs a role, and passwords are hashed before storage.'}
              </TableEmpty>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id} className={row.isActive ? undefined : 'opacity-60'}>
                  <TableCell>
                    <span className="flex items-center gap-2.5">
                      <span
                        aria-hidden
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-[0.6875rem] font-semibold text-primary ring-1 ring-inset ring-[var(--ring)]/15"
                      >
                        {initials(row.fullName)}
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{row.fullName}</span>
                          {row.id === user.id ? (
                            <Badge tone="indigo" title="This is the account you are signed in with">
                              You
                            </Badge>
                          ) : null}
                          {row.isDemoUser ? (
                            <Badge tone="neutral" title="Demonstration staff account">
                              Staff Demo
                            </Badge>
                          ) : null}
                        </span>
                        {row.designation ? (
                          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                            {row.designation}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{row.email}</TableCell>
                  <TableCell>
                    <Badge tone={ROLE_TONE[row.roleKey] ?? 'neutral'} dot>
                      {ROLE_LABELS[row.roleKey as RoleKey] ?? row.roleKey}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">
                    {row.facilityName ?? (
                      <span className="text-muted-foreground">Network-wide</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {row.designation ?? '—'}
                  </TableCell>
                  <TableCell>
                    <Badge tone={row.isActive ? 'routine' : 'closed'} dot>
                      {row.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <LastLoginCell value={row.lastLoginAt} />
                  </TableCell>
                  <TableCell className="text-right">
                    <UserRowActions
                      user={row}
                      roles={roleOptions}
                      facilities={facilities}
                      isSelf={row.id === user.id}
                      isLastActiveAdmin={activeAdmins <= 1 && row.roleKey === ROLES.SYSTEM_ADMIN}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableFrame>

      <p
        className={cn(
          'rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground',
        )}
      >
        At least one active administrator must always remain. A change that would disable or demote the
        last one is refused by the server, whether it targets your own account or a colleague&apos;s.
        Passwords are stored as bcrypt hashes and are never displayed.
      </p>
    </div>
  );
}
