import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * CHART PRIMITIVES
 * ----------------
 * Small, dependency-free SVG/CSS charts.
 *
 * Why not a charting library: these charts must render server-side without a
 * hydration mismatch, stay crisp on low-end projectors at a health camp, and
 * print legibly on a referral sheet. A few hundred bytes of markup does all of
 * that with no bundle cost and no responsiveness surprises.
 *
 * Accessibility: every chart is paired with a text/table equivalent. The visual
 * layer is marked aria-hidden and the same data is exposed in an accessible
 * table, because a public-health tool must work for screen-reader users too.
 *
 * Dark mode without JavaScript: these components render on the server, so they
 * cannot ask the browser which theme is active. Every palette hue is therefore
 * paired with a Tailwind class that also carries a lighter stop for `.dark`, and
 * the marks paint themselves with `currentColor` (SVG) or a `color-mix`
 * gradient built from `currentColor` (CSS). One code path, both themes.
 */

export interface Datum {
  label: string;
  value: number;
  /** Optional explicit colour; falls back to the palette below. */
  color?: string;
  href?: string;
}

/** Categorical palette — distinct in greyscale and colour-blind safe. */
export const CHART_COLORS = [
  '#0ea5e9', // sky
  '#8b5cf6', // violet
  '#ef4444', // red
  '#f59e0b', // amber
  '#10b981', // emerald
  '#6366f1', // indigo
  '#ec4899', // pink
  '#14b8a6', // teal
  '#64748b', // slate
];

export function colorAt(index: number, explicit?: string): string {
  return explicit ?? CHART_COLORS[index % CHART_COLORS.length];
}

/**
 * Palette hue → Tailwind class. The light stop is the canonical swatch colour
 * (so a category keeps the same identity everywhere), and the `dark:` stop is
 * the lighter sibling of the same hue, which keeps contrast on a dark surface.
 */
const HUE_CLASSES: Record<string, string> = {
  '#0ea5e9': 'text-[#0ea5e9] dark:text-[#38bdf8]',
  '#8b5cf6': 'text-[#8b5cf6] dark:text-[#a78bfa]',
  '#ef4444': 'text-[#ef4444] dark:text-[#f87171]',
  '#f59e0b': 'text-[#f59e0b] dark:text-[#fbbf24]',
  '#10b981': 'text-[#10b981] dark:text-[#34d399]',
  '#6366f1': 'text-[#6366f1] dark:text-[#818cf8]',
  '#ec4899': 'text-[#ec4899] dark:text-[#f472b6]',
  '#14b8a6': 'text-[#14b8a6] dark:text-[#2dd4bf]',
  '#64748b': 'text-[#64748b] dark:text-[#94a3b8]',
};

interface Paint {
  className: string;
  style: React.CSSProperties;
}

/**
 * Resolve a datum colour into paint props. Colours from the palette (and the
 * triage-category colours, which are palette stops) resolve to a themed class;
 * anything else falls back to an inline `color`, which `currentColor` still
 * picks up, so callers can keep passing any hex they already own.
 */
function paint(color: string): Paint {
  const hue = HUE_CLASSES[color.toLowerCase()];
  return hue ? { className: hue, style: {} } : { className: '', style: { color } };
}

/**
 * The same mapping, for a legend swatch or a list marker outside the charts.
 * Pair it with `bg-current` (or a `stroke="currentColor"`) to paint the mark.
 */
export function chartPaint(color: string): Paint {
  return paint(color);
}

/** Horizontal gradient for a bar: a soft wash on the left, full hue at the tip. */
const BAR_FILL = 'linear-gradient(90deg, color-mix(in oklab, currentColor 58%, transparent), currentColor)';
/** Vertical gradient for a column: a soft tip that settles into the full hue. */
const COLUMN_FILL = 'linear-gradient(180deg, color-mix(in oklab, currentColor 52%, transparent), currentColor)';

/** Accessible data alternative rendered next to every chart. */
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
 * Donut chart. Used for triage-category mix and language mix.
 * `centerLabel` / `centerValue` render the headline number in the hole.
 */
