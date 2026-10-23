'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  PauseCircle,
  Printer,
  Sparkles,
  Stethoscope,
  UserRoundCheck,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CategoryBadge, StatusBadge } from '@/components/ui/domain-badges';
import {
  ROLE_LABELS,
  TONE_CLASSES,
  WORKFLOW_SEQUENCE,
  WORKFLOW_STATE_LABELS,
  languageLabel,
  type RoleKey,
  type WorkflowState,
} from '@/lib/constants';
import { sequenceIndex } from '@/lib/workflow';
import { cn, formatDateTime, formatDuration, initials } from '@/lib/utils';
import { resolveCaseTriageColor, type TriageColorInfo } from '@/lib/triageColor';
import type { CaseDetail } from '@/server/queries';

function StepNode({
  state,
  position,
  status,
  isLast,
  nextStatus,
}: {
  state: WorkflowState;
  position: number;
  status: 'done' | 'current' | 'upcoming';
  isLast: boolean;
  nextStatus: 'done' | 'current' | 'upcoming';
}) {
  const passed = status === 'done';

  return (
    <li className="flex min-w-[4.75rem] flex-1 flex-col items-center px-0.5">
      <div className="flex w-full items-center" aria-hidden>
        <span
          className={cn(
            'h-[2.5px] flex-1 rounded-full',
            position === 0
              ? 'opacity-0'
              : passed
                ? 'bg-[var(--success)]'
                : 'bg-border',
          )}
        />
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-all duration-200',
            passed && 'bg-[var(--success)] text-white shadow-xs',
            status === 'current' &&
              'bg-card text-primary ring-2 ring-[var(--ring)] shadow-[var(--shadow-glow)]',
            status === 'upcoming' && 'bg-muted text-muted-foreground ring-1 ring-inset ring-border',
          )}
        >
          {passed ? <Check className="size-3" aria-hidden /> : position + 1}
        </span>
        <span
          className={cn(
            'h-[2.5px] flex-1 rounded-full',
            isLast
              ? 'opacity-0'
              : nextStatus === 'upcoming'
                ? 'bg-border'
                : 'bg-[var(--success)]',
          )}
        />
      </div>

      <span
        title={WORKFLOW_STATE_LABELS[state]}
        aria-current={status === 'current' ? 'step' : undefined}
        className={cn(
          'mt-1.5 max-w-[6.5rem] text-center text-[10px] leading-tight',
          status === 'current' ? 'font-semibold text-foreground' : 'text-muted-foreground',
        )}
      >
        {WORKFLOW_STATE_LABELS[state]}
      </span>
    </li>
  );
}

