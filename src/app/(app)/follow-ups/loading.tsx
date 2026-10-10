import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

/** Shown while the server reads this page's data — mirrors the follow-up worklist. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-10 w-56" />
      </div>
      <SkeletonCards count={3} />
      <Skeleton className="h-16 w-full rounded-xl" />
      <div className="rounded-xl border border-card-border bg-card shadow-sm">
        <SkeletonTable rows={8} cols={7} />
      </div>
    </div>
  );
}
