import * as React from 'react';
import { cn } from '@/lib/utils';
import { TONE_CLASSES, type ToneKey } from '@/lib/constants';
import { TrendingDown, TrendingUp } from 'lucide-react';

/**
 * Dashboard statistic card.
 *
 * `tone` ties the number to the shared colour system, so the urgent count is
 * always the same red as an urgent badge. The optional `trend` renders a small
 * signed delta chip, and `spark` renders an inline trend line — both are pure
 * SVG so there is no chart dependency and no hydration cost.
 */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
  href,
  trend,
  spark,
  emphasis = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: ToneKey;
  href?: string;
  /** Signed change vs the previous period, e.g. 12 or -4. */
  trend?: number | null;
  /** Recent values, oldest first, for the inline sparkline. */
  spark?: number[];
  /** Featured treatment: gradient hairline + stronger elevation. */
  emphasis?: boolean;
}) {
  const t = TONE_CLASSES[tone];

  const body = (
    <div
      className={cn(
        'group relative h-full overflow-hidden rounded-xl border bg-card p-4 shadow-sm transition-all duration-200',
        emphasis ? 'ring-gradient border-transparent' : 'border-card-border',
        href && 'hover:-translate-y-0.5 hover:shadow-lg',
      )}
    >
      {/* A wash of the tone colour, so a coloured KPI reads instantly. */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute -right-8 -top-10 size-28 rounded-full opacity-[0.07] blur-2xl transition-opacity duration-300 group-hover:opacity-[0.13]',
          t.solid,
        )}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
            {label}
          </p>

          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[1.75rem] font-semibold leading-none tabular-nums tracking-[-0.02em]">
              {value}
            </span>
            {typeof trend === 'number' ? (
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                  trend > 0
                    ? 'bg-[var(--destructive-subtle)] text-[var(--destructive)]'
                    : trend < 0
                      ? 'bg-[var(--success-subtle)] text-[var(--success)]'
                      : 'bg-muted text-muted-foreground',
                )}
                title="Change versus the previous period"
              >
                {trend > 0 ? (
                  <TrendingUp className="size-3" aria-hidden />
                ) : trend < 0 ? (
                  <TrendingDown className="size-3" aria-hidden />
                ) : null}
                {trend > 0 ? '+' : ''}
                {trend}%
              </span>
            ) : null}
          </div>

          {hint ? <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p> : null}
        </div>

        {icon ? (
          <span
            className={cn(
              'shrink-0 rounded-lg p-2 ring-1 ring-inset [&_svg]:size-4',
              t.badge,
            )}
            aria-hidden
          >
            {icon}
          </span>
        ) : null}
      </div>

      {spark && spark.length > 1 ? (
        <Sparkline values={spark} className="relative mt-3" />
      ) : null}
    </div>
  );

  if (href) {
    return (
      <a href={href} className="block rounded-xl focus-visible:outline-none">
        {body}
      </a>
    );
  }
  return body;
}

/**
 * Inline sparkline. Scaled to its own min/max so small variations stay visible;
 * it is decorative reinforcement of the number, so it is hidden from assistive
 * technology rather than pretending to be a chart.
 */
export function Sparkline({
  values,
  className,
  stroke = 'currentColor',
}: {
  values: number[];
  className?: string;
  stroke?: string;
}) {
  const w = 100;
  const h = 22;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const points = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - ((v - min) / span) * (h - 4) - 2;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const d = `M${points.join(' L')}`;
  const area = `${d} L${w},${h} L0,${h} Z`;
  const id = React.useId();

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={cn('h-6 w-full text-primary', className)}
      aria-hidden
      focusable="false"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function SectionHeading({
  title,
  description,
  action,
  eyebrow,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.09em] text-primary">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="display-2 text-foreground">{title}</h1>
        {description ? (
          <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
