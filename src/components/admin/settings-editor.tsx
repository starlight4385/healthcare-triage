'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Bot,
  Database,
  Globe2,
  KeyRound,
  Lock,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Switch } from '@/components/ui/input';
import { Panel } from '@/components/ui/card';
import { Alert } from '@/components/ui/feedback';
import { CategoryBadge } from '@/components/ui/domain-badges';
import { useToast } from '@/components/ui/toast';
import { TRIAGE_RULES } from '@/lib/triageRules';
import { AI_UNAVAILABLE_MESSAGE, LANGUAGES, LANGUAGE_CODES } from '@/lib/constants';
import { cn } from '@/lib/utils';
import { apiRequest } from '@/components/dashboard/api-client';

/**
 * SYSTEM SETTINGS
 * ---------------
 * Six sections, each backed by a key in the setting catalogue:
 *   ai.enabled · triage.rulesDisabled · triage.autoUrgentNotification
 *   language.supported · retention.days · security.sessionHours
 *
 * The AI section reports whether the Mistral key is configured and which models
 * are selected — and nothing else. The key itself is server-side only, is never
 * sent to the browser, and has no field on this screen to read it from.
 *
 * Disabling a warning-sign rule makes triage LESS cautious, so the rule list says
 * so plainly and every save is written to the audit log.
 */

type Category = 'GENERAL' | 'AI' | 'SECURITY' | 'LANGUAGE' | 'RETENTION' | 'TRIAGE';

interface SettingMeta {
  label: string;
  description: string;
  category: Category;
}

const META: Record<string, SettingMeta> = {
  'ai.enabled': {
    label: 'AI assistance enabled',
    description:
      'Allow AI-assisted features (OCR, structuring, translation, draft referrals). When off, every screen continues to work with manual review.',
    category: 'AI',
  },
  'triage.rulesDisabled': {
    label: 'Disabled warning-sign rules',
    description:
      'Rule ids from the deterministic warning-sign engine that are switched off. Disabling a rule makes triage LESS cautious — the audit log records every change.',
    category: 'TRIAGE',
  },
  'triage.autoUrgentNotification': {
    label: 'Notify on urgent cases',
    description:
      'Send an immediate notification to doctors and the medical officer when the rule engine classifies a case as urgent.',
    category: 'TRIAGE',
  },
  'language.supported': {
    label: 'Supported languages',
    description:
      'Languages offered in the patient interface and for translation. Patient input is always kept in its original language.',
    category: 'LANGUAGE',
  },
  'retention.days': {
    label: 'Data retention (days)',
    description:
      'How long case records and uploaded documents are kept before the retention job may remove them. Clinical history is never deleted while a case is open.',
    category: 'RETENTION',
  },
  'security.sessionHours': {
    label: 'Session length (hours)',
    description:
      'How long a signed-in session lasts before the user must sign in again. Shorter is safer on shared clinic workstations.',
    category: 'SECURITY',
  },
};

export interface MistralStatus {
  configured: boolean;
  chatModel: string;
  ocrModel: string;
  audioModel: string;
}

