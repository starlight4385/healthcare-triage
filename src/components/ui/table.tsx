import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Data table primitives. Deliberately plain HTML tables so that:
 *  - screen readers and keyboard navigation work with no extra work,
 *  - dense operational views stay scannable,
 *  - the same markup prints correctly for a referral or case sheet.
 *
 * Modern treatment: `TableFrame` is the bordered, rounded container a table
 * lives in (never a naked <table> floating on the page), rows are zebra-free but
 * carry a clear hover, numeric cells get tabular numerals so columns of figures
 * line up, and `TableEmpty` renders an intentional empty state rather than a
 * blank strip.
 */

/** The bordered, rounded shell a table sits in. */
export function TableFrame({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border border-card-border/80 bg-card/85 backdrop-blur-md shadow-sm',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function Table({ className, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto scroll-slim">
      <table className={cn('w-full caption-bottom border-collapse text-sm', className)} {...props} />
    </div>
  );
}

/**
 * `sticky` pins the header row while the table scrolls inside its frame. It is
 * opt-in because a table inside a dialog or a short panel has nothing to pin.
 */
export function TableHeader({
  className,
  sticky = false,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement> & { sticky?: boolean }) {
  return (
    <thead
      className={cn(
        'bg-muted/50 [&_tr]:border-b [&_tr]:border-border',
        sticky &&
          '[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:border-b [&_th]:border-border [&_th]:bg-card/95 [&_th]:backdrop-blur-sm',
        className,
      )}
      {...props}
    />
  );
}

export function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

export function TableRow({ className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={cn(
        'border-b border-border transition-colors duration-150 hover:bg-accent/40',
        className,
      )}
      {...props}
    />
  );
}

export function TableHead({
  className,
  numeric = false,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      className={cn(
        'h-10 px-3 text-left align-middle text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground',
        numeric && 'text-right tabular-nums',
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({
  className,
  numeric = false,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <td
      className={cn('px-3 py-2.5 align-middle', numeric && 'text-right tabular-nums', className)}
      {...props}
    />
  );
}

/**
 * The empty row. `icon` renders in a soft tile so an empty queue reads as a
 * designed state rather than a rendering failure.
 */
export function TableEmpty({
  colSpan,
  icon,
  title,
  children,
}: {
  colSpan: number;
  icon?: React.ReactNode;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="px-4 py-12">
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 text-center">
          {icon ? (
            <span
              aria-hidden
              className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground ring-1 ring-inset ring-border [&_svg]:size-5"
            >
              {icon}
            </span>
          ) : null}
          <div className="space-y-1">
            {title ? <p className="text-sm font-semibold text-foreground">{title}</p> : null}
            <div className="text-xs leading-relaxed text-muted-foreground">{children}</div>
          </div>
        </div>
      </TableCell>
    </TableRow>
  );
}
