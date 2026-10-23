import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FileQuestion, ShieldAlert } from 'lucide-react';

import { prisma } from '@/lib/prisma';
import { canAccessCase, getCurrentUser } from '@/lib/auth';
import { getCaseDetail } from '@/server/queries';
import { parseJson, parseJsonArray, parseJsonObject } from '@/lib/json';
import { isMistralConfigured } from '@/services/mistralService';
import { REVIEW_STAGE_ORDER } from '@/lib/permissions';
import { Panel } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { CaseHeader } from '@/components/case/case-header';
import { CaseTabs } from '@/components/case/case-tabs';
import { UrgencyPanel } from '@/components/case/urgency-panel';
import { ActionPanel } from '@/components/case/action-panel';
import type { CaseViewer, FacilityOption, StaffOption } from '@/components/case/use-case-action';
import type { SummaryView } from '@/components/case/ai-summary-panel';
import type { AssessmentView } from '@/components/case/ai-explanation-panel';
import type { AuditRowView } from '@/components/case/audit-panel';

/**
 * /cases/[id] — THE CASE WORKSPACE
 * --------------------------------
 * A server component that does three things and then hands over to one client
 * shell:
 *
 *   1. AUTHORISES. The case is loaded, then `canAccessCase` decides whether this
 *      user may see it. A case from another facility renders a 403 panel — not a
 *      redirect, so the reviewer knows *why*. A missing case renders a not-found
 *      panel instead of crashing.
 *   2. PARSES. Every JSON string column the workspace needs (the AI summary's
 *      `contentJson`, the assessment's `matchedRulesJson`, the audit log's
 *      `previousValue`/`newValue`) is parsed here, so no client component ever
 *      receives a raw JSON string.
 *   3. SUPPLIES. The assignable staff at the case's facility and the active
 *      facilities (for the referral destination select) are queried directly and
 *      passed down as plain props.
 *
 * LAYOUT: the header is sticky. Below it the workspace is a single column on
 * phones — and the URGENCY PANEL + ACTION PANEL COME FIRST there, so a reviewer
 * on a phone never has to scroll past the whole record to act. On large screens
 * those panels sit in a sticky right rail beside the tabbed record.
 */

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await prisma.case.findUnique({
    where: { id },
    select: { caseCode: true },
  });
  return { title: record ? `${record.caseCode} · Case workspace` : 'Case not found' };
}

/**
 * Parse an audit `previousValue` / `newValue` column.
 *
 * These columns hold JSON for most rows, but a status change is stored as a
 * bare value (e.g. "NEW" rather than "{\"status\":\"NEW\"}"). Both shapes are
 * real records, so both must render: an object is shown field by field and a
 * bare value is shown under a single `value` key. Nothing is dropped.
 */
function parseAuditValue(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '{}' || trimmed === '[]') return null;

  const parsed = parseJson<unknown>(trimmed, undefined);
  if (parsed === undefined) return { value: trimmed }; // not JSON at all — keep the raw text
  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    return Object.keys(record).length > 0 ? record : null;
  }
  return { value: parsed };
}

function CaseNotFound() {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <Panel title="Case not found" tone="muted">
        <EmptyState
          icon={<FileQuestion className="size-6" />}
          title="That case does not exist"
          description="The case may have been removed, or the link may be incomplete. Nothing was changed by opening this page."
          action={
            <Link href="/cases" className="text-sm font-medium text-primary hover:underline">
              Back to the triage queue
            </Link>
          }
        />
      </Panel>
    </div>
  );
}

function CaseForbidden({ facilityName }: { facilityName: string | null }) {
  return (
    <div className="mx-auto max-w-2xl py-8">
      <Panel title="Not available to your account" tone="danger">
        <EmptyState
          icon={<ShieldAlert className="size-6" />}
          title="This case belongs to another facility"
          description={`Your account is scoped to ${
            facilityName ?? 'your facility'
          }, so this case cannot be opened. Access is decided on the server for every request — ask a medical officer or administrator if you need to see cases outside your facility.`}
          action={
            <Link href="/cases" className="text-sm font-medium text-primary hover:underline">
              Back to the triage queue
            </Link>
          }
        />
      </Panel>
    </div>
  );
}

