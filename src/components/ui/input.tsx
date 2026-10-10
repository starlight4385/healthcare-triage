import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Form controls.
 *
 * Modern treatment: taller fields, a soft inner shadow that reads as a real
 * input well, and a focus ring that appears without shifting layout. Native
 * controls are kept deliberately (see Select) because they are reliable on
 * low-end Android devices in the field, where custom listboxes fail.
 */

const fieldBase =
  'w-full rounded-lg border border-input bg-card px-3.5 text-sm text-foreground shadow-xs transition-all duration-150 placeholder:text-muted-foreground/80 hover:border-[var(--ring)]/40 focus:border-[var(--ring)] focus:outline-none focus:ring-4 focus:ring-[var(--ring)]/12 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus:ring-destructive/12';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(fieldBase, 'h-10', className)} {...props} />
  ),
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(fieldBase, 'min-h-24 resize-y py-2.5 leading-relaxed', className)}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

/**
 * Native select with a custom chevron. Native controls are intentional here:
 * they are reliable on low-end Android devices and in the field, where a custom
 * listbox often fails.
 */
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <div className="relative">
    <select
      ref={ref}
      className={cn(fieldBase, 'h-10 cursor-pointer appearance-none pr-9', className)}
      {...props}
    >
      {children}
    </select>
    <svg
      aria-hidden
      viewBox="0 0 12 8"
      className="pointer-events-none absolute right-3 top-1/2 size-3 -translate-y-1/2 text-muted-foreground"
    >
      <path
        d="M1 1.5 6 6.5l5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
));
Select.displayName = 'Select';

export function Label({
  className,
  required,
  children,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement> & { required?: boolean }) {
  return (
    <label
      className={cn('text-[0.8125rem] font-medium leading-none text-foreground', className)}
      {...props}
    >
      {children}
      {required ? (
        <span className="ml-0.5 text-destructive" aria-hidden>
          *
        </span>
      ) : null}
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={htmlFor} required={required}>
        {label}
      </Label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="checkbox"
      className={cn(
        'size-4.5 shrink-0 cursor-pointer rounded-[5px] border-input text-primary shadow-xs accent-[var(--primary)] transition-shadow focus:ring-4 focus:ring-[var(--ring)]/12',
        className,
      )}
      {...props}
    />
  );
}

/** Toggle switch — used for settings and permissions. */
export function Switch({
  className,
  checked,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className={cn('relative inline-flex shrink-0 items-center', className)}>
      <input type="checkbox" role="switch" checked={checked} className="peer sr-only" {...props} />
      <span
        aria-hidden
        className="h-5.5 w-10 rounded-full bg-muted shadow-inner ring-1 ring-inset ring-border transition-colors duration-200 peer-checked:bg-[image:var(--gradient-brand)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--ring)] after:absolute after:left-0.5 after:top-0.5 after:size-4.5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:duration-200 after:content-[''] peer-checked:after:translate-x-[1.125rem]"
      />
    </span>
  );
}
