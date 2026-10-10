import { Skeleton } from '@/components/ui/feedback';

/** Shown while the server reads this page's data — mirrors the grouped notification lists. */
export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-8 w-52" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Skeleton className="h-9 w-40" />
      </div>

      {Array.from({ length: 2 }).map((_, panel) => (
        <div key={panel} className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <div className="border-b border-card-border px-5 py-3.5">
            <Skeleton className="h-4 w-32" />
          </div>
          <div className="divide-y divide-border/70">
            {Array.from({ length: 4 }).map((__, row) => (
              <div key={row} className="flex items-start gap-3 px-5 py-3.5">
                <Skeleton className="size-8 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-64" />
                  <Skeleton className="h-3 w-full" />
                </div>
                <Skeleton className="size-8 shrink-0 rounded-lg" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
