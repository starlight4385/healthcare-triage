import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  FileText,
  FolderOpen,
  LayoutDashboard,
  ListChecks,
  Mic,
  PlusCircle,
  ScrollText,
  Settings,
  ShieldCheck,
  Stethoscope,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { RoleKey } from '@/lib/constants';

/**
 * Icon resolution for the sidebar.
 *
 * The nav configuration is deliberately plain data (strings and arrays only),
 * because the sidebar is a Client Component: React cannot serialise a function
 * across the server/client boundary, so an `icon: LucideIcon` field on a nav
 * item crashes every page that renders the shell.
 *
 * Instead the config carries an `iconKey` string and this client-side module —
 * imported directly by the Client Component — maps that key to the real icon,
 * so icons stay entirely inside the client bundle.
 */

export const NAV_ICONS: Record<string, LucideIcon> = {
  activity: Activity,
  alert: AlertTriangle,
  analytics: BarChart3,
  bell: Bell,
  building: Building2,
  clipboard: ClipboardList,
  file: FileText,
  folder: FolderOpen,
  dashboard: LayoutDashboard,
  checklist: ListChecks,
  plus: PlusCircle,
  mic: Mic,
  audit: ScrollText,
  settings: Settings,
  shield: ShieldCheck,
  stethoscope: Stethoscope,
  userCog: UserCog,
  users: Users,
};

export function navIcon(iconKey: string): LucideIcon {
  return NAV_ICONS[iconKey] ?? NAV_ICONS.clipboard;
}

/** Role icon key for the topbar and demo switcher. */
export const ROLE_ICON_KEY: Record<RoleKey, string> = {
  PATIENT: 'users',
  HEALTH_WORKER: 'stethoscope',
  NURSE: 'activity',
  DOCTOR: 'stethoscope',
  MEDICAL_OFFICER: 'building',
  SYSTEM_ADMIN: 'settings',
};
