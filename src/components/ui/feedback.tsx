import * as React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * FEEDBACK PRIMITIVES
 * -------------------
 * Skeletons, alerts, the mandatory AI-assist labelling, and empty states.
 *
 * Two rules are encoded here rather than repeated in every panel:
 *   1. `AiAssistBanner` is the single component that says an AI produced
 *      something, and its wording is fixed — it is an affordance, not decoration.
 *   2. `AiUnavailableNotice` always carries the exact required sentence, so no
 *      screen can soften or reword "AI processing is temporarily unavailable".
 */

/** Loading placeholder used while a dashboard or panel fetches data. */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-shimmer rounded-lg bg-gradient-to-r from-muted via-muted/55 to-muted',
        className,
      )}
      {...props}
    />
  );
}

export function SkeletonTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-4">
      <div className="flex gap-3">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className="h-8 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-24" />
      ))}
    </div>
  );
}

type AlertTone = 'info' | 'warning' | 'danger' | 'ai' | 'success';

/**
 * Every tone is paired light + dark. An alert that only works in light mode is
 * a bug on a clinical screen that is read at night.
 */
const ALERT_STYLES: Record<AlertTone, { wrap: string; tile: string; icon: React.ReactNode }> = {
  info: {
    wrap: 'border-sky-200 bg-sky-50/80 text-sky-950 dark:border-sky-500/25 dark:bg-sky-500/10 dark:text-sky-100',
    tile: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
    icon: <Info className="size-3.5" />,
  },
  warning: {
    wrap: 'border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100',
    tile: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
    icon: <AlertTriangle className="size-3.5" />,
  },
  danger: {
    wrap: 'border-red-200 bg-red-50/80 text-red-950 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-100',
    tile: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300',
    icon: <ShieldAlert className="size-3.5" />,
  },
  ai: {
    wrap: 'border-violet-200 bg-violet-50/80 text-violet-950 dark:border-violet-500/25 dark:bg-violet-500/10 dark:text-violet-100',
    tile: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
    icon: <Sparkles className="size-3.5" />,
  },
  success: {
    wrap: 'border-emerald-200 bg-emerald-50/80 text-emerald-950 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-100',
    tile: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    icon: <CheckCircle2 className="size-3.5" />,
  },
};

export function Alert({
  tone = 'info',
  title,
  children,
  className,
  icon,
}: {
  tone?: AlertTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
}) {
  const style = ALERT_STYLES[tone];
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : undefined}
      className={cn('flex gap-3 rounded-xl border p-3.5 text-sm shadow-xs', style.wrap, className)}
    >
      <span
        aria-hidden
        className={cn(
          'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full [&_svg]:shrink-0 shadow-xs',
          style.tile,
        )}
      >
        {icon ?? style.icon}
      </span>
      <div className="min-w-0 space-y-1">
        {title ? <p className="text-[0.8125rem] font-semibold leading-snug">{title}</p> : null}
        {children ? <div className="text-xs leading-relaxed opacity-90">{children}</div> : null}
      </div>
    </div>
  );
}

/**
 * The mandatory banner on every AI-generated section (spec section 28).
 * Always says "AI-assisted" — never "AI says…". Its violet colour is the same
 * violet as `Panel tone="ai"`, so the affordance reads as one thing everywhere.
 */
export function AiAssistBanner({
  label = 'AI-generated — requires human review',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-violet-300 bg-violet-100/80 px-2.5 py-1 text-[11px] font-semibold text-violet-800 ring-1 ring-inset ring-violet-500/15 dark:border-violet-500/35 dark:bg-violet-500/15 dark:text-violet-200 dark:ring-violet-400/25',
        className,
      )}
    >
      <Sparkles className="size-3.5 shrink-0" aria-hidden />
      {label}
    </div>
  );
}

/** Shown when Mistral is unavailable — never replaced by invented content. */
export function AiUnavailableNotice({ detail }: { detail?: string }) {
  return (
    <Alert
      tone="warning"
      title="AI processing is temporarily unavailable. Please continue with manual review."
    >
      {detail ?? 'The original patient information below is unaffected and remains available for review.'}
    </Alert>
  );
}

/**
 * Empty states. The optional icon renders inside a soft tile so an empty panel
 * reads as a designed state rather than a blank one.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 px-6 py-10 text-center',
        className,
      )}
    >
      {icon ? (
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full border border-card-border/80 bg-card text-muted-foreground shadow-sm [&_svg]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {description ? (
          <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="mt-0.5">{action}</div> : null}
    </div>
  );
}
