import { Skeleton, SkeletonCards } from '@/components/ui/feedback';

/** Shown while the server reads this page's data — mirrors the editable matrix. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-96" />
      </div>
      <SkeletonCards count={4} />
      <Skeleton className="h-20 w-full rounded-xl" />
      <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
        <div className="flex flex-wrap gap-3">
          {Array.from({ length: 7 }).map((_, col) => (
            <Skeleton key={col} className="h-6 w-24 flex-1" />
          ))}
        </div>
        <div className="mt-4 space-y-2">
          {Array.from({ length: 12 }).map((_, row) => (
            <div key={row} className="flex flex-wrap gap-3">
              <Skeleton className="h-8 w-56 shrink-0" />
              {Array.from({ length: 6 }).map((__, col) => (
                <Skeleton key={col} className="h-8 w-16 flex-1" />
              ))}
            </div>
          ))}
        </div>
      </div>
      <Skeleton className="h-14 w-full rounded-xl" />
    </div>
  );
}