export default async function CaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const caseRecord = await getCaseDetail(id);
  if (!caseRecord) return <CaseNotFound />;

  const allowed = canAccessCase(user, {
    facilityId: caseRecord.facilityId,
    patientUserId: caseRecord.patient.userId,
  });
  if (!allowed) return <CaseForbidden facilityName={user.facilityName} />;

  // ---------------------------------------------------------- server data --
  const [staff, facilities]: [StaffOption[], FacilityOption[]] = await Promise.all([
    prisma.user.findMany({
      where: {
        facilityId: caseRecord.facilityId,
        isActive: true,
        roleKey: { in: [...REVIEW_STAGE_ORDER] },
      },
      select: { id: true, fullName: true, roleKey: true, designation: true },
      orderBy: [{ roleKey: 'asc' }, { fullName: 'asc' }],
    }),
    prisma.facility.findMany({
      where: { isActive: true },
      select: { id: true, name: true, type: true, district: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  // ------------------------------------------- parse JSON before rendering --
  const rawSummary = caseRecord.summaries.find((entry) => entry.kind === 'CASE_SUMMARY') ?? null;
  let summary: SummaryView | null = null;
  if (rawSummary) {
    const content = parseJsonObject<Record<string, unknown>>(rawSummary.contentJson);
    const rawViolations = content.safetyViolations;
    const safetyViolations = Array.isArray(rawViolations)
      ? rawViolations
          .filter(
            (entry): entry is Record<string, unknown> =>
              Boolean(entry) && typeof entry === 'object',
          )
          .map((entry) => ({
            reason: typeof entry.reason === 'string' ? entry.reason : 'Filtered by the safety layer',
            excerpt: typeof entry.excerpt === 'string' ? entry.excerpt : '',
          }))
      : [];

    summary = {
      id: rawSummary.id,
      model: rawSummary.model,
      promptVersion: rawSummary.promptVersion,
      summaryText: rawSummary.summaryText,
      status: rawSummary.status,
      humanReviewed: rawSummary.humanReviewed,
      acceptedBy: rawSummary.acceptedBy,
      acceptedAt: rawSummary.acceptedAt,
      editedBy: rawSummary.editedBy,
      editedAt: rawSummary.editedAt,
      editedReason: rawSummary.editedReason,
      tokensUsed: rawSummary.tokensUsed,
      latencyMs: rawSummary.latencyMs,
      createdAt: rawSummary.createdAt,
      content,
      originalSummaryText:
        typeof content.originalSummaryText === 'string' ? content.originalSummaryText : null,
      safetyViolations,
    };
  }

  const assessments: AssessmentView[] = caseRecord.assessments.map((assessment) => ({
    id: assessment.id,
    category: assessment.category,
    priority: assessment.priority,
    method: assessment.method,
    rationale: assessment.rationale,
    previousCategory: assessment.previousCategory,
    isOverride: assessment.isOverride,
    isCurrent: assessment.isCurrent,
    createdAt: assessment.createdAt,
    assessedBy: assessment.assessedBy,
    matchedRules: parseJsonArray<AssessmentView['matchedRules'][number]>(
      assessment.matchedRulesJson,
    ),
  }));

  const auditRows: AuditRowView[] = caseRecord.auditLogs.map((log) => ({
    id: log.id,
    action: log.action,
    summary: log.summary,
    entityType: log.entityType,
    entityId: log.entityId,
    createdAt: log.createdAt,
    actorName: log.actor?.fullName ?? log.actorName,
    actorRole: log.actor?.roleKey ?? log.actorRole,
    previousValue: parseAuditValue(log.previousValue),
    newValue: parseAuditValue(log.newValue),
  }));

  const viewer: CaseViewer = {
    id: user.id,
    fullName: user.fullName,
    roleKey: user.roleKey,
    capabilities: user.capabilities,
    facilityId: user.facilityId,
    facilityName: user.facilityName,
  };

  const aiAvailable = isMistralConfigured();

  return (
    <>
      <CaseHeader caseRecord={caseRecord} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
        {/* ------------------------------------------------------- right rail --
            DOM order puts this block FIRST, so on a phone the urgency signals
            and the actions appear before the record. On large screens the order
            classes move it into the sticky right-hand column. */}
        <aside className="min-w-0 space-y-4 lg:sticky lg:top-36 lg:order-2">
          <UrgencyPanel caseRecord={caseRecord} viewer={viewer} />
          <ActionPanel caseRecord={caseRecord} viewer={viewer} staff={staff} />
        </aside>

        <div className="min-w-0 lg:order-1">
          <CaseTabs
            caseRecord={caseRecord}
            viewer={viewer}
            aiAvailable={aiAvailable}
            staff={staff}
            facilities={facilities}
            summary={summary}
            assessments={assessments}
            auditRows={auditRows}
          />
        </div>
      </div>
    </>
  );
}

export const dynamic = 'force-dynamic';
