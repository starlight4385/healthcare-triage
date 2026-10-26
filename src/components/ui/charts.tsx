'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * HIGH-END CLINICAL CHART PRIMITIVES
 * ----------------------------------
 * Stylish, ultra-smooth animated SVG & CSS charts with zero external runtime dependencies.
 *
 * Design features:
 *  - Fluid spring entrance animations (`cubic-bezier(0.16, 1, 0.3, 1)`)
 *  - Tactile interactive segment highlighting & bi-directional legend hover
 *  - Soft luminous gradients, rounded caps, and ambient drop-shadow glow
 *  - Frosted glass bento micro-tooltips for time-series columns
 *  - 100% screen-reader accessible via paired DataTable layer
 *  - Automatic light/dark mode adaptation via color tokens and currentColor
 */

export interface Datum {
  label: string;
  value: number;
  /** Optional explicit colour; falls back to the palette below. */
  color?: string;
  href?: string;
}

/** Categorical palette — distinct in greyscale and color-blind safe, matching Manchester Triage. */
export const CHART_COLORS = [
  '#ef4444', // red (Immediate)
  '#f97316', // orange (Very Urgent)
  '#0ea5e9', // sky (Urgent Review)
  '#10b981', // emerald (Routine)
  '#8b5cf6', // violet (Referral)
  '#f59e0b', // amber
  '#6366f1', // indigo
  '#ec4899', // pink
  '#14b8a6', // teal
  '#64748b', // slate
];

export function colorAt(index: number, explicit?: string): string {
  return explicit ?? CHART_COLORS[index % CHART_COLORS.length];
}

/**
 * Palette hue → Tailwind classes for light and dark themes.
 */
const HUE_CLASSES: Record<string, string> = {
  '#ef4444': 'text-[#ef4444] dark:text-[#f87171]',
  '#f97316': 'text-[#f97316] dark:text-[#fb923c]',
  '#0ea5e9': 'text-[#0ea5e9] dark:text-[#38bdf8]',
  '#10b981': 'text-[#10b981] dark:text-[#34d399]',
  '#8b5cf6': 'text-[#8b5cf6] dark:text-[#a78bfa]',
  '#f59e0b': 'text-[#f59e0b] dark:text-[#fbbf24]',
  '#6366f1': 'text-[#6366f1] dark:text-[#818cf8]',
  '#ec4899': 'text-[#ec4899] dark:text-[#f472b6]',
  '#14b8a6': 'text-[#14b8a6] dark:text-[#2dd4bf]',
  '#64748b': 'text-[#64748b] dark:text-[#94a3b8]',
};

interface Paint {
  className: string;
  style: React.CSSProperties;
}

function paint(color: string): Paint {
  const hue = HUE_CLASSES[color.toLowerCase()];
  return hue ? { className: hue, style: {} } : { className: '', style: { color } };
}

export function chartPaint(color: string): Paint {
  return paint(color);
}

