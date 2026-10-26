import { ROLES, type RoleKey } from '@/lib/constants';
import type { Capability } from '@/lib/permissions';

/**
 * ROLE-BASED NAVIGATION — PLAIN DATA ONLY
 * ---------------------------------------
 * This module is imported by BOTH a Server Component (to compute which items a
 * role may see) and a Client Component (to render the sidebar). It therefore
 * contains data only: no React elements, no icon components, no functions.
 *
 * Icons are referenced by string key and resolved in the client via
 * `nav-icons.ts`. Passing an icon component across the boundary would throw
 * "Functions cannot be passed directly to Client Components", which takes down
 * every page in the shell.
 *
 * Each item declares the capability it needs, so changing a role's permissions
 * in the admin screen immediately changes what that role sees. Hiding a link is
 * presentation only — the API enforces the same capabilities independently.
 */

export interface NavItem {
  label: string;
  href: string;
  /** Key resolved to a lucide icon by `navIcon()` in the client component. */
  iconKey: string;
  /** Any one of these capabilities grants visibility. Empty/absent = always. */
  requires?: Capability[];
  /** Exact match for the active state (needed for /cases vs /cases/new). */
  exact?: boolean;
  badgeKey?: 'urgent' | 'assigned' | 'followUps' | 'notifications';
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

const DASHBOARD: NavItem = {
  label: 'Dashboard',
  href: '/dashboard',
  iconKey: 'dashboard',
  exact: true,
};

/**
 * Self-service account page. No capability requirement: every staff member can
 * always see and edit their own profile, so the item is appended to every
 * staff role's sidebar by `navForRole` rather than declared per role.
 */
const PROFILE: NavItem = {
  label: 'Profile',
  href: '/profile',
  iconKey: 'userCog',
  exact: true,
};

export const NAV_BY_ROLE: Record<RoleKey, NavSection[]> = {
  [ROLES.HEALTH_WORKER]: [
    {
      title: 'Triage',
      items: [
        DASHBOARD,
        { label: 'New Case', href: '/cases/new', iconKey: 'plus', requires: ['case:create'], exact: true },
        { label: 'Voice Intake', href: '/cases/new?mode=voice', iconKey: 'mic', requires: ['case:create'] },
        {
          label: 'Triage Queue',
          href: '/cases',
          iconKey: 'clipboard',
          requires: ['case:read:facility'],
        },
        { label: 'Emergency Dept', href: '/emergency', iconKey: 'activity', badgeKey: 'urgent' },
      ],
    },
    {
      title: 'Follow-through',
      items: [
        { label: 'Patients', href: '/patients', iconKey: 'users', requires: ['case:read:facility'] },
        { label: 'Reports', href: '/reports', iconKey: 'file', requires: ['case:read:facility'] },
        { label: 'Follow-ups', href: '/follow-ups', iconKey: 'checklist', badgeKey: 'followUps' },
        { label: 'Referrals', href: '/referrals', iconKey: 'folder' },
        { label: 'Notifications', href: '/notifications', iconKey: 'bell', badgeKey: 'notifications' },
      ],
    },
  ],

  [ROLES.NURSE]: [
    {
      title: 'Review',
      items: [
        DASHBOARD,
        { label: 'Assigned Cases', href: '/cases/assigned', iconKey: 'checklist', badgeKey: 'assigned' },
        {
          label: 'Review Queue',
          href: '/cases',
          iconKey: 'clipboard',
          requires: ['case:read:facility'],
        },
        { label: 'Emergency Dept', href: '/emergency', iconKey: 'activity', badgeKey: 'urgent' },
      ],
    },
    {
      title: 'Follow-through',
      items: [
        { label: 'Follow-ups', href: '/follow-ups', iconKey: 'checklist', badgeKey: 'followUps' },
        { label: 'Reports', href: '/reports', iconKey: 'file', requires: ['case:read:facility'] },
        { label: 'Notifications', href: '/notifications', iconKey: 'bell', badgeKey: 'notifications' },
      ],
    },
  ],

  [ROLES.DOCTOR]: [
    {
      title: 'Review',
      items: [
        DASHBOARD,
        {
          label: 'Review Queue',
          href: '/cases',
          iconKey: 'clipboard',
          requires: ['case:read:facility'],
        },
        { label: 'Assigned Cases', href: '/cases/assigned', iconKey: 'checklist', badgeKey: 'assigned' },
        { label: 'Emergency Dept', href: '/emergency', iconKey: 'activity', badgeKey: 'urgent' },
      ],
    },
    {
      title: 'Decisions',
      items: [
        { label: 'Referrals', href: '/referrals', iconKey: 'folder' },
        { label: 'Follow-ups', href: '/follow-ups', iconKey: 'checklist', badgeKey: 'followUps' },
        { label: 'Reports', href: '/reports', iconKey: 'file', requires: ['case:read:facility'] },
        { label: 'Notifications', href: '/notifications', iconKey: 'bell', badgeKey: 'notifications' },
      ],
    },
  ],

  [ROLES.MEDICAL_OFFICER]: [
    {
      title: 'Oversight',
      items: [
        DASHBOARD,
        { label: 'Facility Overview', href: '/facility', iconKey: 'building' },
        { label: 'Cases', href: '/cases', iconKey: 'clipboard', requires: ['case:read:all'] },
        { label: 'Emergency Dept', href: '/emergency', iconKey: 'activity', badgeKey: 'urgent' },
      ],
    },
    {
      title: 'Monitoring',
      items: [
        { label: 'Referrals', href: '/referrals', iconKey: 'folder' },
        { label: 'Follow-ups', href: '/follow-ups', iconKey: 'checklist', badgeKey: 'followUps' },
        { label: 'Analytics', href: '/analytics', iconKey: 'analytics', requires: ['analytics:read'] },
        { label: 'Audit Logs', href: '/audit-logs', iconKey: 'audit', requires: ['audit:read'] },
      ],
    },
  ],

  [ROLES.SYSTEM_ADMIN]: [
    {
      title: 'Administration',
      items: [
        DASHBOARD,
        { label: 'Users', href: '/users', iconKey: 'userCog', requires: ['user:manage'] },
        { label: 'Facilities', href: '/facilities', iconKey: 'building', requires: ['facility:manage'] },
        { label: 'Cases', href: '/cases', iconKey: 'clipboard', requires: ['case:read:all'] },
      ],
    },
    {
      title: 'Governance',
      items: [
        { label: 'Permissions', href: '/permissions', iconKey: 'shield', requires: ['role:manage'] },
        { label: 'Audit Logs', href: '/audit-logs', iconKey: 'audit', requires: ['audit:read'] },
        {
          label: 'System Settings',
          href: '/settings',
          iconKey: 'settings',
          requires: ['settings:manage'],
        },
      ],
    },
  ],

  // Patients have no accounts, portal or navigation since the 2026-10-09
  // workflow change — a health worker opens every case and a nurse approves
  // it. The role stays in the data model for historical rows only.
  [ROLES.PATIENT]: [],
};

export function navForRole(role: RoleKey, capabilities: readonly string[]): NavSection[] {
  const sections = NAV_BY_ROLE[role] ?? [];
  const visible = sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) => !item.requires?.length || item.requires.some((cap) => capabilities.includes(cap)),
      ),
    }))
    .filter((section) => section.items.length > 0);

  // Patients use the portal (which has its own profile link), so the shared
  // account section is staff-only.
  if (role !== ROLES.PATIENT) {
    visible.push({ title: 'Account', items: [PROFILE] });
  }
  return visible;
}
