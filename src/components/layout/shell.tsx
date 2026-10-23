'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  HeartPulse,
  LogOut,
  Menu,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { NovumIcon } from '@/components/ui/novum-logo';
import { cn, initials } from '@/lib/utils';
import { ROLE_LABELS, ROLES, type RoleKey } from '@/lib/constants';
import type { NavSection } from './nav-config';
import { navIcon } from './nav-icons';
import { useToast } from '@/components/ui/toast';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface ShellUser {
  id: string;
  fullName: string;
  email: string;
  roleKey: RoleKey;
  facilityName: string | null;
  designation: string | null;
  capabilities: string[];
  isDemoUser: boolean;
}

export interface ShellCounts {
  urgent: number;
  assigned: number;
  followUps: number;
  notifications: number;
}

const DEMO_ROLES: { role: RoleKey }[] = [
  { role: ROLES.HEALTH_WORKER },
  { role: ROLES.NURSE },
  { role: ROLES.DOCTOR },
];

/**
 * Sidebar collapse state.
 *
 * Persisted in localStorage so the chosen width survives reloads and client
 * navigation. Like the theme, it is read through `useSyncExternalStore` rather
 * than a setState-in-effect, so the server render is always expanded (no
 * hydration mismatch) and the stored preference applies from the first client
 * render.
 *
 * Collapse only ever applies on desktop (lg+): on a phone the sidebar is a
 * full-width slide-in drawer, where hiding labels would defeat the purpose.
 */
const SIDEBAR_COLLAPSED_KEY = 'hct-sidebar-collapsed';
const SIDEBAR_COLLAPSED_EVENT = 'hct-sidebar-collapsed-change';

