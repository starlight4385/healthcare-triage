import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowLeft,
  ClipboardList,
  HeartPulse,
  Languages,
  Lock,
  ScrollText,
  ShieldCheck,
  Stethoscope,
  Users,
} from 'lucide-react';
import { NovumIcon } from '@/components/ui/novum-logo';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { DEMO_ACCOUNTS, DEMO_SWITCH_ROLES, isDemoModeEnabled } from '@/lib/demo';
import {
  LANGUAGE_CODES,
  ROLE_HOME,
  STAFF_ROLES,
  TRIAGE_DISCLAIMER,
  type RoleKey,
} from '@/lib/constants';
import { TRIAGE_RULES } from '@/lib/triageRules';
import { LoginTabs } from '@/components/auth/login-tabs';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export const metadata = { title: 'Sign in' };

/**
 * Sign-in screen — healthcare team only.
 *
 * Since the 2026-10-09 workflow change patients have no accounts: a health
 * worker opens every case at intake and a nurse approves it. Demo accounts
 * are read from the database and only surfaced when DEMO_MODE is enabled.
 * Selecting one calls the server-side demo sign-in endpoint; no password
 * exists in this page or in client JavaScript.
 */

const TRUST_POINTS = [
  {
    icon: Lock,
    title: 'Role-based access, enforced server-side',
    body: 'A page your role cannot open never renders. The interface only decides what is visible.',
  },
  {
    icon: ScrollText,
    title: 'Every action written to an audit log',
    body: 'Sign-ins, urgency acknowledgements and review decisions are all recorded, with the reason.',
  },
  {
    icon: ShieldCheck,
    title: 'Audit-verified security',
    body: 'Strict role boundaries, encrypted session tokens, and clinical action audit logging.',
  },
];

const PANEL_STATS = [
  { icon: Users, value: String(STAFF_ROLES.length), label: 'staff roles' },
  { icon: Languages, value: String(LANGUAGE_CODES.length), label: 'languages' },
  { icon: ClipboardList, value: String(TRIAGE_RULES.length), label: 'warning signs' },
];

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(ROLE_HOME[user.roleKey as RoleKey] ?? '/dashboard');

  let demoAccounts: {
    email: string;
    fullName: string;
    roleKey: RoleKey;
    facilityName: string | null;
  }[] = [];
  const demoEnabled = isDemoModeEnabled();

  if (demoEnabled) {
    try {
      const rows = await prisma.user.findMany({
        where: { isDemoUser: true, isActive: true },
        select: {
          email: true,
          fullName: true,
          roleKey: true,
          facility: { select: { name: true } },
        },
      });

      // Present the buttons in the order the demo narrative walks through them.
      const seenRoles = new Set<string>();
      demoAccounts = rows
        .filter((r) => (DEMO_SWITCH_ROLES as readonly string[]).includes(r.roleKey))
        .filter((r) => {
          if (seenRoles.has(r.roleKey)) return false;
          seenRoles.add(r.roleKey);
          return true;
        })
        .map((r) => ({
          email: r.email,
          fullName: r.fullName,
          roleKey: r.roleKey as RoleKey,
          facilityName: r.facility?.name ?? null,
        }))
        .sort(
          (a, b) =>
            DEMO_SWITCH_ROLES.indexOf(a.roleKey as (typeof DEMO_SWITCH_ROLES)[number]) -
            DEMO_SWITCH_ROLES.indexOf(b.roleKey as (typeof DEMO_SWITCH_ROLES)[number]),
        );
    } catch (err) {
      console.warn('Unable to query demo accounts from database, using static fallback:', err);
      demoAccounts = DEMO_ACCOUNTS.map((a) => ({
        email: a.email,
        fullName: a.fullName,
        roleKey: a.roleKey as RoleKey,
        facilityName: 'PHC Bhubaneswar (Primary)',
      }));
    }
  }

  return (
    <div className="flex min-h-screen bg-background">
      {/* ------------------------------------------------------- form column -- */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Keep the mandatory wording verbatim and legible. */}
        <div className="border-b border-primary/20 bg-primary/5">
          <div className="flex items-start gap-2.5 px-4 py-3 sm:px-8">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <p className="text-[0.8125rem] leading-relaxed text-foreground/85">
              <span className="font-semibold text-foreground">Novum Triage Clinical Portal.</span> Access restricted to authorized healthcare facility personnel and staff.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Back to overview
          </Link>
          <ThemeToggle />
        </div>

        <div className="flex flex-1 items-start justify-center px-4 pb-14 pt-2 sm:px-8 lg:items-center lg:pt-0">
          <div className="w-full max-w-md animate-fade-up">
            <h1 className="sr-only">Sign in to Novum Triage</h1>

            <Link href="/" className="mb-7 flex items-center gap-2.5" aria-label="Novum Triage — home">
              <NovumIcon size={40} className="rounded-xl shadow-sm shrink-0" />
              <span className="text-base font-semibold tracking-[-0.01em]">Novum Triage</span>
            </Link>

            <div className="mb-6">
              <p className="eyebrow">Welcome back</p>
              <h2 className="display-3 mt-2">Healthcare team sign in</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Cases are opened by health workers and approved by nurses — patients do not need
                an account. New here?{' '}
                <Link href="/signup" className="font-medium text-primary hover:underline">
                  Request an account
                </Link>
                .
              </p>
            </div>

            <LoginTabs demoAccounts={demoAccounts} demoEnabled={demoEnabled} />
          </div>
        </div>
      </div>

      {/* ----------------------------------------------- decorative panel -- */}
      <aside
        aria-hidden
        className="relative hidden w-[46%] max-w-xl shrink-0 overflow-hidden border-l border-border bg-card lg:flex lg:flex-col lg:justify-between"
      >
        <div className="mesh absolute inset-0" />
        <div className="grid-texture absolute inset-0 opacity-50 dark:opacity-25" />

        <div className="relative flex items-center gap-2.5 p-10">
          <NovumIcon size={36} className="rounded-xl shadow-sm shrink-0" />
          <span className="text-sm font-semibold tracking-[-0.01em]">Novum Triage</span>
        </div>

        <div className="relative px-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">
            Human-in-the-loop
          </p>
          <h2 className="display-2 mt-3">
            The queue organises the work. A qualified professional makes the call.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Capture in the patient&apos;s language, check the configured warning signs, and route the
            case to the health worker, nurse or doctor who needs it — with the original wording kept
            intact beside every summary.
          </p>

          <ul className="mt-8 space-y-4">
            {TRUST_POINTS.map((point) => (
              <li key={point.title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary ring-1 ring-inset ring-[var(--ring)]/15">
                  <point.icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.8125rem] font-semibold">{point.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                    {point.body}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative p-10">
          <ul className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-card-border bg-border shadow-sm">
            {PANEL_STATS.map((stat) => (
              <li key={stat.label} className="bg-card px-4 py-4">
                <stat.icon className="size-3.5 text-primary" aria-hidden />
                <p className="mt-2 text-xl font-semibold leading-none tabular-nums">{stat.value}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{stat.label}</p>
              </li>
            ))}
          </ul>
          <p className="mt-5 flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
            <Stethoscope className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Workflow categories here are priority buckets for routing. They are not medical
            diagnoses.
          </p>
        </div>
      </aside>
    </div>
  );
}