/** Accessible data alternative rendered alongside every chart. */
function DataTable({ data, unit }: { data: Datum[]; unit?: string }) {
  return (
    <table className="sr-only">
      <caption>Chart data</caption>
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Value</th>
        </tr>
      </thead>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <th scope="row">{d.label}</th>
            <td>
              {d.value}
              {unit ? ` ${unit}` : ''}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Modern Donut Chart with glowing arcs, smooth entrance sweep, interactive segment expansion,
 * and bi-directional hover with the tactile bento legend.
 */
export function DonutChart({
  data,
  size = 184,
  thickness = 24,
  centerLabel,
  centerValue,
  className,
}: {
  data: Datum[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: React.ReactNode;
  className?: string;
}) {
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);
  const [isMounted, setIsMounted] = React.useState(false);
  const filterId = React.useId();

  React.useEffect(() => {
    // Mount trigger for smooth CSS transitions
    const timer = setTimeout(() => setIsMounted(true), 40);
    return () => clearTimeout(timer);
  }, []);

  const total = data.reduce((sum, d) => sum + d.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  // Filter non-zero items for drawing SVG arcs
  const visible = data.filter((d) => d.value > 0);
  // Elegant separation gap between arcs
  const gap = visible.length > 1 ? Math.min(6, circumference / (visible.length * 5)) : 0;

  const segments: (Datum & {
    originalIndex: number;
    color: string;
    dashArray: string;
    dashOffset: number;
    percent: number;
  })[] = [];

  let runningLength = 0;
  for (const [vIndex, d] of visible.entries()) {
    const originalIndex = data.indexOf(d);
    const fraction = total > 0 ? d.value / total : 0;
    const length = fraction * circumference;
    const drawn = Math.max(length - gap, Math.min(length, 2));

    segments.push({
      ...d,
      originalIndex,
      color: colorAt(originalIndex, d.color),
      dashArray: `${drawn} ${circumference - drawn}`,
      dashOffset: -runningLength,
      percent: total > 0 ? Math.round(fraction * 100) : 0,
    });
    runningLength += length;
  }

  const activeItem = hoveredIndex !== null ? data[hoveredIndex] : null;
  const activePercent =
    activeItem && total > 0 ? Math.round((activeItem.value / total) * 100) : null;

  return (
    <div className={cn('flex flex-wrap items-center gap-x-8 gap-y-6', className)}>
      <div
        className="relative mx-auto shrink-0 select-none sm:mx-0"
        style={{ width: size, height: size }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          aria-hidden
          focusable="false"
          className="overflow-visible"
        >
          <defs>
            <filter id={`donut-glow-${filterId}`} x="-30%" y="-30%" width="160%" height="160%">
              <feDropShadow dx="0" dy="2" stdDeviation="5" floodOpacity="0.32" />
            </filter>
          </defs>

          {/* Frosted background track */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            className="stroke-foreground/[0.06] dark:stroke-foreground/[0.1]"
            strokeWidth={thickness}
          />

          {/* Animated category segments */}
          {segments.map((s, idx) => {
            const p = paint(s.color);
            const isHovered = hoveredIndex === s.originalIndex;
            const isAnyHovered = hoveredIndex !== null;

            // Target stroke-dasharray and animated entrance
            const dashArray = isMounted ? s.dashArray : `0 ${circumference}`;

            return (
              <circle
                key={s.label}
                className={cn(p.className, 'cursor-pointer')}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={isHovered ? thickness + 4 : thickness}
                strokeDasharray={dashArray}
                strokeDashoffset={s.dashOffset}
                strokeLinecap={visible.length > 1 ? 'round' : 'butt'}
                transform={`rotate(-90 ${center} ${center})`}
                filter={isHovered ? `url(#donut-glow-${filterId})` : undefined}
                style={{
                  ...p.style,
                  opacity: isAnyHovered ? (isHovered ? 1 : 0.35) : 1,
                  transition:
                    'stroke-dasharray 0.9s cubic-bezier(0.16, 1, 0.3, 1), stroke-dashoffset 0.9s cubic-bezier(0.16, 1, 0.3, 1), stroke-width 0.25s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease, filter 0.25s ease',
                  transitionDelay: isMounted ? '0ms' : `${idx * 75}ms`,
                }}
                onMouseEnter={() => setHoveredIndex(s.originalIndex)}
                onMouseLeave={() => setHoveredIndex(null)}
              />
            );
          })}
        </svg>

        {/* Center Headline Badge with fluid transitions */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-2 text-center">
          <span
            key={hoveredIndex !== null ? `hover-${hoveredIndex}` : 'total'}
            className="text-3xl font-bold font-sans tracking-tight text-foreground tabular-nums transition-all duration-200 animate-in fade-in zoom-in-95"
          >
            {activeItem ? activeItem.value : (centerValue ?? total)}
          </span>
          <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-border/50 bg-secondary/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground shadow-2xs backdrop-blur-md">
            {activeItem ? (
              <>
                <span
                  className="size-1.5 rounded-full bg-current"
                  style={{ color: colorAt(hoveredIndex ?? 0, activeItem.color) }}
                />
                <span className="truncate max-w-[85px]">{activeItem.label}</span>
                {activePercent !== null ? <span className="font-bold">({activePercent}%)</span> : null}
              </>
            ) : (
              centerLabel ?? 'CASES'
            )}
          </span>
        </div>
      </div>

      {/* Tactile Bento Legend */}
      <ul className="min-w-52 flex-1 space-y-1.5" role="list">
        {data.map((d, i) => {
          const itemColor = colorAt(i, d.color);
          const p = paint(itemColor);
          const share = total > 0 ? Math.round((d.value / total) * 100) : 0;
          const isHovered = hoveredIndex === i;

          return (
            <li
              key={d.label}
              onMouseEnter={() => setHoveredIndex(i)}
              onMouseLeave={() => setHoveredIndex(null)}
              className={cn(
                'group relative flex items-center justify-between gap-3 rounded-xl px-3 py-2 transition-all duration-200 cursor-pointer border',
                isHovered
                  ? 'border-card-border/90 bg-card/95 shadow-xs scale-[1.01]'
                  : 'border-transparent hover:bg-card/60 hover:border-card-border/40',
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={cn(
                    'relative flex size-3 shrink-0 items-center justify-center rounded-full transition-transform duration-200',
                    isHovered ? 'scale-125' : '',
                  )}
                >
                  <span
                    className={cn('size-2.5 rounded-full bg-current', p.className)}
                    style={p.style}
                    aria-hidden
                  />
                  {isHovered && d.value > 0 ? (
                    <span
                      className={cn('absolute inset-0 rounded-full animate-ping opacity-60 bg-current', p.className)}
                      style={p.style}
                    />
                  ) : null}
                </span>
                <span
                  className={cn(
                    'truncate text-xs transition-colors duration-150',
                    isHovered ? 'font-semibold text-foreground' : 'text-muted-foreground group-hover:text-foreground',
                  )}
                >
                  {d.label}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex min-w-[24px] items-center justify-center rounded-lg border border-border/40 bg-secondary/80 px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground shadow-2xs">
                  {d.value}
                </span>
                <span
                  className={cn(
                    'w-9 text-right text-xs tabular-nums transition-colors',
                    isHovered ? 'font-bold text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {share}%
                </span>
              </div>

              {/* Progress sliver */}
              <div className="absolute bottom-0 left-3 right-3 h-[2px] overflow-hidden rounded-full bg-transparent">
                <div
                  className={cn('h-full bg-current transition-all duration-300', p.className)}
                  style={{
                    width: isHovered ? `${share}%` : '0%',
                    opacity: isHovered ? 0.8 : 0,
                    ...p.style,
                  }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <DataTable data={data} />
    </div>
  );
}

/**
 * Horizontal bar chart with cascading fluid entrance animation, frosted track,
 * and luminous gradient fills.
 */
export function BarChart({
  data,
  max,
  unit,
  className,
  emptyLabel = 'No data for this period',
}: {
  data: Datum[];
  max?: number;
  unit?: string;
  className?: string;
  emptyLabel?: string;
}) {
  const [isMounted, setIsMounted] = React.useState(false);
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => setIsMounted(true), 40);
    return () => clearTimeout(timer);
  }, []);

  if (data.length === 0) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>;
  }

  const peak = max ?? Math.max(...data.map((d) => d.value), 1);
  const total = data.reduce((acc, d) => acc + d.value, 0);

  return (
    <div className={cn('space-y-3.5', className)}>
      {data.map((d, i) => {
        const itemColor = colorAt(i, d.color);
        const p = paint(itemColor);
        const pct = peak > 0 ? Math.round((d.value / peak) * 100) : 0;
        const share = total > 0 ? Math.round((d.value / total) * 100) : 0;
        const isHovered = hoveredIdx === i;

        return (
          <div
            key={d.label}
            onMouseEnter={() => setHoveredIdx(i)}
            onMouseLeave={() => setHoveredIdx(null)}
            className="group space-y-1.5 transition-all duration-150"
          >
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span
                className={cn(
                  'truncate font-medium transition-colors duration-150',
                  isHovered ? 'text-primary font-semibold' : 'text-foreground',
                )}
              >
                {d.label}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 rounded-md border border-border/40 bg-secondary/60 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-foreground shadow-2xs">
                  {d.value}
                  {unit ? <span className="font-normal text-muted-foreground">{unit}</span> : null}
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground w-8 text-right">
                  {share}%
                </span>
              </div>
            </div>

            {/* Ergonomic Glass Track */}
            <div className="h-3 w-full overflow-hidden rounded-full border border-card-border/80 bg-secondary/50 p-[2px] shadow-inner relative">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-700 ease-out relative',
                  isHovered ? 'brightness-110 shadow-sm' : '',
                  p.className,
                )}
                style={{
                  width: isMounted ? `${Math.max(pct, d.value > 0 ? 3 : 0)}%` : '0%',
                  backgroundImage: `linear-gradient(90deg, color-mix(in oklab, currentColor 45%, transparent), currentColor)`,
                  transitionDelay: isMounted ? '0ms' : `${i * 60}ms`,
                  ...p.style,
                }}
              >
                {/* Luminous bead tip */}
                {d.value > 0 ? (
                  <span className="absolute right-0.5 top-1/2 -translate-y-1/2 size-1.5 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)] opacity-90" />
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
      <DataTable data={data} unit={unit} />
    </div>
  );
}

/**
 * Column chart for time series with staggered vertical growth, dashed gridlines,
 * and floating glassmorphic tooltip.
 */
export function ColumnChart({
  data,
  height = 190,
  unit,
  className,
  emptyLabel = 'No data for this period',
}: {
  data: Datum[];
  height?: number;
  unit?: string;
  className?: string;
  emptyLabel?: string;
}) {
  const [isMounted, setIsMounted] = React.useState(false);
  const [hoveredIndex, setHoveredIndex] = React.useState<number | null>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => setIsMounted(true), 40);
    return () => clearTimeout(timer);
  }, []);

  if (data.length === 0) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>;
  }

  const peak = Math.max(...data.map((d) => d.value), 1);
  const dense = data.length > 45;
  const tight = data.length > 21;
  const gapClass = dense ? 'gap-0.5' : tight ? 'gap-1' : 'gap-2';
  const radiusClass = tight ? 'rounded-t-[3px]' : 'rounded-t-lg';
  const stride = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div className={cn('space-y-3 select-none', className)}>
      <div className="relative" style={{ height }}>
        {/* Subtle Dashed Gridlines at 0 / 50 / 100 % */}
        <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
          {[peak, Math.round(peak / 2), 0].map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-7 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground font-mono">
                {v}
              </span>
              <span className="h-px flex-1 border-b border-dashed border-border/60" />
            </div>
          ))}
        </div>

        {/* Vertical Columns */}
        <div className={cn('absolute inset-0 flex items-end pl-9', gapClass)}>
          {data.map((d, i) => {
            const itemColor = colorAt(i, d.color);
            const p = paint(itemColor);
            const pct = Math.max((d.value / peak) * 100, d.value > 0 ? 2 : 0);
            const isHovered = hoveredIndex === i;

            return (
              <div
                key={`${d.label}-${i}`}
                onMouseEnter={() => setHoveredIndex(i)}
                onMouseLeave={() => setHoveredIndex(null)}
                className="group relative flex h-full min-w-0 flex-1 items-end cursor-pointer"
              >
                {/* Floating Glass Bento Tooltip on hover */}
                {isHovered ? (
                  <div className="pointer-events-none absolute -top-12 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap rounded-xl border border-card-border/90 bg-card/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center gap-2">
                      <span
                        className="size-2 rounded-full bg-current"
                        style={{ color: itemColor }}
                      />
                      <span className="font-semibold text-foreground tabular-nums">
                        {d.value} {unit ?? ''}
                      </span>
                      <span className="text-[10px] text-muted-foreground">· {d.label}</span>
                    </div>
                  </div>
                ) : null}

                {/* Column Ambient Beam */}
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-0 rounded-t-lg transition-opacity duration-150',
                    isHovered ? 'bg-primary/10 opacity-100' : 'opacity-0',
                  )}
                />

                {/* Animated Column Bar */}
                <span
                  className={cn(
                    'relative w-full transition-all duration-700 ease-out',
                    radiusClass,
                    p.className,
                    isHovered ? 'brightness-125 shadow-md scale-x-105 z-10' : '',
                  )}
                  style={{
                    height: isMounted ? `${pct}%` : '0%',
                    backgroundImage: `linear-gradient(180deg, currentColor 0%, color-mix(in oklab, currentColor 45%, transparent) 100%)`,
                    transitionDelay: isMounted ? '0ms' : `${i * 20}ms`,
                    ...p.style,
                  }}
                >
                  {/* Glowing Top Cap */}
                  {d.value > 0 ? (
                    <span className="absolute inset-x-0 top-0 h-[2px] rounded-t-lg bg-white/70 shadow-[0_0_6px_rgba(255,255,255,0.8)]" />
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Axis Labels */}
      <div className={cn('flex pl-9', gapClass)} aria-hidden>
        {data.map((d, i) => (
          <span
            key={`${d.label}-${i}`}
            className="min-w-0 flex-1 truncate text-center text-[10px] text-muted-foreground font-medium"
          >
            {i % stride === 0 || i === data.length - 1 ? d.label : ''}
          </span>
        ))}
      </div>
      <DataTable data={data} unit={unit} />
    </div>
  );
}