export function DonutChart({
  data,
  size = 172,
  thickness = 26,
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
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  // Build the segments with a straightforward loop: the running offset stays a
  // local accumulator instead of being reassigned inside a callback, and every
  // value the SVG needs is computed before any JSX is created.
  const visible = data.filter((d) => d.value > 0);
  // A hairline gap between arcs reads as intentional separation; with a single
  // arc there is nothing to separate, so the ring stays closed.
  const gap = visible.length > 1 ? Math.min(5, circumference / (visible.length * 4)) : 0;

  const segments: (Datum & {
    color: string;
    dashArray: string;
    dashOffset: number;
    percent: number;
  })[] = [];
  let runningLength = 0;
  for (const [index, d] of visible.entries()) {
    const fraction = total > 0 ? d.value / total : 0;
    const length = fraction * circumference;
    // Even a sliver of a category stays visible rather than vanishing into a gap.
    const drawn = Math.max(length - gap, Math.min(length, 1.5));
    segments.push({
      ...d,
      color: colorAt(index, d.color),
      dashArray: `${drawn} ${circumference - drawn}`,
      dashOffset: -runningLength,
      percent: total > 0 ? Math.round(fraction * 100) : 0,
    });
    runningLength += length;
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-x-6 gap-y-5', className)}>
      <div className="relative mx-auto shrink-0 sm:mx-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden focusable="false">
          {/* Soft track: the ring a reader sees through any gap. */}
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--muted)"
            strokeWidth={thickness}
          />
          {segments.map((s) => {
            const p = paint(s.color);
            return (
              <circle
                key={s.label}
                className={p.className}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={thickness}
                strokeDasharray={s.dashArray}
                strokeDashoffset={s.dashOffset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${center} ${center})`}
                style={p.style}
              />
            );
          })}
        </svg>
        {centerValue !== undefined || centerLabel ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            {centerValue !== undefined ? (
              <span className="text-[1.75rem] font-semibold leading-none tabular-nums tracking-[-0.02em] text-foreground">
                {centerValue}
              </span>
            ) : null}
            {centerLabel ? (
              <span className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                {centerLabel}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <ul className="min-w-44 flex-1 space-y-2">
        {data.map((d, i) => {
          const p = paint(colorAt(i, d.color));
          const share = total > 0 ? Math.round((d.value / total) * 100) : 0;
          return (
            <li key={d.label} className="flex items-center gap-2.5 text-xs">
              <span
                className={cn('size-2.5 shrink-0 rounded-full bg-current', p.className)}
                style={p.style}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{d.label}</span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">{d.value}</span>
              <span className="w-9 shrink-0 text-right tabular-nums text-muted-foreground">
                {share}%
              </span>
            </li>
          );
        })}
      </ul>
      <DataTable data={data} />
    </div>
  );
}

/**
 * Horizontal bar chart. Preferred for comparing facilities or age bands,
 * because long labels stay readable without rotation.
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
  if (data.length === 0) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>;
  }
  const peak = max ?? Math.max(...data.map((d) => d.value), 1);

  return (
    <div className={cn('space-y-3', className)}>
      {data.map((d, i) => {
        const p = paint(colorAt(i, d.color));
        const pct = peak > 0 ? Math.round((d.value / peak) * 100) : 0;
        return (
          <div key={d.label} className="group space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="truncate font-medium text-foreground">{d.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {d.value}
                {unit ? ` ${unit}` : ''}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  'h-full rounded-full transition-[width,filter] duration-300 group-hover:brightness-110',
                  p.className,
                )}
                style={{
                  width: `${Math.max(pct, d.value > 0 ? 3 : 0)}%`,
                  backgroundImage: BAR_FILL,
                  ...p.style,
                }}
              />
            </div>
          </div>
        );
      })}
      <DataTable data={data} unit={unit} />
    </div>
  );
}

/**
 * Column chart for a time series (daily / weekly case volume, referral trend).
 * One column per bucket, a light gridline set, and a label row that thins
 * itself out as the series grows so nothing has to be rotated.
 */
export function ColumnChart({
  data,
  height = 180,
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
  if (data.length === 0) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>;
  }
  const peak = Math.max(...data.map((d) => d.value), 1);
  // Dense series: shrink the gutters instead of overflowing a narrow screen.
  const dense = data.length > 45;
  const tight = data.length > 21;
  const gapClass = dense ? 'gap-0' : tight ? 'gap-px' : 'gap-1.5';
  const radiusClass = tight ? 'rounded-t-[2px]' : 'rounded-t-md';
  // Show roughly one axis label per 40px of width rather than every column.
  const stride = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div className={cn('space-y-2', className)}>
      <div className="relative" style={{ height }}>
        {/* gridlines at 0 / 50 / 100 % of peak */}
        <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
          {[peak, Math.round(peak / 2), 0].map((v, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-7 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                {v}
              </span>
              <span className="h-px flex-1 bg-border" />
            </div>
          ))}
        </div>
        <div className={cn('absolute inset-0 flex items-end pl-9', gapClass)}>
          {data.map((d, i) => {
            const p = paint(colorAt(i, d.color));
            const pct = Math.max((d.value / peak) * 100, d.value > 0 ? 1.5 : 0);
            return (
              <div
                key={`${d.label}-${i}`}
                className="group relative flex h-full min-w-0 flex-1 items-end"
                title={`${d.label}: ${d.value}${unit ? ` ${unit}` : ''}`}
              >
                {/* Hover halo: the whole bucket column lights up, not just the bar. */}
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-0 bg-foreground/[0.05] opacity-0 transition-opacity duration-150 group-hover:opacity-100',
                    radiusClass,
                  )}
                />
                <span
                  className={cn('relative w-full', radiusClass, p.className)}
                  style={{ height: `${pct}%`, backgroundImage: COLUMN_FILL, ...p.style }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className={cn('flex pl-9', gapClass)} aria-hidden>
        {data.map((d, i) => (
          <span
            key={`${d.label}-${i}`}
            className="min-w-0 flex-1 truncate text-center text-[10px] text-muted-foreground"
          >
            {i % stride === 0 || i === data.length - 1 ? d.label : ''}
          </span>
        ))}
      </div>
      <DataTable data={data} unit={unit} />
    </div>
  );
}
