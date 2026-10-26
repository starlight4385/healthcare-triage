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
        'group relative h-full overflow-hidden rounded-2xl border bg-card p-5 shadow-sm transition-all duration-200',
        emphasis
          ? 'border-red-500/40 bg-red-500/[0.03] dark:border-red-500/50 dark:bg-red-500/[0.08] shadow-[0_8px_24px_-10px_rgba(239,68,68,0.28)] ring-1 ring-red-500/20'
          : 'border-card-border/80 hover:border-card-border',
        href && 'hover:-translate-y-1 hover:shadow-xl hover:border-[var(--ring)]/40',
      )}
    >
      {/* A wash of the tone colour, so a coloured KPI reads instantly. */}
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute -right-8 -top-10 size-28 rounded-full opacity-[0.08] blur-2xl transition-opacity duration-300 group-hover:opacity-[0.16]',
          t.solid,
        )}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {emphasis && tone === 'urgent' ? (
              <span className="size-2 rounded-full bg-red-500 animate-pulse shrink-0" aria-hidden />
            ) : null}
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground/90">
              {label}
            </p>
          </div>

          <div className="mt-2.5 flex items-baseline gap-2">
            <span
              className={cn(
                'font-bold leading-none tabular-nums tracking-tight',
                emphasis
                  ? 'text-3xl sm:text-[2rem] text-red-600 dark:text-red-400'
                  : 'text-2xl sm:text-[1.875rem] text-foreground',
              )}
            >
              {value}
            </span>
            {typeof trend === 'number' ? (
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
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

          {hint ? <p className="mt-2 text-xs font-medium text-muted-foreground">{hint}</p> : null}
        </div>

        {icon ? (
          <span
            className={cn(
              'flex size-11 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset [&_svg]:size-5 shadow-xs transition-transform duration-200 group-hover:scale-105',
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
  const h = 24;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const points = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - ((v - min) / span) * (h - 6) - 3;
    return { x, y };
  });

  // Smooth spline curve using cubic bezier segments for organic waveform flow
  let d = `M ${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = (p1.x - p0.x) * 0.45;
    d += ` C ${(p0.x + dx).toFixed(2)},${p0.y.toFixed(2)} ${(p1.x - dx).toFixed(2)},${p1.y.toFixed(2)} ${p1.x.toFixed(2)},${p1.y.toFixed(2)}`;
  }

  const lastPoint = points[points.length - 1];
  const area = `${d} L ${w},${h} L 0,${h} Z`;
  const id = React.useId();

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={cn('h-7 w-full text-primary overflow-visible', className)}
      aria-hidden
      focusable="false"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className="transition-all duration-700 ease-out"
      />
      {lastPoint ? (
        <circle
          cx={lastPoint.x}
          cy={lastPoint.y}
          r={2.2}
          fill={stroke}
          className="chart-pulse-dot"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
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
          <p className="mb-1 today-date-badge text-primary">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="hero-greeting text-foreground">{title}</h1>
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
