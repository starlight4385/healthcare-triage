'use client';

import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '@/lib/utils';

/**
 * Tabs.
 *
 * Two treatments, both modernised:
 *  - the pill `TabsList` (segmented control) for switching between two or three
 *    views of the same data,
 *  - `TabsListUnderline` for the case workspace's section rail, where the tab
 *    set is long enough that it must scroll horizontally on a phone.
 *
 * Both keep a visible active state and a smooth transition, and neither removes
 * the keyboard behaviour Radix provides.
 */

export const Tabs = TabsPrimitive.Root;

export function TabsList({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        'inline-flex max-w-full items-center gap-1 overflow-x-auto scroll-slim rounded-xl border border-border bg-muted/60 p-1 shadow-xs',
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium text-muted-foreground transition-all duration-200 hover:text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm data-[state=active]:ring-1 data-[state=active]:ring-border/70',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  forceMount = true,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      forceMount={forceMount}
      className={cn(
        'mt-4 focus-visible:outline-none data-[state=inactive]:hidden data-[state=active]:block data-[state=active]:animate-fade-in',
        className,
      )}
      {...props}
    />
  );
}

/**
 * Underline tabs — the case workspace section rail. The active bar is thicker
 * than a hairline so it survives a low-quality projector or a bright field
 * screen, and the rail scrolls horizontally rather than wrapping on a phone.
 */
export function TabsListUnderline({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        'flex items-center gap-0.5 overflow-x-auto border-b border-border scroll-slim',
        className,
      )}
      {...props}
    />
  );
}

export function TabsTriggerUnderline({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-[2.5px] border-transparent px-3 py-2.5 text-[0.8125rem] font-medium text-muted-foreground transition-all duration-200 hover:bg-muted/50 hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-primary',
        className,
      )}
      {...props}
    />
  );
}
