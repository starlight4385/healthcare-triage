'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { NovumIcon } from '@/components/ui/novum-logo';

interface ClinicalLoaderProps {
  title?: string;
  subtitle?: string;
  minimal?: boolean;
}

export function ClinicalLoader({
  title = 'Novum Triage',
  subtitle = 'Loading clinical workspace...',
  minimal = false,
}: ClinicalLoaderProps) {
  return (
    <div
      className={cn(
        'relative flex flex-col items-center justify-center p-6 text-center select-none',
        minimal ? 'min-h-[280px]' : 'min-h-screen bg-transparent',
      )}
    >
      <div className="relative flex flex-col items-center max-w-sm w-full mx-auto animate-fade-in">
        {/* Soft breathing brand icon */}
        <div className="relative mb-3 flex items-center justify-center">
          <span className="absolute size-20 rounded-full bg-primary/15 blur-xl animate-pulse" />
          <div className="relative flex size-14 items-center justify-center rounded-2xl bg-card/85 backdrop-blur-xl border border-card-border/80 shadow-md">
            <NovumIcon size={32} className="rounded-lg drop-shadow-xs" />
          </div>
        </div>

        {/* Clean, calm typography */}
        <h3 className="text-xl font-medium text-foreground tracking-tight font-sans">
          {title}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground font-normal leading-relaxed max-w-xs">
          {subtitle}
        </p>

        {/* Uiverse.io Wave Bars Animation by Satwinder04 */}
        <div className="loader-wave" aria-label="Loading animation">
          <div className="bar1" />
          <div className="bar2" />
          <div className="bar3" />
          <div className="bar4" />
          <div className="bar5" />
          <div className="bar6" />
          <div className="bar7" />
          <div className="bar8" />
          <div className="bar9" />
        </div>
      </div>
    </div>
  );
}
