'use client';

import * as React from 'react';
import { Bot, Clock3, GitCommitVertical } from 'lucide-react';

import { Panel } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { SourceBadge } from '@/components/ui/domain-badges';
import { Badge } from '@/components/ui/badge';
import { cn, formatDateTime } from '@/lib/utils';
import type { CaseDetail } from '@/server/queries';

/**
 * VISUAL TIMELINE
 * ---------------
 * A real vertical timeline rather than a table: the sequence is the point.
 *
 * AI-extracted events are marked with a distinct DASHED connector, a dashed
 * marker AND a "needs verification" chip, so an unverified machine-extracted
 * event can never be mistaken for something a person recorded. The dashed rail
 * is the at-a-glance cue; the chip states it in words.
 */

export function TimelinePanel({ caseRecord }: { caseRecord: CaseDetail }) {
  const events = caseRecord.timeline;
  const lastIndex = events.length - 1;

  return (
    <Panel
      title="Timeline"
      icon={<Clock3 aria-hidden />}
      hint="The reported sequence of events. AI-extracted events are marked and must be verified by a person."
    >
      {events.length === 0 ? (
        <EmptyState
          icon={<Clock3 aria-hidden />}
          title="No timeline events yet"
          description="AI-assisted processing extracts a timeline from the patient’s account when it is available. Events recorded by a person appear here too."
          className="border-0 bg-transparent px-0 py-4"
        />
      ) : (
        <ol>
          {events.map((event, index) => {
            const ai = event.source === 'AI_EXTRACTION';
            const unverified = ai && !event.isVerified;

            return (
              <li key={event.id} className="flex gap-3.5">
                {/* ------------------------------------------------- marker rail -- */}
                <div className="flex flex-col items-center pt-1.5" aria-hidden>
                  <span
                    className={cn(
                      'flex size-3.5 shrink-0 items-center justify-center rounded-full ring-4',
                      unverified
                        ? 'border-2 border-dashed border-[var(--warning)] bg-card ring-[var(--warning-subtle)]'
                        : ai
                          ? 'bg-[var(--warning)] ring-[var(--warning-subtle)]'
                          : 'bg-[var(--primary)] ring-[var(--primary-subtle)]',
                    )}
                  />
                  {index < lastIndex ? (
                    <span
                      className={cn(
                        'mt-1 flex-1',
                        unverified
                          ? 'w-0 border-l-2 border-dashed border-[var(--warning)]/45'
                          : 'w-px bg-gradient-to-b from-[var(--primary)]/35 to-border',
                      )}
                    />
                  ) : null}
                </div>

                {/* ------------------------------------------------------- entry -- */}
                <div className={cn('min-w-0 flex-1', index < lastIndex && 'pb-4')}>
                  <div
                    className={cn(
                      'rounded-xl border p-3.5 shadow-xs transition-colors duration-150',
                      unverified
                        ? 'border-dashed border-[var(--warning)]/50 bg-[var(--warning-subtle)]/60'
                        : 'border-card-border bg-card',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                        {event.eventDate ?? 'Time not recorded'}
                      </span>
                      <span className="text-sm font-medium">{event.label}</span>
                      <SourceBadge source={event.source} />
                      {unverified ? (
                        <Badge tone="warning" title="Extracted by AI — check it against the original">
                          <Bot className="size-3" aria-hidden />
                          AI-extracted — needs verification
                        </Badge>
                      ) : null}
                      {event.isVerified ? <Badge tone="routine">Verified</Badge> : null}
                    </div>

                    {event.description ? (
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        {event.description}
                      </p>
                    ) : null}

                    <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                      <GitCommitVertical className="size-3" aria-hidden />
                      recorded {formatDateTime(event.createdAt)}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        Events a person recorded are never removed by re-running AI processing — only AI-sourced
        events are replaced, and only with other AI-sourced events.
      </p>
    </Panel>
  );
}
