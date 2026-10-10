import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import { TONE_CLASSES, type ToneKey } from '@/lib/constants';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-medium leading-none ring-1 ring-inset whitespace-nowrap tabular-nums',
  {
    variants: {
      variant: {
        default: 'bg-secondary text-secondary-foreground ring-border',
        outline: 'bg-transparent text-foreground ring-border',
        solid: 'bg-primary text-primary-foreground ring-transparent',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  /** Semantic tone from the shared colour system. */
  tone?: ToneKey;
  dot?: boolean;
}

export function Badge({ className, variant, tone, dot, children, ...props }: BadgeProps) {
  const toneClass = tone ? TONE_CLASSES[tone].badge : undefined;
  return (
    <span className={cn(badgeVariants({ variant }), toneClass, className)} {...props}>
      {dot && tone ? (
        <span className={cn('size-2 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/25', TONE_CLASSES[tone].dot)} aria-hidden />
      ) : null}
      {children}
    </span>
  );
}

/** Small pill for counts, e.g. the number of urgency flags on a case. */
export function CountPill({
  count,
  tone = 'neutral',
  label,
}: {
  count: number;
  tone?: ToneKey;
  label?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-semibold leading-none tabular-nums ring-1 ring-inset',
        TONE_CLASSES[tone].badge,
      )}
      aria-label={label}
    >
      {count}
    </span>
  );
}
