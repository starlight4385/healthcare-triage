import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

/** Shown while the server reads this page's data — mirrors the operations view. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-40" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
      </div>
      <Skeleton className="h-20 w-full rounded-xl" />
      <SkeletonCards count={4} />
      <Skeleton className="h-56 w-full rounded-xl" />
      <div className="rounded-xl border border-card-border bg-card shadow-sm">
        <SkeletonTable rows={5} cols={10} />
      </div>
      <div className="rounded-xl border border-card-border bg-card shadow-sm">
        <SkeletonTable rows={5} cols={6} />
      </div>
    </div>
  );
}
