import { Skeleton, SkeletonCards } from '@/components/ui/feedback';

/** Shown while the server reads this page's data. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80" />
      </div>
      <SkeletonCards count={4} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
      <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, row) => (
            <div key={row} className="flex gap-3">
              {Array.from({ length: 9 }).map((__, col) => (
                <Skeleton key={col} className="h-9 flex-1" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
