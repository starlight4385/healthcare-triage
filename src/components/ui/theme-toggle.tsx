'use client';

import * as React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Theme control.
 *
 * Three states — light, dark, and follow-the-system — because clinical staff
 * work both at a bright triage desk and on a dim night shift. The value is
 * persisted in localStorage and applied to <html> by a blocking script in the
 * root layout, so the correct theme is painted on the very first frame with no
 * flash of the wrong one.
 *
 * The current value is read through `useSyncExternalStore` rather than an
 * effect: localStorage is an external store, React renders the server snapshot
 * during SSR and switches to the real value after hydration, and there is no
 * setState-inside-an-effect cascading render.
 */

type Theme = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'hct-theme';
const CHANGE_EVENT = 'hct-theme-change';
const THEMES: Theme[] = ['light', 'dark', 'system'];

export function applyTheme(theme: Theme) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function getSnapshot(): Theme {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
}

function setTheme(theme: Theme) {
  window.localStorage.setItem(STORAGE_KEY, theme);
  applyTheme(theme);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function getResolvedIsDark(theme: Theme): boolean {
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function getThemeRevealDuration(): number {
  if (typeof window === 'undefined') return 550;
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--theme-reveal-duration')
    .trim();
  if (raw.endsWith('ms')) return parseFloat(raw);
  if (raw.endsWith('s')) return parseFloat(raw) * 1000;
  return 550;
}

let isTransitioning = false;

/**
 * Circular ripple theme change:
 * Uses the View Transitions API to radiate the new theme outward in an
 * expanding circle centered on the exact button coordinate clicked.
 */
export function setThemeWithRipple(newTheme: Theme, event?: React.MouseEvent<HTMLElement>) {
  if (typeof window === 'undefined') return;

  const currentTheme = getSnapshot();
  const currentIsDark = getResolvedIsDark(currentTheme);
  const nextIsDark = getResolvedIsDark(newTheme);

  // If already in progress, ignore duplicate clicks
  if (isTransitioning) return;

  // If the visual mode is already identical (e.g. system is dark, and user clicks dark),
  // update the preference directly without running a redundant animation glitch
  if (currentTheme === newTheme || currentIsDark === nextIsDark) {
    setTheme(newTheme);
    return;
  }

  const doc = document as unknown as {
    startViewTransition?: (callback: () => void | Promise<void>) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };

  const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!doc.startViewTransition || isReduced) {
    setTheme(newTheme);
    return;
  }

  // Calculate coordinates centered on the clicked button (clean integers to avoid sub-pixel jitter)
  let x = Math.round(window.innerWidth / 2);
  let y = Math.round(window.innerHeight / 2);

  if (event && event.currentTarget) {
    const rect = event.currentTarget.getBoundingClientRect();
    x = Math.round(rect.left + rect.width / 2);
    y = Math.round(rect.top + rect.height / 2);
  } else if (event && typeof event.clientX === 'number' && event.clientX > 0) {
    x = Math.round(event.clientX);
    y = Math.round(event.clientY);
  }

  // Distance to the farthest viewport corner from (x, y) + safe margin to guarantee full coverage
  const endRadius =
    Math.ceil(
      Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      ),
    ) + 20;

  const duration = getThemeRevealDuration();

  isTransitioning = true;
  document.documentElement.classList.add('theme-transitioning');

  try {
    const transition = doc.startViewTransition(() => {
      // Synchronously toggle classes on <html> and write to localStorage
      window.localStorage.setItem(STORAGE_KEY, newTheme);
      applyTheme(newTheme);
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration,
            easing: 'ease-out',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {});

    transition.finished
      .finally(() => {
        isTransitioning = false;
        document.documentElement.classList.remove('theme-transitioning');
        // Dispatch React change event AFTER the visual transition finishes,
        // so React reconciliation doesn't fight the animation frames
        window.dispatchEvent(new Event(CHANGE_EVENT));
      });
  } catch {
    isTransitioning = false;
    document.documentElement.classList.remove('theme-transitioning');
    setTheme(newTheme);
  }
}

export function ThemeToggle({ className }: { className?: string }) {
  const theme = React.useSyncExternalStore(subscribe, getSnapshot, () => 'system');

  // Follow the OS preference while "system" is selected.
  React.useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (getSnapshot() === 'system') applyTheme('system');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const options: { value: Theme; label: string; icon: React.ElementType }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full border border-card-border/80 bg-card/75 backdrop-blur-md p-1 shadow-xs transition-all duration-200 shrink-0',
        className,
      )}
    >
      {options.map((opt) => {
        const active = theme === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.label}
            title={opt.label}
            onClick={(event) => setThemeWithRipple(opt.value, event)}
            className={cn(
              'rounded-full p-1.5 sm:p-2 transition-all duration-200 hover:scale-105 active:scale-95 touch-manipulation',
              active
                ? 'bg-[#1d1e23] text-white shadow-xs dark:bg-white dark:text-[#1d1e23]'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            <opt.icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

/** Blocking script for the root layout — applies the theme before first paint. */
export const themeInitScript = `(function(){try{var t=localStorage.getItem('${STORAGE_KEY}')||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

export { THEMES };
