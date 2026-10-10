import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

/** Shown while the server reads this page's data. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-5 w-56" />
        <Skeleton className="h-4 w-72" />
      </div>
      <SkeletonCards count={4} />
      <div className="rounded-lg border border-border bg-card">
        <SkeletonTable rows={8} cols={6} />
      </div>
    </div>
  );
}
