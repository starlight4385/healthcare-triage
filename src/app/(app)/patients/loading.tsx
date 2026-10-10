import { Skeleton, SkeletonTable } from '@/components/ui/feedback';

/** Shown while the server reads this page's data — mirrors the patient register. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Skeleton className="h-10 w-full sm:w-80" />
      </div>
      <div className="rounded-xl border border-card-border bg-card shadow-sm">
        <SkeletonTable rows={9} cols={7} />
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
    </div>
  );
}
