import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ClipboardList, HeartPulse, Languages, ShieldCheck, Users } from 'lucide-react';

import { getCurrentUser } from '@/lib/auth';
import { LANGUAGE_CODES, ROLE_HOME, STAFF_ROLES, type RoleKey } from '@/lib/constants';
import { SignupForm } from '@/components/auth/signup-form';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export const metadata = { title: 'Request an account' };

/**
 * Self-service registration, STAFF ONLY (since the 2026-10-09 workflow
 * change patients have no accounts). Professionals request an account that a
 * facility administrator approves. The page itself stays deliberately quiet —
 * the form is the page.
 */
export default async function SignupPage() {
  const user = await getCurrentUser();
  if (user) redirect(ROLE_HOME[user.roleKey as RoleKey] ?? '/dashboard');

  return (
    <div className="flex min-h-screen bg-background">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-amber-200/70 bg-amber-50/80 dark:border-amber-500/25 dark:bg-amber-500/[0.09]">
          <div className="flex items-start gap-2.5 px-4 py-3 sm:px-8">
            <ShieldCheck
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
            <p className="text-[0.8125rem] leading-relaxed text-amber-900 dark:text-amber-200">
              <span className="font-semibold">Triage-support prototype.</span> Accounts here are
              for an educational demo with synthetic data only.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Back to sign in
          </Link>
          <ThemeToggle />
        </div>

        <div className="flex flex-1 items-start justify-center px-4 pb-14 pt-2 sm:px-8 lg:items-center lg:pt-0">
          <div className="w-full max-w-md animate-fade-up">
            <h1 className="sr-only">Create an account on the Triage Support Platform</h1>

            <Link
              href="/"
              className="mb-7 flex items-center gap-2.5"
              aria-label="Triage Support Platform — home"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[image:var(--gradient-brand)] text-primary-foreground shadow-sm">
                <HeartPulse className="size-5" aria-hidden />
              </span>
              <span className="text-base font-semibold tracking-[-0.01em]">Triage Support</span>
            </Link>

            <div className="mb-6">
              <p className="eyebrow">Request an account</p>
              <h2 className="display-3 mt-2">Join the healthcare team</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Health workers, nurses and doctors request an account that the facility
                administrator approves. Patients do not need accounts — a health worker opens a
                case on their behalf.
              </p>
            </div>

            <SignupForm />
          </div>
        </div>
      </div>

      <aside
        aria-hidden
        className="relative hidden w-[42%] max-w-xl shrink-0 overflow-hidden border-l border-border bg-card lg:flex lg:flex-col lg:justify-between"
      >
        <div className="mesh absolute inset-0" />
        <div className="grid-texture absolute inset-0 opacity-50 dark:opacity-25" />

        <div className="relative flex items-center gap-2.5 p-10">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[image:var(--gradient-brand)] text-primary-foreground shadow-sm">
            <HeartPulse className="size-4.5" aria-hidden />
          </span>
          <span className="text-sm font-semibold tracking-[-0.01em]">Triage Support Platform</span>
        </div>

        <div className="relative px-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">
            Health worker opens, nurse approves
          </p>
          <h2 className="display-2 mt-3">Every case has a named human chain.</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            A health worker records each case at intake, a nurse reviews and approves it before it
            moves on, and a doctor makes the final call. Account holders are the professionals in
            that chain — patients never need a login.
          </p>

          <ul className="mt-8 space-y-4">
            {[
              {
                icon: Users,
                title: `${STAFF_ROLES.length} professional roles`,
                body: 'Health worker, nurse, doctor, medical officer and administrator workspaces.',
              },
              {
                icon: Languages,
                title: `${LANGUAGE_CODES.length} languages`,
                body: 'The language you choose follows you through intake, questions and answers.',
              },
              {
                icon: ClipboardList,
                title: 'Audited from day one',
                body: 'Account creation, approval and every later change land in the audit log.',
              },
            ].map((item) => (
              <li key={item.title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-subtle text-primary ring-1 ring-inset ring-[var(--ring)]/15">
                  <item.icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[0.8125rem] font-semibold">{item.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                    {item.body}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative p-10">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Professional accounts stay inactive until a system administrator approves them — an
            unreviewed signup can never reach the triage queue.
          </p>
        </div>
      </aside>
    </div>
  );
}
