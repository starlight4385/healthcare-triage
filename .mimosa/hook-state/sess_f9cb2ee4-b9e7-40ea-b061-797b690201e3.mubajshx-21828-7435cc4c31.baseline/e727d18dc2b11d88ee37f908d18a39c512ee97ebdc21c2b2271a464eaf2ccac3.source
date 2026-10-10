import 'server-only';
import type * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  Building2,
  ClipboardList,
  FileCheck2,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { getAdminDashboard } from '@/server/queries';
import { Panel } from '@/components/ui/card';
import { BarChart, DonutChart, type Datum } from '@/components/ui/charts';
import { EmptyState } from '@/components/ui/feedback';
import { SectionHeading, StatCard } from '@/components/ui/stat-card';
import {
  FACILITY_TYPE_LABELS,
  ROLE_LABELS,
  type FacilityType,
  type RoleKey,
} from '@/lib/constants';

/**
 * ADMINISTRATOR DASHBOARD
 * -----------------------
 * Configuration health for the platform: who can sign in, which facilities are
 * connected, how much case data exists, and whether governance activity (the
 * audit trail) is being written.
 *
 * This screen deliberately shows no clinical detail — an administrator manages
 * the system, not the patients.
 */

const QUICK_LINKS: { href: string; label: string; description: string; icon: React.ElementType }[] = [
  { href: '/users', label: 'Users', description: 'Create accounts, assign roles and facilities, disable access', icon: UserCog },
  { href: '/facilities', label: 'Facilities', description: 'Register facilities and keep their contact details current', icon: Building2 },
  { href: '/permissions', label: 'Permissions', description: 'Review what each role is allowed to do', icon: ShieldCheck },
  { href: '/audit-logs', label: 'Audit logs', description: 'Append-only record of every meaningful action', icon: ScrollText },
  { href: '/settings', label: 'System settings', description: 'AI, triage rules, languages, retention and sessions', icon: Settings },
];

export async function AdminDashboard() {
  const data = await getAdminDashboard();

  const roleSeries: Datum[] = (Object.keys(ROLE_LABELS) as RoleKey[])
    .map((key) => ({ label: ROLE_LABELS[key], value: data.byRole[key] ?? 0 }))
    .filter((entry) => entry.value > 0);

  const facilitySeries: Datum[] = (Object.keys(FACILITY_TYPE_LABELS) as FacilityType[])
    .map((key) => ({ label: FACILITY_TYPE_LABELS[key], value: data.byFacilityType[key] ?? 0 }))
    .filter((entry) => entry.value > 0);

  const disabledUsers = data.cards.users - data.cards.activeUsers;

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="System Administrator · All facilities"
        title="Platform administration"
        description="Configuration and governance health for this deployment. No patient details appear on this screen."
        action={
          <Link
            href="/audit-logs"
            className="inline-flex items-center gap-1.5 rounded-lg border border-card-border bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-secondary"
          >
            <ScrollText className="size-3.5" aria-hidden />
            Audit log
          </Link>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Users"
          value={data.cards.users}
          hint="All accounts"
          icon={<Users />}
          tone="indigo"
          href="/users"
        />
        <StatCard
          label="Active users"
          value={data.cards.activeUsers}
          hint={`${disabledUsers} disabled`}
          icon={<Activity />}
          tone="routine"
          href="/users"
        />
        <StatCard
          label="Facilities"
          value={data.cards.facilities}
          hint="Registered facilities"
          icon={<Building2 />}
          tone="neutral"
          href="/facilities"
        />
        <StatCard
          label="Cases"
          value={data.cards.cases}
          hint="Across every facility"
          icon={<ClipboardList />}
          tone="new"
        />
        <StatCard
          label="Closed cases"
          value={data.cards.closedCases}
          hint="Reached a final outcome"
          icon={<FileCheck2 />}
          tone="closed"
        />
        <StatCard
          label="Audit entries today"
          value={data.cards.auditToday}
          hint="Governance is being recorded"
          icon={<ScrollText />}
          tone="processing"
          href="/audit-logs"
          emphasis
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Users by role" hint="How many accounts hold each role." icon={<Users />}>
          {roleSeries.length === 0 ? (
            <EmptyState
              title="No user accounts yet"
              description="Create the first account and the role split appears here."
            />
          ) : (
            <>
              <DonutChart data={roleSeries} centerValue={data.cards.users} centerLabel="accounts" />
              <p className="mt-4 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-muted-foreground">
                Role names come from the single role label map, so a role renamed in the permissions
                screen reads the same everywhere.
              </p>
            </>
          )}
        </Panel>

        <Panel
          title="Facilities by type"
          hint="The kinds of health setting this deployment serves."
          icon={<Building2 />}
        >
          <BarChart data={facilitySeries} unit="facilities" emptyLabel="No facilities registered" />
          <p className="mt-4 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-muted-foreground">
            Facility types follow the configured list (government hospital, primary health centre,
            campus clinic, industrial health unit, company clinic, public health camp).
          </p>
        </Panel>
      </div>

      <Panel
        title="Quick links"
        hint="The administration surfaces you are permitted to open."
        icon={<Settings />}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {QUICK_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="group flex items-start gap-3 rounded-xl border border-card-border bg-card p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--ring)]/30 hover:shadow-lg"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary ring-1 ring-inset ring-primary/15 [&_svg]:size-4">
                <link.icon aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  {link.label}
                  <ArrowUpRight
                    className="size-3.5 text-muted-foreground opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100"
                    aria-hidden
                  />
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  {link.description}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </Panel>

      <Panel title="Administrator reminders" tone="muted">
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted-foreground">
          <li>
            Access changes take effect on the next request: permissions are read from the database, not
            from the signed-in session.
          </li>
          <li>The audit log is append-only — nothing in the application can edit or delete an entry.</li>
          <li>
            Demo mode must be switched off in any real deployment; the settings screen shows its current
            state.
          </li>
          <li>
            This dashboard counts accounts, facilities and cases. It never renders a patient name,
            contact detail or patient code.
          </li>
        </ul>
      </Panel>
    </div>
  );
}
