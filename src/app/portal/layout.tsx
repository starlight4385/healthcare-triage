import Link from 'next/link';
import { HeartPulse, ShieldCheck, UserRound } from 'lucide-react';

import { TRIAGE_DISCLAIMER } from '@/lib/constants';

/**
 * PATIENT PORTAL — RETIRED (2026-10-09 workflow change).
 *
 * Patients no longer have accounts, profiles or a portal: a health worker
 * opens every case at intake and a nurse approves it. Every /portal route now
 * renders this single explanation, whatever is signed in — the child pages are
 * deliberately never rendered.
 */
export const metadata = {
  title: 'Patient access has changed',
};

export default function PortalLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="glass sticky top-0 z-30 border-b border-border">
        <div className="mx-auto flex min-h-16 max-w-2xl items-center justify-between gap-2 px-4 py-2.5">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[image:var(--gradient-brand)] text-primary-foreground shadow-sm">
              <HeartPulse className="size-5" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[0.9375rem] font-semibold tracking-[-0.01em]">
                Triage Support
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                Health camp intake
              </span>
            </span>
          </Link>
        </div>
      </header>

      <div className="border-b border-amber-200/70 bg-amber-50/80 dark:border-amber-500/25 dark:bg-amber-500/[0.09]">
        <p className="mx-auto flex max-w-2xl items-start gap-2 px-4 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <span>{TRIAGE_DISCLAIMER}</span>
        </p>
      </div>

      <main className="relative flex-1">
        <div aria-hidden className="mesh pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative mx-auto w-full max-w-2xl px-4 py-10 sm:py-14">
          <div className="animate-fade-up space-y-5 rounded-2xl border border-card-border bg-card p-6 shadow-md sm:p-8">
            <span
              aria-hidden
              className="flex size-12 items-center justify-center rounded-2xl bg-primary-subtle text-primary"
            >
              <UserRound className="size-6" />
            </span>
            <div className="space-y-2">
              <h1 className="display-2 text-balance">Patient accounts have been retired</h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                This portal is no longer in use. Cases are now opened by a <strong>health
                worker</strong> at the facility or camp, and a <strong>nurse approves</strong>{' '}
                every case before it moves on. Patients do not need an account, a login or a
                profile — the health worker records everything on their behalf.
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">
                If you were given a reference number (for example TRI-2026-0015), show it to the
                health worker at your health centre — they can look the case up and tell you what
                is happening with it.
              </p>
            </div>
            <div className="space-y-2.5 border-t border-border/70 pt-5">
              <Link
                href="/login"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[image:var(--gradient-brand)] px-4 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
              >
                Staff sign in
              </Link>
              <Link
                href="/"
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
              >
                Back to overview
              </Link>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-border bg-card px-4 py-6">
        <div className="mx-auto max-w-2xl space-y-1.5 text-center text-[11px] leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground">Questions? Contact your health centre.</p>
          <p>Educational prototype · synthetic demo data only.</p>
        </div>
      </footer>
    </div>
  );
}