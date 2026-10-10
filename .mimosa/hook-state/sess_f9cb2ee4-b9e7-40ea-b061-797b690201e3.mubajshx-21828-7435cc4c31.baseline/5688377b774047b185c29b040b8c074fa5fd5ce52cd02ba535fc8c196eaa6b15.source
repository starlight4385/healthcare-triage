'use client';

import * as React from 'react';
import {
  CalendarClock,
  FileSignature,
  History,
  LayoutDashboard,
  ListTree,
  NotebookPen,
} from 'lucide-react';

import { CountPill } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsListUnderline, TabsTriggerUnderline } from '@/components/ui/tabs';
import { PatientPanel } from '@/components/case/patient-panel';
import { SymptomPanel } from '@/components/case/symptom-panel';
import { TimelinePanel } from '@/components/case/timeline-panel';
import { ReportsPanel } from '@/components/case/reports-panel';
import { MissingInfoPanel } from '@/components/case/missing-info-panel';
import { AiSummaryPanel, type SummaryView } from '@/components/case/ai-summary-panel';
import { QuestionsPanel } from '@/components/case/questions-panel';
import { ReviewNotesPanel } from '@/components/case/review-notes-panel';
import { ReferralsPanel } from '@/components/case/referrals-panel';
import { FollowUpsPanel } from '@/components/case/followups-panel';
import { AuditPanel, type AuditRowView } from '@/components/case/audit-panel';
import { AiExplanationPanel, type AssessmentView } from '@/components/case/ai-explanation-panel';
import type { CaseViewer, FacilityOption, StaffOption } from '@/components/case/use-case-action';
import type { CaseDetail } from '@/server/queries';

/**
 * THE CASE WORKSPACE TABS
 * -----------------------
 * One shell composes every part of the case record. The server parses all JSON
 * columns before rendering, so nothing below re-parses a string:
 *
 *   summary      ← summaries[].contentJson (parsed object)
 *   assessments  ← assessments[].matchedRulesJson (parsed array)
 *   auditRows    ← auditLogs[].previousValue / newValue (parsed objects)
 *
 * Tabs that already hold content carry a small count, so a reviewer can see at a
 * glance where the case has history without opening every tab. The rail scrolls
 * horizontally on a phone rather than wrapping, so the section order a reviewer
 * learns on a desktop stays the same order on a handset.
 */

function TabCount({ count, tone }: { count: number; tone?: 'neutral' | 'review' | 'followup' }) {
  if (count <= 0) return null;
  return <CountPill count={count} tone={tone ?? 'neutral'} />;
}

export interface CaseTabsProps {
  caseRecord: CaseDetail;
  viewer: CaseViewer;
  aiAvailable: boolean;
  staff: StaffOption[];
  facilities: FacilityOption[];
  summary: SummaryView | null;
  assessments: AssessmentView[];
  auditRows: AuditRowView[];
}

export function CaseTabs({
  caseRecord,
  viewer,
  aiAvailable,
  staff,
  facilities,
  summary,
  assessments,
  auditRows,
}: CaseTabsProps) {
  return (
    <Tabs defaultValue="overview" className="min-w-0">
      <TabsListUnderline className="no-print">
        <TabsTriggerUnderline value="overview">
          <LayoutDashboard aria-hidden />
          Overview
        </TabsTriggerUnderline>
        <TabsTriggerUnderline value="notes">
          <NotebookPen aria-hidden />
          Review notes
          <TabCount count={caseRecord.reviews.length} tone="review" />
        </TabsTriggerUnderline>
        <TabsTriggerUnderline value="referrals">
          <FileSignature aria-hidden />
          Referrals
          <TabCount count={caseRecord.referrals.length} tone="neutral" />
        </TabsTriggerUnderline>
        <TabsTriggerUnderline value="followups">
          <CalendarClock aria-hidden />
          Follow-ups
          <TabCount count={caseRecord.followUps.length} tone="followup" />
        </TabsTriggerUnderline>
        <TabsTriggerUnderline value="audit">
          <History aria-hidden />
          Audit history
          <TabCount count={caseRecord.auditLogs.length} />
        </TabsTriggerUnderline>
        <TabsTriggerUnderline value="explanation">
          <ListTree aria-hidden />
          AI explanation
        </TabsTriggerUnderline>
      </TabsListUnderline>

      {/* ------------------------------------------------------------ overview -- */}
      <TabsContent value="overview" className="space-y-4">
        <PatientPanel caseRecord={caseRecord} viewer={viewer} aiAvailable={aiAvailable} />
        <SymptomPanel caseRecord={caseRecord} viewer={viewer} />
        <TimelinePanel caseRecord={caseRecord} />
        <ReportsPanel caseRecord={caseRecord} viewer={viewer} aiAvailable={aiAvailable} />
        <AiSummaryPanel
          caseRecord={caseRecord}
          viewer={viewer}
          aiAvailable={aiAvailable}
          summary={summary}
        />
        <MissingInfoPanel caseRecord={caseRecord} viewer={viewer} />
        <QuestionsPanel caseRecord={caseRecord} viewer={viewer} aiAvailable={aiAvailable} />
      </TabsContent>


      {/* ------------------------------------------------------- review notes -- */}
      <TabsContent value="notes">
        <ReviewNotesPanel caseRecord={caseRecord} viewer={viewer} />
      </TabsContent>

      {/* ----------------------------------------------------------- referrals -- */}
      <TabsContent value="referrals">
        <ReferralsPanel caseRecord={caseRecord} viewer={viewer} facilities={facilities} />
      </TabsContent>

      {/* ----------------------------------------------------------- follow-ups -- */}
      <TabsContent value="followups">
        <FollowUpsPanel caseRecord={caseRecord} viewer={viewer} staff={staff} />
      </TabsContent>

      {/* -------------------------------------------------------- audit history -- */}
      <TabsContent value="audit">
        <AuditPanel rows={auditRows} caseCode={caseRecord.caseCode} />
      </TabsContent>

      {/* --------------------------------------------------------- explanation -- */}
      <TabsContent value="explanation">
        <AiExplanationPanel caseRecord={caseRecord} summary={summary} assessments={assessments} />
      </TabsContent>
    </Tabs>
  );
}
