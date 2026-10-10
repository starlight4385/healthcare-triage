import 'server-only';
import { prisma } from '@/lib/prisma';
import { requireCapability } from '@/lib/auth';
import { recordAudit } from '@/lib/audit';
import { AUDIT_ACTIONS, LANGUAGE_CODES } from '@/lib/constants';
import { TRIAGE_RULES } from '@/lib/triageRules';
import { parseJson, stringifyJson } from '@/lib/json';
import { settingsSchema } from '@/lib/validation';
import { badRequest, getClientIp, getUserAgent, ok, withApi } from '@/lib/api';

/**
 * GET   /api/settings   — every setting, merged over the built-in defaults.
 * PATCH /api/settings   — upsert one or more settings.
 *
 * WHY THERE IS A DEFAULT CATALOGUE HERE
 * The settings page must be able to render before anything has ever been saved,
 * and it must not hardcode a list of keys that drifts from the server. So the
 * catalogue below is the contract: key, default value, human label, description
 * and the category group the UI shows it under. A saved Setting row overrides
 * the default value (and may refine the label/description), and
 * `isDefault` tells the UI whether the stored value is still the shipped one.
 *
 * The stored value is JSON, parsed through `parseJson` so a malformed row
 * degrades to its default instead of breaking the page.
 */

export type SettingCategory = 'GENERAL' | 'AI' | 'SECURITY' | 'LANGUAGE' | 'RETENTION' | 'TRIAGE';

interface SettingDefinition {
  key: string;
  value: unknown;
  label: string;
  description: string;
  category: SettingCategory;
}

/** The shipped defaults. Adding a key here makes it appear in the UI. */
export const DEFAULT_SETTINGS: SettingDefinition[] = [
  {
    key: 'triage.rulesDisabled',
    value: [] as string[],
    label: 'Disabled warning-sign rules',
    description:
      'Rule ids from the deterministic warning-sign engine that are switched off. Disabling a rule makes triage LESS cautious — the audit log records every change.',
    category: 'TRIAGE',
  },
  {
    key: 'triage.autoUrgentNotification',
    value: true,
    label: 'Notify on urgent cases',
    description:
      'Send an immediate notification to doctors and the medical officer when the rule engine classifies a case as urgent.',
    category: 'TRIAGE',
  },
  {
    key: 'retention.days',
    value: 90,
    label: 'Data retention (days)',
    description:
      'How long case records and uploaded documents are kept before the retention job may remove them. Clinical history is never deleted while a case is open.',
    category: 'RETENTION',
  },
  {
    key: 'ai.enabled',
    value: true,
    label: 'AI assistance enabled',
    description:
      'Allow AI-assisted features (OCR, structuring, translation, draft referrals). When off, every screen continues to work with manual review.',
    category: 'AI',
  },
  {
    key: 'language.supported',
    value: ['en', 'hi', 'or', 'bn'] as string[],
    label: 'Supported languages',
    description:
      'Languages offered in the patient interface and for translation. Patient input is always kept in its original language.',
    category: 'LANGUAGE',
  },
  {
    key: 'security.sessionHours',
    value: 8,
    label: 'Session length (hours)',
    description:
      'How long a signed-in session lasts before the user must sign in again. Shorter is safer on shared clinic workstations.',
    category: 'SECURITY',
  },
];

/** Rule catalogue for the `triage.rulesDisabled` picker. */
function ruleCatalogue() {
  return TRIAGE_RULES.map((rule) => ({
    id: rule.id,
    code: rule.code,
    label: rule.label,
    description: rule.detail,
    severity: rule.severity,
    forcesCategory: rule.forcesCategory,
    configurable: rule.configurable,
    defaultEnabled: rule.defaultEnabled,
  }));
}

