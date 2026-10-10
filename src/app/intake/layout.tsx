import Link from 'next/link';
import { HeartPulse, ShieldCheck } from 'lucide-react';
import { TRIAGE_DISCLAIMER } from '@/lib/constants';

/**
 * Public chrome for patient intake.
 *
 * Deliberately minimal: a slim header, a permanent disclaimer bar and no
 * navigation. The intake screen is used at public health camps by people with
 * low digital literacy on low-end phones, so anything that is not the form
 * itself is removed.
 *
 * The visual treatment is calm rather than decorative — a soft mesh wash behind
 * the form so the page reads as designed, and a disclaimer that stays legible in
 * both themes and never scrolls away from the top of the page.
 */
export const metadata = {
  title: 'Tell us your problem',
  description:
    'Simple, language-friendly patient intake. Nothing here diagnoses or prescribes — a health worker reviews everything.',
};

export default function IntakeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background [scroll-padding-top:5.5rem]">
      {/*
        Header-overlap fix: the glass header is sticky, so any anchored or
        focus-driven scroll must land BELOW it. `scroll-padding-top` on the
        root scrollport (html) reserves that space, and the wizard's step cards
        carry `scroll-mt-24` so `scrollIntoView` cannot hide an `h1` under the
        header. The style tag is scoped to this route's layout only.
      */}
      <style dangerouslySetInnerHTML={{ __html: 'html { scroll-padding-top: 5.5rem; }' }} />
      <header className="glass sticky top-0 z-30 border-b border-border">
        <div className="mx-auto flex min-h-16 max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-2.5">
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

      {/* Keep the mandatory wording verbatim, legible and always at the top. */}
      <div className="border-b border-amber-200/70 bg-amber-50/80 dark:border-amber-500/25 dark:bg-amber-500/[0.09]">
        <p className="mx-auto flex max-w-3xl items-start gap-2 px-4 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <span>{TRIAGE_DISCLAIMER}</span>
        </p>
      </div>

      <main className="relative flex-1">
        <div aria-hidden className="mesh pointer-events-none absolute inset-0 opacity-70" />
        <div className="relative mx-auto w-full max-w-3xl px-4 py-6 sm:py-8">{children}</div>
      </main>

      <footer className="border-t border-border bg-card px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-1.5 text-center text-[11px] leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground">
            Your information is reviewed by a health worker, a nurse or a doctor.
          </p>
          <p>Nothing is decided automatically, and nothing here diagnoses or prescribes anything.</p>
          <p>Educational prototype · synthetic demo data only.</p>
        </div>
      </footer>
    </div>
  );
}