export interface SettingsEditorProps {
  settings: Record<string, unknown>;
  mistralStatus: MistralStatus;
  demoMode: boolean;
  demoAccountCount: number;
  demoUserNames: string[];
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asStringArray(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : fallback;
}

export function SettingsEditor({
  settings,
  mistralStatus,
  demoMode,
  demoAccountCount,
  demoUserNames,
}: SettingsEditorProps) {
  const router = useRouter();
  const { success, error } = useToast();

  const initial = React.useMemo(
    () => ({
      aiEnabled: asBool(settings['ai.enabled'], true),
      autoUrgentNotification: asBool(settings['triage.autoUrgentNotification'], true),
      disabledRuleIds: asStringArray(settings['triage.rulesDisabled'], []),
      supportedLanguages: asStringArray(settings['language.supported'], ['en', 'hi', 'or', 'bn']),
      retentionDays: asNumber(settings['retention.days'], 90),
      sessionHours: asNumber(settings['security.sessionHours'], 8),
    }),
    [settings],
  );

  // The draft below starts from the stored settings and is keyed on them by the
  // settings page, so fresh server data remounts the editor with the new values
  // instead of an effect copying them into state.
  const [state, setState] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const dirty =
    state.aiEnabled !== initial.aiEnabled ||
    state.autoUrgentNotification !== initial.autoUrgentNotification ||
    state.retentionDays !== initial.retentionDays ||
    state.sessionHours !== initial.sessionHours ||
    [...state.disabledRuleIds].sort().join(',') !== [...initial.disabledRuleIds].sort().join(',') ||
    [...state.supportedLanguages].sort().join(',') !== [...initial.supportedLanguages].sort().join(',');

  const configurableRules = TRIAGE_RULES.filter((rule) => rule.configurable);
  const disabledCount = state.disabledRuleIds.length;

  function toggleRule(ruleId: string, enabled: boolean) {
    setState((previous) => ({
      ...previous,
      disabledRuleIds: enabled
        ? previous.disabledRuleIds.filter((id) => id !== ruleId)
        : [...previous.disabledRuleIds, ruleId],
    }));
  }

  function toggleLanguage(code: string, enabled: boolean) {
    setState((previous) => ({
      ...previous,
      supportedLanguages: enabled
        ? LANGUAGE_CODES.filter(
            (candidate) => previous.supportedLanguages.includes(candidate) || candidate === code,
          )
        : previous.supportedLanguages.filter((candidate) => candidate !== code),
    }));
  }

  async function save() {
    setSaving(true);
    setFormError(null);

    if (!Number.isInteger(state.retentionDays) || state.retentionDays < 1 || state.retentionDays > 3650) {
      setFormError('Retention must be a whole number of days between 1 and 3650.');
      setSaving(false);
      return;
    }
    if (!Number.isInteger(state.sessionHours) || state.sessionHours < 1 || state.sessionHours > 72) {
      setFormError('Session length must be a whole number of hours between 1 and 72.');
      setSaving(false);
      return;
    }
    if (state.supportedLanguages.length === 0) {
      setFormError('At least one language must remain enabled, otherwise patients cannot describe a problem.');
      setSaving(false);
      return;
    }

    const payload = [
      { key: 'ai.enabled', value: state.aiEnabled },
      { key: 'triage.rulesDisabled', value: state.disabledRuleIds },
      { key: 'triage.autoUrgentNotification', value: state.autoUrgentNotification },
      { key: 'language.supported', value: state.supportedLanguages },
      { key: 'retention.days', value: state.retentionDays },
      { key: 'security.sessionHours', value: state.sessionHours },
    ].map((entry) => ({ ...entry, ...META[entry.key] }));

    const result = await apiRequest<{ updated: string[] }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ settings: payload }),
    });
    setSaving(false);

    if (!result.ok) {
      setFormError(result.message);
      error('Could not save the settings', result.message);
      return;
    }

    success(
      'Settings saved',
      `${result.data.updated.length} setting${result.data.updated.length === 1 ? '' : 's'} recorded. Every change is written to the audit log.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------------ AI -- */}
      <Panel
        title="AI assistance"
        hint="Whether AI-assisted features are offered, and which models are configured."
        icon={<Bot />}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-card-border bg-muted/40 p-3.5">
            <div className="min-w-0">
              <p className="text-[0.8125rem] font-medium">AI-assisted features enabled</p>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                When this is off, every screen still works: reviewers read the original patient information
                and work manually. Nothing is ever invented to fill a gap.
              </p>
            </div>
            <Switch
              checked={state.aiEnabled}
              onChange={(event) => setState((previous) => ({ ...previous, aiEnabled: event.target.checked }))}
              aria-label="AI-assisted features enabled"
            />
          </div>

          <div className="rounded-lg border border-card-border bg-card p-4 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Mistral configuration
              </p>
              <Badge tone={mistralStatus.configured ? 'routine' : 'warning'} dot>
                {mistralStatus.configured ? 'Configured' : 'Not configured'}
              </Badge>
            </div>
            <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                <dt className="text-muted-foreground">Structuring / summary model</dt>
                <dd className="mt-1 font-mono text-[11px] text-foreground">{mistralStatus.chatModel}</dd>
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                <dt className="text-muted-foreground">Document reading model</dt>
                <dd className="mt-1 font-mono text-[11px] text-foreground">{mistralStatus.ocrModel}</dd>
              </div>
              <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                <dt className="text-muted-foreground">Speech-to-text model</dt>
                <dd className="mt-1 font-mono text-[11px] text-foreground">{mistralStatus.audioModel}</dd>
              </div>
            </dl>
            <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
              <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              The API key is server-side only. It is read from the server environment, never sent to the
              browser, and this screen reports only whether it is present — there is no field here that
              can reveal or change it, and no key value is ever rendered into this page.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              When the service cannot be reached, the exact message shown to staff is:{' '}
              <span className="font-medium text-foreground">“{AI_UNAVAILABLE_MESSAGE}”</span>
            </p>
          </div>
        </div>
      </Panel>

      {/* -------------------------------------------------------- triage -- */}
      <Panel
        title="Triage warning-sign rules"
        hint="The deterministic safety layer decides urgency. These rules are its configuration."
        icon={<SlidersHorizontal />}
        action={
          <Badge tone={disabledCount > 0 ? 'warning' : 'routine'} dot>
            {disabledCount > 0
              ? `${disabledCount} rule${disabledCount === 1 ? '' : 's'} disabled — triage is less cautious`
              : 'All configurable rules active'}
          </Badge>
        }
      >
        <div className="space-y-4">
          <Alert tone="warning" title="Disabling a rule makes triage less cautious">
            The rule engine is the layer that decides whether a case carries an urgency signal; the
            language model can never lower a category it raised. Switch a rule off only when its wording
            does not fit this population, and record why — every change here is written to the audit log
            with the exact list that changed.
          </Alert>

          <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-card-border bg-muted/40 p-3.5">
            <div className="min-w-0">
              <p className="text-[0.8125rem] font-medium">
                Notify doctors and the medical officer when a case is urgent
              </p>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                An urgent classification raises a notification immediately, so it is not waiting for
                someone to open a queue.
              </p>
            </div>
            <Switch
              checked={state.autoUrgentNotification}
              onChange={(event) =>
                setState((previous) => ({ ...previous, autoUrgentNotification: event.target.checked }))
              }
              aria-label="Notify doctors and the medical officer when a case is urgent"
            />
          </div>

          <div className="space-y-2">
            {configurableRules.map((rule) => {
              const enabled = !state.disabledRuleIds.includes(rule.id);
              return (
                <div
                  key={rule.id}
                  className={cn(
                    'flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3.5 transition-colors',
                    enabled ? 'border-card-border bg-card' : 'border-amber-300 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/[0.08]',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{rule.label}</p>
                      <CategoryBadge category={rule.forcesCategory} />
                      <Badge
                        tone={
                          rule.severity === 'CRITICAL'
                            ? 'critical'
                            : rule.severity === 'HIGH'
                              ? 'urgent'
                              : 'warning'
                        }
                      >
                        {rule.severity.toLowerCase()}
                      </Badge>
                      {!enabled ? <Badge tone="warning">Disabled</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{rule.detail}</p>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                      {rule.id} · {rule.code}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {enabled ? 'Active' : 'Off'}
                    </span>
                    <Switch
                      checked={enabled}
                      onChange={(event) => toggleRule(rule.id, event.target.checked)}
                      aria-label={`${rule.label} is active`}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {TRIAGE_RULES.length - configurableRules.length} rule
            {TRIAGE_RULES.length - configurableRules.length === 1 ? ' is' : 's are'} not configurable and
            always run. The engine remains pure and offline: it produces the same result whether or not
            the AI service is reachable.
          </p>
        </div>
      </Panel>

      {/* ---------------------------------------------------- languages -- */}
      <Panel
        title="Languages"
        hint="Which languages patients and staff are offered."
        icon={<Globe2 />}
      >
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LANGUAGE_CODES.map((code) => {
            const language = LANGUAGES[code];
            const enabled = state.supportedLanguages.includes(code);
            return (
              <label
                key={code}
                className={cn(
                  'flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3 text-xs transition-colors',
                  enabled
                    ? 'border-[var(--ring)]/40 bg-primary-subtle/50'
                    : 'border-card-border bg-card hover:bg-secondary/60',
                )}
              >
                <span className="min-w-0">
                  <span className="block text-[0.8125rem] font-medium text-foreground">
                    {language.label}
                  </span>
                  <span className="mt-0.5 block text-muted-foreground">{language.native}</span>
                  <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground">{code}</span>
                </span>
                <Switch
                  checked={enabled}
                  onChange={(event) => toggleLanguage(code, event.target.checked)}
                  aria-label={`${language.label} is offered`}
                />
              </label>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          The original wording a patient used is preserved permanently and never replaced by a
          translation. Disabling a language only removes it from the choices offered; it does not touch
          existing cases.
        </p>
      </Panel>

      {/* ----------------------------------------- retention and sessions -- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Data retention" hint="How long records are kept." icon={<Database />}>
          <div className="space-y-3">
            <Field
              label="Retention period (days)"
              htmlFor="retention-days"
              hint="Between 1 and 3650 days."
            >
                <Input
                  id="retention-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={state.retentionDays}
                  onChange={(event) =>
                    setState((previous) => ({ ...previous, retentionDays: Number(event.target.value) }))
                  }
                />
            </Field>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              The intent is minimal retention: keep what is needed for the episode of care and for the
              audit trail, and nothing longer. Records attached to an open case are never removed by the
              retention job, and the audit log&apos;s own entries are append-only. Shortening this period
              makes the system less able to answer a later clinical question; lengthening it keeps
              identifiable data for longer than necessary.
            </p>
          </div>
        </Panel>

        <Panel title="Security" hint="Session handling for shared workstations." icon={<Lock />}>
          <div className="space-y-3">
            <Field
              label="Session length (hours)"
              htmlFor="session-hours"
              hint="Between 1 and 72 hours. Default is 8 hours — one clinic shift."
            >
              <Input
                id="session-hours"
                type="number"
                min={1}
                max={72}
                value={state.sessionHours}
                onChange={(event) =>
                  setState((previous) => ({ ...previous, sessionHours: Number(event.target.value) }))
                }
              />
            </Field>
            <ul className="space-y-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <li>
                Sessions are stateless tokens held in an httpOnly cookie, so no token is reachable from
                JavaScript.
              </li>
              <li>
                Permissions are re-read from the database on every request: disabling a user or changing a
                role takes effect immediately, not when the session expires.
              </li>
              <li>Shorter sessions are safer on a shared clinic workstation; longer ones reduce sign-in friction in the field.</li>
            </ul>
          </div>
        </Panel>
      </div>

      {/* ------------------------------------------------------ demo mode -- */}
      <Panel
        title="Demo mode"
        hint="Read-only summary. This state comes from the server environment, not from this screen."
        icon={<ShieldAlert />}
      >
        <div className="space-y-3">
          {demoMode ? (
            <Alert tone="danger" title="DEMO_MODE is enabled">
              In this mode anyone can sign in as a demonstration role without a password. That is
              acceptable for a prototype on a laptop and unacceptable in a real deployment.
              <span className="mt-1 block font-medium">
                Set DEMO_MODE to false (or remove the variable) and disable the demo accounts before any
                production use.
              </span>
            </Alert>
          ) : (
            <Alert tone="success" title="DEMO_MODE is disabled">
              One-click demo sign-in is switched off and the demo sign-in endpoint refuses to act. This is
              the correct setting for a real deployment.
            </Alert>
          )}

          <dl className="grid gap-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">DEMO_MODE</dt>
              <dd className="font-mono">{demoMode ? 'true' : 'false'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Demo accounts present</dt>
              <dd className="font-mono">{demoAccountCount}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Removable when live</dt>
              <dd className="font-mono">{demoAccountCount > 0 ? 'yes' : 'nothing to remove'}</dd>
            </div>
          </dl>

          {demoUserNames.length > 0 ? (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Demo accounts: {demoUserNames.join(', ')}. They are ordinary accounts flagged for
              demonstration, with the permissions of their role and no elevated powers — but they should
              still be disabled before real use.
            </p>
          ) : null}

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Every demo sign-in is written to the audit log, so a session created this way is
            distinguishable from a real one after the fact.
          </p>
        </div>
      </Panel>

      {/* ---------------------------------------------------------- save -- */}
      {formError ? (
        <Alert tone="danger" title="These settings were not saved">
          {formError}
        </Alert>
      ) : null}

      <div className="glass sticky bottom-0 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-card-border p-3 shadow-md">
        <p className="text-xs text-muted-foreground" role="status">
          {dirty
            ? 'Unsaved changes. Saving records the previous and new value of every key that changed.'
            : 'No unsaved changes.'}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setState(initial)} disabled={!dirty}>
            <RotateCcw className="size-3.5" />
            Discard
          </Button>
          <Button size="sm" onClick={save} loading={saving} disabled={!dirty}>
            <Save className="size-3.5" />
            Save settings
          </Button>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Settings are stored as JSON keyed by name, merged over the built-in defaults when read, so a
        setting that has never been saved still renders and still behaves predictably. If a stored value
        is malformed the default is used rather than breaking the page.
      </p>
    </div>
  );
}