export function CaseHeader({ caseRecord }: { caseRecord: CaseDetail }) {
  const state = caseRecord.workflowState as WorkflowState;
  const index = sequenceIndex(state);
  const parked = state === 'AWAITING_INFORMATION';
  const closed = state === 'CLOSED';
  const unacknowledged = caseRecord.urgencyFlags.filter((flag) => !flag.isAcknowledged).length;
  const submitted = caseRecord.submittedAt ?? caseRecord.createdAt;

  const [showFullRail, setShowFullRail] = React.useState(false);
  const [showColorPopover, setShowColorPopover] = React.useState(false);

  const [elapsed, setElapsed] = React.useState(() => formatDuration(submitted));
  React.useEffect(() => {
    const tick = () => setElapsed(formatDuration(submitted));
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [submitted]);

  const triageColorInfo: TriageColorInfo = resolveCaseTriageColor(caseRecord);

  const totalSteps = WORKFLOW_SEQUENCE.length;
  const currentStepNum = Math.min(index + 1, totalSteps);
  const progressPercent = Math.round((currentStepNum / totalSteps) * 100);

  const statusOf = (position: number): 'done' | 'current' | 'upcoming' => {
    if (closed || index > position) return 'done';
    if (!closed && index === position) return 'current';
    return 'upcoming';
  };

  return (
    <header className="sticky top-0 z-20 -mx-4 mb-5 border-b border-border/80 bg-background/90 px-4 py-3.5 backdrop-blur-md shadow-xs transition-all duration-200 lg:-mx-6 lg:px-6">
      {/* Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {/* Patient avatar */}
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/90 to-primary text-sm font-bold tracking-tight text-primary-foreground shadow-xs ring-1 ring-white/20"
          >
            {initials(caseRecord.patient.fullName)}
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-base font-bold tracking-tight text-foreground sm:text-lg">
                {caseRecord.caseCode}
              </h1>

              {/* Gemini Triage Color Hero Badge */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowColorPopover(!showColorPopover)}
                  className={cn(
                    'group inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset transition-all duration-150 hover:opacity-90 cursor-pointer shadow-xs',
                    triageColorInfo.badgeClass,
                  )}
                  title="Click to view Triage Acuity Assessment"
                >
                  <span className={cn('size-2 rounded-full', triageColorInfo.dotClass)} />
                  <Sparkles className="size-3 opacity-70" />
                  <span>{triageColorInfo.colorLabel}</span>
                  <Info className="size-3 opacity-50 transition-opacity group-hover:opacity-100" />
                </button>

                {/* Triage Color Rationale Popover */}
                {showColorPopover && (
                  <div className="absolute left-0 top-full z-30 mt-2 w-80 rounded-2xl border border-border bg-card p-4 shadow-xl ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center justify-between border-b border-border/60 pb-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <span className={cn('size-2.5 rounded-full', triageColorInfo.dotClass)} />
                        <span>Clinical Acuity Assessment</span>
                      </div>
                      <span className="text-[10px] uppercase font-bold text-muted-foreground">
                        Level {triageColorInfo.urgencyLevel}
                      </span>
                    </div>

                    <p className="mt-2.5 text-xs leading-relaxed text-foreground/90">
                      {triageColorInfo.rationale || 'Acuity level assigned based on reported patient symptoms.'}
                    </p>

                    <div className="mt-3 space-y-1.5 rounded-lg bg-muted/60 p-2.5 text-[11px] text-muted-foreground">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">Response Goal:</span>
                        <span className="font-bold text-foreground">{triageColorInfo.defaultResponseTime}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">Target Unit:</span>
                        <span className="font-medium text-foreground">{triageColorInfo.targetUnit ?? (triageColorInfo.isEmergency ? 'Emergency Department (Bypasses OPD)' : 'OPD Queue Triage')}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">Attending:</span>
                        <span className="font-medium text-foreground">{triageColorInfo.assignedDoctor ?? (triageColorInfo.isEmergency ? 'Emergency Medical Team' : 'Dr. Anjali Menon (OPD Clinician)')}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowColorPopover(false)}
                      className="mt-3 w-full rounded-lg bg-muted py-1 text-center text-[11px] font-medium text-foreground hover:bg-muted/80"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>

              <StatusBadge status={caseRecord.status} />
              <CategoryBadge category={caseRecord.triageCategory} />

              {caseRecord.urgencyFlags.length > 0 && (
                <span className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset',
                  unacknowledged > 0 ? 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-950/40 dark:text-red-300' : 'bg-muted text-muted-foreground ring-border'
                )}>
                  <AlertTriangle className="size-3" />
                  <span>{caseRecord.urgencyFlags.length} flag{caseRecord.urgencyFlags.length > 1 ? 's' : ''}</span>
                </span>
              )}

              {caseRecord.requiresInfo && (
                <Badge tone="warning">Info Requested</Badge>
              )}
            </div>

            {/* Sub-header details */}
            <div className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">
                {caseRecord.patient.fullName}
              </span>
              <span>•</span>
              <span>
                {caseRecord.patient.age === null
                  ? 'Age —'
                  : `${caseRecord.patient.age} ${
                      caseRecord.patient.ageUnit === 'months' ? 'mo' : 'yr'
                    }`}
                {caseRecord.patient.gender ? `, ${caseRecord.patient.gender.toLowerCase()}` : ''}
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Building2 className="size-3" />
                {caseRecord.facility.name}
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Stethoscope className="size-3" />
                {caseRecord.assignedTo
                  ? `${caseRecord.assignedTo.fullName} (OPD)`
                  : triageColorInfo.targetUnit
                    ? `${triageColorInfo.targetUnit} (${triageColorInfo.assignedDoctor ?? 'Shared Queue'})`
                    : 'Shared Queue'}
              </span>
              <span>•</span>
              <span>{languageLabel(caseRecord.preferredLanguage)}</span>
            </div>
          </div>
        </div>

        {/* Right action block */}
        <div className="no-print flex items-center gap-2">
          <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:inline-flex" suppressHydrationWarning>
            <Clock className="size-3.5" />
            <span>Waiting {elapsed}</span>
          </span>

          <Button variant="outline" size="sm" onClick={() => window.print()} className="h-8 text-xs font-medium">
            <Printer className="size-3.5" />
            <span>Print</span>
          </Button>

          {!parked && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowFullRail(!showFullRail)}
              className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
              title="Toggle detailed workflow steps rail"
            >
              {showFullRail ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
          )}
        </div>
      </div>

      {/* Modern Compact Stage Strip */}
      <div className="mt-2.5 pt-2 border-t border-border/40">
        {parked ? (
          <div
            className={cn(
              'flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border px-3 py-2 text-xs',
              TONE_CLASSES.warning.soft,
            )}
          >
            <PauseCircle className="size-4 text-[var(--warning)] shrink-0" aria-hidden />
            <span className="font-semibold text-foreground">Awaiting Information:</span>
            <span className="text-muted-foreground">
              Parked pending response. Will resume to{' '}
              <strong className="text-foreground">
                {caseRecord.resumeState
                  ? (WORKFLOW_STATE_LABELS[caseRecord.resumeState as WorkflowState] ?? caseRecord.resumeState)
                  : 'Health Worker Review'}
              </strong>.
            </span>
          </div>
        ) : (
          <div>
            {/* Sleek Stage Indicator with Micro-Progress Bar */}
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-foreground">
                  Step {currentStepNum} of {totalSteps}:
                </span>
                <span className="text-primary font-medium">
                  {WORKFLOW_STATE_LABELS[state] ?? state}
                </span>
              </div>
              <span className="text-[11px] font-medium text-muted-foreground">
                {progressPercent}% Complete
              </span>
            </div>

            {/* Micro-Progress Rail */}
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary to-[var(--success)] transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* Collapsible Full Workflow Rail */}
            {showFullRail && (
              <div className="mt-3 pt-2 border-t border-border/50 animate-in fade-in duration-150">
                <ol className="flex items-start gap-0 overflow-x-auto scroll-slim pb-1">
                  {WORKFLOW_SEQUENCE.map((step, stepIndex) => (
                    <StepNode
                      key={step}
                      state={step}
                      position={stepIndex}
                      status={statusOf(stepIndex)}
                      isLast={closed ? false : stepIndex === WORKFLOW_SEQUENCE.length - 1}
                      nextStatus={statusOf(stepIndex + 1)}
                    />
                  ))}
                  {closed && (
                    <li className="flex min-w-[4.75rem] flex-1 flex-col items-center px-0.5">
                      <div className="flex w-full items-center" aria-hidden>
                        <span className="h-[2.5px] flex-1 rounded-full bg-[var(--success)]" />
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--success)] text-white shadow-xs">
                          <UserRoundCheck className="size-3" />
                        </span>
                        <span className="h-[2.5px] flex-1 rounded-full opacity-0" />
                      </div>
                      <span className="mt-1.5 text-center text-[10px] font-semibold text-foreground">
                        Closed
                      </span>
                    </li>
                  )}
                </ol>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
