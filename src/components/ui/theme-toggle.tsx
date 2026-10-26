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

/**
 * Circular ripple theme change:
 * Uses the View Transitions API to radiate the new theme outward in an
 * expanding circle centered on the exact button coordinate clicked.
 */
export function setThemeWithRipple(newTheme: Theme, event?: React.MouseEvent<HTMLElement>) {
  if (typeof window === 'undefined') return;

  const currentTheme = getSnapshot();
  if (currentTheme === newTheme) return;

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

  // Calculate coordinates of the click or fall back to center of screen
  let x = window.innerWidth / 2;
  let y = window.innerHeight / 2;

  if (event && event.currentTarget) {
    const rect = event.currentTarget.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  }

  // Distance to the farthest viewport corner from (x, y)
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const transition = doc.startViewTransition(() => {
    setTheme(newTheme);
  });

  transition.ready.then(() => {
    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
          `circle(${endRadius.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
        ],
      },
      {
        duration: 550,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        pseudoElement: '::view-transition-new(root)',
      },
    );
  });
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
        'inline-flex items-center gap-1 rounded-full border border-card-border/80 bg-card/75 backdrop-blur-md p-1 shadow-xs transition-all duration-200',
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
              'rounded-full p-2 transition-all duration-200 hover:scale-105 active:scale-95',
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