async function mergedSettings() {
  const rows = await prisma.setting.findMany({ orderBy: { key: 'asc' } });
  const stored = new Map(rows.map((row) => [row.key, row]));

  const merged = DEFAULT_SETTINGS.map((definition) => {
    const row = stored.get(definition.key);
    if (!row) return { ...definition, isDefault: true, updatedAt: null, updatedById: null };
    const parsed = parseJson<unknown>(row.valueJson, definition.value);
    return {
      key: definition.key,
      value: parsed === null ? definition.value : parsed,
      label: row.label ?? definition.label,
      description: row.description ?? definition.description,
      category: (row.category as SettingCategory) ?? definition.category,
      isDefault: false,
      updatedAt: row.updatedAt,
      updatedById: row.updatedById,
    };
  });

  // Any stored key that is not in the catalogue (for example a setting added by
  // a newer build) is still returned, so nothing the server holds is hidden.
  for (const row of rows) {
    if (DEFAULT_SETTINGS.some((definition) => definition.key === row.key)) continue;
    merged.push({
      key: row.key,
      value: parseJson<unknown>(row.valueJson, null),
      label: row.label ?? row.key,
      description: row.description ?? '',
      category: (row.category as SettingCategory) ?? 'GENERAL',
      isDefault: false,
      updatedAt: row.updatedAt,
      updatedById: row.updatedById,
    });
  }

  return merged;
}

export const GET = withApi(async () => {
  await requireCapability('settings:manage');

  const settings = await mergedSettings();
  return ok({
    settings,
    definitions: DEFAULT_SETTINGS,
    categories: ['GENERAL', 'TRIAGE', 'AI', 'LANGUAGE', 'RETENTION', 'SECURITY'],
    // Rendering the rule picker needs the rule ids and labels.
    ruleCatalogue: ruleCatalogue(),
    supportedLanguageCodes: LANGUAGE_CODES,
  });
});

export const PATCH = withApi(async (request: Request) => {
  const actor = await requireCapability('settings:manage');

  const raw = await request.json().catch(() => null);
  if (!raw || typeof raw !== 'object') {
    throw badRequest('Request body must be valid JSON.');
  }
  const body = settingsSchema.parse(raw);

  const keys = body.settings.map((setting) => setting.key);
  const duplicates = keys.filter((key, index) => keys.indexOf(key) !== index);
  if (duplicates.length > 0) {
    throw badRequest(`Duplicate setting key${duplicates.length === 1 ? '' : 's'}: ${Array.from(new Set(duplicates)).join(', ')}`);
  }

  const existingRows = await prisma.setting.findMany({ where: { key: { in: keys } } });
  const existingByKey = new Map(existingRows.map((row) => [row.key, row]));

  const previousValue: Record<string, unknown> = {};
  const newValue: Record<string, unknown> = {};

  for (const setting of body.settings) {
    const existing = existingByKey.get(setting.key);
    previousValue[setting.key] = existing
      ? parseJson<unknown>(existing.valueJson, null)
      : (DEFAULT_SETTINGS.find((definition) => definition.key === setting.key)?.value ?? null);
    newValue[setting.key] = setting.value;

    await prisma.setting.upsert({
      where: { key: setting.key },
      create: {
        key: setting.key,
        valueJson: stringifyJson(setting.value),
        category: setting.category,
        label: setting.label ?? null,
        description: setting.description ?? null,
        updatedById: actor.id,
      },
      update: {
        valueJson: stringifyJson(setting.value),
        category: setting.category,
        label: setting.label ?? null,
        description: setting.description ?? null,
        updatedById: actor.id,
      },
    });
  }

  await recordAudit({
    actor: { id: actor.id, name: actor.fullName, role: actor.roleKey },
    action: AUDIT_ACTIONS.SETTINGS_UPDATED,
    entityType: 'Setting',
    entityId: keys.join(','),
    summary: `${actor.fullName} updated system settings (${keys.join(', ')})`,
    previousValue,
    newValue,
    metadata: { keys, count: keys.length },
    ipAddress: getClientIp(request),
    userAgent: getUserAgent(request),
  });

  return ok({ settings: await mergedSettings(), updated: keys });
});

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
