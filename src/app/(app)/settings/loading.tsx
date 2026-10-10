import { Skeleton, SkeletonCards } from '@/components/ui/feedback';

/** Shown while the server reads this page's data — mirrors the settings sections. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96" />
      </div>
      <SkeletonCards count={4} />
      {Array.from({ length: 3 }).map((_, panel) => (
        <div
          key={panel}
          className="rounded-xl border border-card-border bg-card p-5 shadow-sm"
        >
          <Skeleton className="h-4 w-40" />
          <div className="mt-4 space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </div>
      ))}
      <Skeleton className="h-14 w-full rounded-xl" />
    </div>
  );
}
