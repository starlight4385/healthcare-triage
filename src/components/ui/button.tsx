'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Button — the primary interaction surface.
 *
 * Modern treatment: a subtle 1px inner highlight on solid variants (so the
 * button reads as a physical key rather than a flat rectangle), a real
 * elevation change on hover, and an active press state. Disabled and loading
 * states remain unmistakable, which matters on a clinical screen.
 */
const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-200 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          'bg-[image:var(--gradient-brand)] text-primary-foreground shadow-sm hover:shadow-md hover:brightness-[1.06]',
        destructive:
          'bg-destructive text-destructive-foreground shadow-sm hover:shadow-md hover:brightness-[1.06]',
        outline:
          'border border-border bg-card/80 backdrop-blur-sm text-foreground shadow-xs hover:bg-secondary hover:border-[var(--ring)]/40',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/70',
        ghost: 'text-foreground hover:bg-secondary',
        link: 'text-primary underline-offset-4 hover:underline active:translate-y-0',
        success:
          'bg-[var(--success)] text-white shadow-sm hover:shadow-md hover:brightness-[1.06]',
        darkPill:
          'bg-[#1d1e23] text-white hover:bg-[#2b2d35] rounded-full shadow-md hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 active:scale-[0.98] font-semibold',
        pill:
          'bg-pill border border-pill-border text-pill-text hover:bg-secondary/80 rounded-full font-medium',
      },
      size: {
        sm: 'h-8 gap-1.5 px-3 text-xs [&_svg]:size-3.5',
        default: 'h-10 px-4 [&_svg]:size-4',
        lg: 'h-11 px-6 text-[0.9375rem] [&_svg]:size-4.5',
        pill: 'h-10 px-5 text-sm rounded-full font-semibold [&_svg]:size-4',
        /** Deliberately large — used on the low-literacy patient screens. */
        xl: 'h-14 rounded-2xl px-8 text-lg [&_svg]:size-6',
        icon: 'size-9 [&_svg]:size-4',
        'icon-sm': 'size-8 [&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant, size, asChild = false, loading = false, children, disabled, ...props },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        {...props}
      >
        {loading ? (
          <>
            <Loader2 className="animate-spin" aria-hidden />
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    );
  },
);
Button.displayName = 'Button';

export { buttonVariants };