function subscribeSidebarCollapsed(onChange: () => void) {
  window.addEventListener(SIDEBAR_COLLAPSED_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(SIDEBAR_COLLAPSED_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function getSidebarCollapsed(): boolean {
  return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
}

function setSidebarCollapsed(collapsed: boolean) {
  window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? 'true' : 'false');
  window.dispatchEvent(new Event(SIDEBAR_COLLAPSED_EVENT));
}

/** Collapse width: just enough for a 16px icon and a corner count pill. */
const COLLAPSED_WIDTH_CLASS = 'lg:w-[4.25rem]';

export function Sidebar({ counts, sections }: { counts: ShellCounts; sections: NavSection[] }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const collapsed = React.useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsed,
    () => false,
  );

  // Ctrl/Cmd+B toggles the rail, matching the convention in most editor-like
  // and SaaS products. Effect only attaches the listener — no state writes.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        setSidebarCollapsed(!getSidebarCollapsed());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close the drawer whenever the route changes. This is a render-phase reset
  // (React's "storing information from previous renders" pattern) rather than an
  // effect: the drawer must never be shown open against a different route, and
  // correcting it in an effect would paint one frame with it still open.
  const [lastPathname, setLastPathname] = React.useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setMobileOpen(false);
  }

  return (
    <>
      {/* Mobile trigger */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="fixed bottom-5 left-5 z-40 flex size-12 items-center justify-center rounded-full bg-[image:var(--gradient-brand)] text-primary-foreground shadow-lg ring-1 ring-white/10 transition-transform hover:scale-105 lg:hidden"
        aria-label="Open navigation menu"
      >
        <Menu className="size-5" />
      </button>

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      ) : null}

      <aside
        className={cn(
          // Mobile: a fixed slide-in drawer. Desktop (lg+): sticky — the rail
          // stays pinned to the viewport while the page content scrolls, and
          // its own nav area scrolls independently if a role's menu is long.
          // Collapsed (lg+ only): an icon rail, with the same sticky behaviour.
          'fixed inset-y-0 left-0 z-50 flex w-[17rem] shrink-0 flex-col overflow-hidden bg-sidebar text-sidebar-foreground transition-all duration-300 ease-out',
          'lg:sticky lg:inset-y-auto lg:top-0 lg:h-screen lg:translate-x-0',
          collapsed ? COLLAPSED_WIDTH_CLASS : 'lg:w-[17rem]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Main navigation"
        data-collapsed={collapsed || undefined}
      >
        {/* A faint brand glow so the sidebar reads as a surface, not a flat slab. */}
        <span
          aria-hidden
          className="pointer-events-none absolute -left-16 top-0 h-48 w-48 rounded-full bg-[var(--sidebar-glow)] blur-3xl"
        />

        <div
          className={cn(
            'relative flex h-16 items-center justify-between gap-2 px-5',
            collapsed && 'lg:h-auto lg:flex-col lg:justify-center lg:gap-1.5 lg:px-2 lg:py-3',
          )}
        >
          <Link
            href="/dashboard"
            aria-label="Novum Triage — home"
            className={cn('flex min-w-0 items-center gap-2.5', collapsed && 'lg:justify-center')}
          >
            <NovumIcon size={32} className="shrink-0 rounded-xl shadow-sm" />
            <span
              className={cn(
                'truncate text-[0.9375rem] font-semibold tracking-[-0.01em]',
                collapsed && 'lg:hidden',
              )}
            >
              Novum Triage
            </span>
          </Link>

          <div className={cn('flex items-center gap-1', collapsed && 'lg:flex-col')}>
            {/* Desktop collapse toggle */}
            <button
              type="button"
              onClick={() => setSidebarCollapsed(!collapsed)}
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}
              className="hidden size-7 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-white/10 hover:text-sidebar-foreground lg:inline-flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" aria-hidden />
              ) : (
                <PanelLeftClose className="size-4" aria-hidden />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-md p-1 text-sidebar-muted transition-colors hover:text-sidebar-foreground lg:hidden"
              aria-label="Close navigation menu"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <nav className="relative flex-1 overflow-y-auto scroll-slim px-3 py-2">
          {sections.map((section) => (
            <div key={section.title} className="mb-5">
              <p
                className={cn(
                  'px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.11em] text-sidebar-muted',
                  collapsed && 'lg:hidden',
                )}
              >
                {section.title}
              </p>
              {/* Collapsed: a small divider stands in for the section title. */}
              <span
                aria-hidden
                className={cn(
                  'hidden h-px w-8 rounded-full bg-sidebar-border',
                  collapsed && 'lg:mx-auto lg:mb-2 lg:mt-1 lg:block',
                )}
              />
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = item.exact
                    ? pathname === item.href
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const count = item.badgeKey ? counts[item.badgeKey] : 0;
                  const Icon = navIcon(item.iconKey);
                  const urgent = item.badgeKey === 'urgent' && count > 0;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        prefetch={false}
                        aria-current={active ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-150',
                          collapsed && 'lg:justify-center lg:gap-0 lg:px-0',
                          active
                            ? 'bg-sidebar-accent font-medium text-white shadow-sm'
                            : 'text-sidebar-foreground/75 hover:bg-sidebar-accent/50 hover:text-white',
                        )}
                      >
                        {/* Active rail: a bright gradient bar, the modern tell. */}
                        {active ? (
                          <span
                            aria-hidden
                            className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[image:var(--gradient-brand)]"
                          />
                        ) : null}
                        <Icon
                          className={cn(
                            'size-4 shrink-0 transition-colors',
                            active ? 'text-white' : 'text-sidebar-muted group-hover:text-white',
                          )}
                          aria-hidden
                        />
                        <span className={cn('truncate', collapsed && 'lg:hidden')}>
                          {item.label}
                        </span>
                        {count > 0 ? (
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                              collapsed &&
                                'lg:absolute lg:right-1 lg:top-0.5 lg:ml-0 lg:px-1 lg:py-0 lg:text-[9px] lg:leading-[14px]',
                              !collapsed && 'ml-auto',
                              urgent
                                ? 'bg-red-500/25 text-red-200 ring-1 ring-inset ring-red-400/30'
                                : 'bg-white/10 text-sidebar-foreground/90',
                            )}
                          >
                            {count > 99 ? '99+' : count}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className={cn('relative p-3', collapsed && 'lg:px-2')}>
          <div
            className={cn(
              'rounded-xl border border-sidebar-border bg-white/[0.03]',
              collapsed ? 'lg:flex lg:justify-center lg:p-2.5' : 'p-3.5',
            )}
          >
            <p
              className={cn(
                'flex items-center gap-1.5 text-[11px] font-semibold text-primary/90',
                collapsed && 'lg:justify-center',
              )}
              title={
                collapsed
                  ? 'Novum Triage — Clinical Decision Support'
                  : undefined
              }
            >
              <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
              <span className={cn(collapsed && 'lg:hidden')}>Novum Triage</span>
            </p>
            <p
              className={cn(
                'mt-1.5 text-[10px] leading-relaxed text-sidebar-muted',
                collapsed && 'lg:hidden',
              )}
            >
              Clinical decision support &amp; priority routing. Supporting qualified healthcare professionals.
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}

export function Topbar({ user }: { user: ShellUser }) {
  const router = useRouter();
  const { toast } = useToast();
  const [switching, setSwitching] = React.useState(false);

  async function switchRole(role: RoleKey) {
    setSwitching(true);
    try {
      const response = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        throw new Error(payload?.error?.message ?? 'Could not switch demo role.');
      }
      toast({ title: `Switched to ${ROLE_LABELS[role]}`, tone: 'success' });
      router.refresh();
      router.push('/dashboard');
    } catch (error) {
      toast({
        title: 'Demo role switch failed',
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setSwitching(false);
    }
  }

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  return (
    <header className="glass sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold tracking-[-0.01em]">
          {ROLE_LABELS[user.roleKey]}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {user.facilityName ?? 'All facilities'}
        </p>
      </div>

      <div className="flex items-center gap-2.5">
        {user.capabilities.includes('case:create') ? (
          <Link
            href="/cases/new?mode=voice"
            className="hidden items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary transition-all hover:bg-primary/20 hover:border-primary/60 sm:inline-flex shadow-sm"
            title="Start AI Voice Triage Intake"
          >
            <Mic className="size-3.5 text-primary" aria-hidden />
            <span>Voice Intake</span>
          </Link>
        ) : null}

        <ThemeToggle className="hidden sm:inline-flex" />

        {user.isDemoUser ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={switching}
                className="hidden items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-secondary hover:text-foreground sm:inline-flex"
              >
                <RefreshCw className={cn('size-3.5', switching && 'animate-spin')} aria-hidden />
                Switch Role
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>
                <span className="flex items-center gap-1.5">
                  <UserRound className="size-3" aria-hidden />
                  Switch Active Role
                </span>
              </DropdownMenuLabel>
              {DEMO_ROLES.map((entry) => (
                <DropdownMenuItem
                  key={entry.role}
                  onSelect={() => switchRole(entry.role)}
                  disabled={entry.role === user.roleKey}
                >
                  <UserRound className="size-3.5" aria-hidden />
                  {ROLE_LABELS[entry.role]}
                  {entry.role === user.roleKey ? (
                    <span className="ml-auto text-[10px] text-muted-foreground">current</span>
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 transition-colors hover:bg-secondary"
              aria-label="Account menu"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-[image:var(--gradient-brand)] text-xs font-semibold text-white shadow-sm">
                {initials(user.fullName)}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block max-w-36 truncate text-xs font-medium">{user.fullName}</span>
                <span className="block max-w-36 truncate text-[10px] text-muted-foreground">
                  {user.designation ?? user.email}
                </span>
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>{user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push('/profile')}>
              <UserRound className="size-3.5" aria-hidden />
              Profile
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => router.push('/notifications')}>
              Notifications
            </DropdownMenuItem>
            {user.roleKey === ROLES.SYSTEM_ADMIN ? (
              <DropdownMenuItem onSelect={() => router.push('/settings')}>
                System settings
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={signOut} className="text-destructive">
              <LogOut className="size-3.5" aria-hidden />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

/**
 * Persistent reminder that this is a triage-support prototype. Kept as a slim,
 * legible strip: it must be readable without competing with clinical content
 * for attention.
 */
export function DisclaimerBar() {
  return (
    <div className="flex items-center justify-center gap-2 border-b border-primary/20 bg-primary/5 px-4 py-2 text-center text-[11px] leading-relaxed text-foreground/80 dark:border-primary/25 dark:bg-primary/10">
      <ShieldAlert className="size-3.5 shrink-0 text-primary" aria-hidden />
      <span>
        <strong className="font-semibold text-foreground">
          Clinical Decision Support System.
        </strong>{' '}
        Assisting healthcare teams with patient queue prioritization and intake triage.
      </span>
    </div>
  );
}
