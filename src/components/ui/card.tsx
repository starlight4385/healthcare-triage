import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Card / Panel.
 *
 * Modern treatment: a 1px ring instead of a heavy border, a soft tinted shadow
 * that deepens on hover for interactive cards, and `rounded-2xl` at the outer
 * level so containers feel generous rather than boxed in.
 */

export const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { interactive?: boolean }
>(({ className, interactive = false, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'rounded-2xl border border-card-border/70 bg-card text-card-foreground shadow-sm transition-all duration-200',
      interactive &&
        'cursor-pointer hover:-translate-y-1 hover:border-[var(--ring)]/40 hover:shadow-xl active:translate-y-0 active:scale-[0.995]',
      className,
    )}
    {...props}
  />
));
Card.displayName = 'Card';

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('flex flex-col gap-1 p-5 pb-3', className)} {...props} />
  ),
);
CardHeader.displayName = 'CardHeader';

export const CardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn('display-3 text-card-foreground', className)}
    {...props}
  />
));
CardTitle.displayName = 'CardTitle';

export const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p ref={ref} className={cn('text-[0.8125rem] leading-relaxed text-muted-foreground', className)} {...props} />
));
CardDescription.displayName = 'CardDescription';

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('p-5 pt-0', className)} {...props} />
  ),
);
CardContent.displayName = 'CardContent';

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('flex items-center gap-2 border-t border-card-border p-5', className)}
      {...props}
    />
  ),
);
CardFooter.displayName = 'CardFooter';

type PanelTone = 'default' | 'ai' | 'danger' | 'muted';

const PANEL_TONES: Record<PanelTone, { wrap: string; header: string; icon: string }> = {
  default: {
    wrap: 'border-card-border bg-card',
    header: 'border-card-border',
    icon: 'text-muted-foreground',
  },
  ai: {
    wrap: 'border-violet-200/80 bg-gradient-to-b from-violet-50/70 to-card dark:border-violet-500/25 dark:from-violet-500/[0.07]',
    header: 'border-violet-200/60 dark:border-violet-500/20',
    icon: 'text-violet-500',
  },
  danger: {
    wrap: 'border-red-500/30 bg-gradient-to-b from-red-500/[0.04] to-card dark:border-red-500/40 dark:from-red-500/[0.08] shadow-sm',
    header: 'border-red-500/20 bg-red-500/[0.03] dark:border-red-500/30 dark:bg-red-500/[0.06]',
    icon: 'text-red-500',
  },
  muted: {
    wrap: 'border-card-border bg-muted/50',
    header: 'border-card-border',
    icon: 'text-muted-foreground',
  },
};

/**
 * Presentational section used throughout the case workspace. Every AI-derived
 * panel uses `tone="ai"` so the "AI-assisted — verify" affordance is visually
 * consistent and never mistaken for a confirmed clinical finding.
 */
export function Panel({
  title,
  icon,
  action,
  tone = 'default',
  hint,
  className,
  bodyClassName,
  children,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  tone?: PanelTone;
  hint?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  const t = PANEL_TONES[tone];

  return (
    <section className={cn('overflow-hidden rounded-2xl border bg-card shadow-sm', t.wrap, className)}>
      <header
        className={cn('flex items-start justify-between gap-3 border-b px-5 py-3.5', t.header)}
      >
        <div className="flex min-w-0 items-center gap-3">
          {icon ? (
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary/80 ring-1 ring-border/60 [&_svg]:size-4 shadow-xs',
                t.icon,
              )}
            >
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 className="truncate text-[0.9375rem] font-semibold tracking-[-0.01em]">{title}</h2>
            {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
          </div>
        </div>
        {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
      </header>
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}
