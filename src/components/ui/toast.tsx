'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Lightweight toast system (no extra dependency).
 * Used to confirm that an action was recorded, and — importantly — to surface
 * the "AI processing is temporarily unavailable" message without blocking the
 * reviewer's work.
 *
 * No toast is ever the only place a safety-relevant fact appears: the panels
 * themselves carry the permanent record, and a toast is a transient echo of it.
 */

type ToastTone = 'success' | 'error' | 'warning' | 'info';

interface Toast {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  duration: number;
}

interface ToastContextValue {
  toast: (input: { title: string; description?: string; tone?: ToastTone; duration?: number }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

/** A tone-coloured icon tile plus a matching hairline ring — light and dark. */
const TONE_STYLES: Record<ToastTone, { icon: React.ReactNode; tile: string; ring: string }> = {
  success: {
    icon: <CheckCircle2 className="size-4" />,
    tile: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    ring: 'ring-emerald-500/25',
  },
  error: {
    icon: <XCircle className="size-4" />,
    tile: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300',
    ring: 'ring-red-500/25',
  },
  warning: {
    icon: <AlertTriangle className="size-4" />,
    tile: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
    ring: 'ring-amber-500/25',
  },
  info: {
    icon: <Info className="size-4" />,
    tile: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
    ring: 'ring-sky-500/25',
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);

  // Hydration-safe "are we on the client yet?" flag for the portal. The server
  // snapshot (false) is used during SSR and the first hydration render, then
  // React re-checks the client snapshot (true). No effect is needed, so there is
  // no second render pass just to reveal the portal.
  const mounted = React.useSyncExternalStore(() => () => {}, () => true, () => false);

  const remove = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = React.useCallback<ToastContextValue['toast']>(
    ({ title, description, tone = 'info', duration = 5000 }) => {
      // crypto.randomUUID avoids a predictable identifier; the fallback covers
      // non-secure contexts (plain http on a LAN, where crypto is unavailable).
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `toast-${Date.now()}-${title.length}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone, duration }]);
      if (duration > 0) window.setTimeout(() => remove(id), duration);
    },
    [remove],
  );

  const value = React.useMemo<ToastContextValue>(
    () => ({
      toast,
      success: (title, description) => toast({ title, description, tone: 'success' }),
      error: (title, description) => toast({ title, description, tone: 'error', duration: 9000 }),
      warning: (title, description) => toast({ title, description, tone: 'warning', duration: 8000 }),
      info: (title, description) => toast({ title, description, tone: 'info' }),
    }),
    [toast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {mounted
        ? createPortal(
            <div
              className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
              role="region"
              aria-label="Notifications"
            >
              {toasts.map((t) => (
                <div
                  key={t.id}
                  role="status"
                  className={cn(
                    'pointer-events-auto flex animate-fade-up items-start gap-3 rounded-xl border border-card-border bg-card p-3 shadow-lg ring-1',
                    TONE_STYLES[t.tone].ring,
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg',
                      TONE_STYLES[t.tone].tile,
                    )}
                  >
                    {TONE_STYLES[t.tone].icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.8125rem] font-semibold leading-snug">{t.title}</p>
                    {t.description ? (
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {t.description}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(t.id)}
                    className="shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    aria-label="Dismiss notification"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </ToastContext.Provider>
  );
}
