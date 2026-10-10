import * as React from 'react';
import {
  CASE_STATUS_META,
  REPORT_KINDS,
  SOURCE_LABELS,
  TONE_CLASSES,
  TRIAGE_CATEGORY_META,
  URGENCY_SEVERITY_TONE,
  type CaseStatus,
  type TriageCategory,
  type UrgencySeverity,
} from '@/lib/constants';
import { Badge } from './badge';
import { cn } from '@/lib/utils';
import { Bot, CheckCircle2, CircleUser, Clock, ShieldCheck, Sparkles } from 'lucide-react';

/**
 * Domain badges.
 *
 * These encode the two things a reviewer must never confuse:
 *   1. the workflow category (a routing bucket, NOT a diagnosis), and
 *   2. the provenance of a piece of information (who or what asserted it).
 */

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const meta = CASE_STATUS_META[status as CaseStatus];
  if (!meta) return <Badge className={className}>{status}</Badge>;
  return (
    <Badge tone={meta.tone} dot className={className}>
      {meta.label}
    </Badge>
  );
}

/**
 * Triage category chip. The tooltip/description is explicit that this is a
 * workflow priority, not a clinical finding.
 */
export function CategoryBadge({
  category,
  className,
  showDot = true,
  showColor = true,
}: {
  category: string;
  className?: string;
  showDot?: boolean;
  showColor?: boolean;
}) {
  const meta = TRIAGE_CATEGORY_META[category as TriageCategory];
  if (!meta) return <Badge className={className}>{category}</Badge>;
  return (
    <Badge
      tone={meta.tone}
      dot={showDot}
      className={cn('uppercase font-semibold tracking-wide inline-flex items-center gap-1.5', className)}
      title={`${meta.label} (${meta.color}): ${meta.description}`}
    >
      <span>{meta.label}</span>
      {showColor ? (
        <span className="text-[10px] font-medium opacity-80 lowercase">({meta.color})</span>
      ) : null}
    </Badge>
  );
}

export function SeverityBadge({
  severity,
  className,
}: {
  severity: string;
  className?: string;
}) {
  const tone = URGENCY_SEVERITY_TONE[severity as UrgencySeverity] ?? 'neutral';
  const label = severity.charAt(0) + severity.slice(1).toLowerCase();
  return (
    <Badge tone={tone} dot className={className}>
      {label}
    </Badge>
  );
}

/**
 * Provenance badge — states where a fact came from. AI-extracted values always
 * carry a "verify" prompt so they are never mistaken for confirmed findings.
 */
export function SourceBadge({ source, className }: { source: string; className?: string }) {
  const isAi = source === 'AI_EXTRACTION';
  const icon = isAi ? (
    <Bot className="size-3" aria-hidden />
  ) : source === 'PATIENT' ? (
    <CircleUser className="size-3" aria-hidden />
  ) : (
    <ShieldCheck className="size-3" aria-hidden />
  );

  return (
    <Badge
      tone={isAi ? 'referral' : source === 'PATIENT' ? 'neutral' : 'routine'}
      className={className}
      title={isAi ? 'Extracted by AI — a human must verify this before it is relied on.' : undefined}
    >
      {icon}
      {SOURCE_LABELS[source] ?? source}
    </Badge>
  );
}

/** Marks a value that a human has explicitly verified. */
export function VerifiedBadge({ className }: { className?: string }) {
  return (
    <Badge tone="routine" className={className} title="A reviewer verified this value">
      <CheckCircle2 className="size-3" aria-hidden />
      Verified
    </Badge>
  );
}

/** Marks a value that is still awaiting human verification. */
export function PendingVerifyBadge({ className }: { className?: string }) {
  return (
    <Badge tone="warning" className={className}>
      <Clock className="size-3" aria-hidden />
      Needs verification
    </Badge>
  );
}

export function AiGeneratedChip({ className, label = 'AI-assisted' }: { className?: string; label?: string }) {
  return (
    <Badge tone="referral" className={className}>
      <Sparkles className="size-3" aria-hidden />
      {label}
    </Badge>
  );
}

export function ReportKindBadge({ kind, className }: { kind: string; className?: string }) {
  const label = REPORT_KINDS[kind as keyof typeof REPORT_KINDS] ?? kind;
  return (
    <Badge variant="outline" className={className}>
      {label}
    </Badge>
  );
}

/**
 * Colour key for the workflow states, shown once per dashboard so the colour
 * system is learnable rather than something reviewers must memorise.
 */
export function CategoryLegend({ className }: { className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      {(Object.keys(TRIAGE_CATEGORY_META) as TriageCategory[]).map((key) => {
        const meta = TRIAGE_CATEGORY_META[key];
        return (
          <span
            key={key}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset',
              TONE_CLASSES[meta.tone].badge,
            )}
            title={meta.description}
          >
            <span className={cn('size-2 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/20', TONE_CLASSES[meta.tone].dot)} />
            <span className="font-semibold">{meta.label}</span>
            <span className="text-[10px] opacity-80 font-normal lowercase">({meta.color})</span>
          </span>
        );
      })}
    </div>
  );
}
