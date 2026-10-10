import { Bot, Database, History, ListChecks, ShieldAlert } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import { parseJson } from '@/lib/json';
import { isDemoModeEnabled } from '@/lib/demo';
import { getMistralStatus } from '@/services/mistralService';
import { Panel } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatCard, SectionHeading } from '@/components/ui/stat-card';
import { SettingsEditor } from '@/components/admin/settings-editor';
import { NotPermitted } from '@/components/dashboard/shared';
import { formatDateTime } from '@/lib/utils';
import { TRIAGE_RULES } from '@/lib/triageRules';

export const metadata = { title: 'System settings' };

/**
 * SYSTEM SETTINGS
 * ---------------
 * The catalogue below is the contract this page renders: key, shipped default,
 * label, description and category. A stored `Setting` row overrides the default
 * value, and the page shows which keys have been overridden and by whom.
 *
 * Two things are deliberately NOT here: the Mistral API key (the page reports
 * only whether it is configured) and any way to edit the audit log.
 */

const DEFAULT_VALUES: Record<string, unknown> = {
  'triage.rulesDisabled': [] as string[],
  'triage.autoUrgentNotification': true,
  'retention.days': 90,
  'ai.enabled': true,
  'language.supported': ['en', 'hi', 'or', 'bn'] as string[],
  'security.sessionHours': 8,
};

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  if (!user.capabilities.includes('settings:manage')) {
    return <NotPermitted capability="settings:manage" />;
  }

  const [rows, demoAccountCount, demoUsers] = await Promise.all([
    prisma.setting.findMany({
      orderBy: { key: 'asc' },
      include: { updatedBy: { select: { fullName: true } } },
    }),
    prisma.user.count({ where: { isDemoUser: true } }),
    prisma.user.findMany({ where: { isDemoUser: true }, select: { fullName: true }, orderBy: { fullName: 'asc' } }),
  ]);

  const storedByKey = new Map(rows.map((row) => [row.key, row]));

  const settings: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(DEFAULT_VALUES)) {
    const row = storedByKey.get(key);
    settings[key] = row ? parseJson<unknown>(row.valueJson, fallback) : fallback;
  }
  // Any stored key outside the catalogue is still surfaced, so nothing the server
  // holds is hidden from the administrator.
  for (const row of rows) {
    if (row.key in DEFAULT_VALUES) continue;
    settings[row.key] = parseJson<unknown>(row.valueJson, null);
  }

  const mistralStatus = getMistralStatus();
  const demoMode = isDemoModeEnabled();
  const disabledRules = Array.isArray(settings['triage.rulesDisabled'])
    ? (settings['triage.rulesDisabled'] as unknown[]).length
    : 0;

  return (
    <div className="space-y-5">
      <SectionHeading
        eyebrow="Administration"
        title="System settings"
        description={`AI assistance, triage rules, languages, retention, sessions and demo mode. Signed in as ${user.fullName}.`}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="AI assistance"
          value={settings['ai.enabled'] === false ? 'Off' : 'On'}
          hint={mistralStatus.configured ? 'API key configured server-side' : 'API key not configured'}
          icon={<Bot />}
          tone={settings['ai.enabled'] === false ? 'warning' : 'routine'}
        />
        <StatCard
          label="Warning-sign rules"
          value={disabledRules > 0 ? `${disabledRules} off` : 'All active'}
          hint={`${TRIAGE_RULES.length} rules in the deterministic engine`}
          icon={<ListChecks />}
          tone={disabledRules > 0 ? 'warning' : 'routine'}
        />
        <StatCard
          label="Retention"
          value={`${settings['retention.days'] ?? '—'} days`}
          hint="Minimal retention intent"
          icon={<Database />}
          tone="neutral"
        />
        <StatCard
          label="Demo mode"
          value={demoMode ? 'Enabled' : 'Disabled'}
          hint={demoMode ? 'Must be off in production' : 'Correct for a real deployment'}
          icon={<ShieldAlert />}
          tone={demoMode ? 'urgent' : 'routine'}
        />
      </div>

      <SettingsEditor
        // Remount the editor whenever the stored settings change, so its local
        // draft always starts from the values the server just returned.
        key={JSON.stringify(settings)}
        settings={settings}
        mistralStatus={mistralStatus}
        demoMode={demoMode}
        demoAccountCount={demoAccountCount}
        demoUserNames={demoUsers.map((entry) => entry.fullName)}
      />

      <Panel
        title="Stored overrides"
        hint="Only settings that have been saved at least once are listed. Everything else is running on its shipped default."
        icon={<History />}
        tone="muted"
        bodyClassName="p-0"
      >
        {rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs leading-relaxed text-muted-foreground">
            No setting has been changed yet — the platform is running entirely on its shipped defaults.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-3 text-xs"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-foreground">{row.key}</span>
                  <Badge tone={row.key in DEFAULT_VALUES ? 'neutral' : 'warning'}>
                    {row.key in DEFAULT_VALUES ? row.category : 'Not in the catalogue'}
                  </Badge>
                </span>
                <span className="text-muted-foreground">
                  {row.updatedBy?.fullName ? `${row.updatedBy.fullName} · ` : ''}
                  {formatDateTime(row.updatedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <p className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
        Settings changes are audited with both the previous and the new value, so a reviewer can see what
        was changed and when. Nothing on this page can alter or delete an audit entry.
      </p>
    </div>
  );
}
