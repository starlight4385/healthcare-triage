import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

/**
 * Streamed while the role dashboard's aggregations run. The shapes mirror the
 * real layout — heading block, legend row, KPI row, two worklists — so the page
 * does not jump when the data lands.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="space-y-2">
          <Skeleton className="h-3 w-44" />
          <Skeleton className="h-7 w-72 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-5 w-20 rounded-full" />
          ))}
        </div>
      </div>

      <SkeletonCards count={6} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-card-border bg-card shadow-sm">
          <SkeletonTable rows={4} cols={4} />
        </div>
        <div className="rounded-xl border border-card-border bg-card shadow-sm">
          <SkeletonTable rows={4} cols={4} />
        </div>
      </div>
    </div>
  );
}
