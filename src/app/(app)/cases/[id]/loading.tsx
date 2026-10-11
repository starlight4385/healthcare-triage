import { Skeleton } from '@/components/ui/feedback';

/** Shown while a case workspace loads. */
export default function CaseDetailLoading() {
  return (
    <div className="space-y-6">
      {/* Top case header skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-card-border bg-card p-5 shadow-sm">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-32 rounded" />
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      {/* Main workspace layout: 2-column skeleton */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left tabs and content area */}
        <div className="space-y-5 lg:col-span-8">
          <div className="flex gap-2 border-b border-border pb-2">
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-md" />
            <Skeleton className="h-8 w-24 rounded-md" />
          </div>
          <div className="space-y-4 rounded-xl border border-card-border bg-card p-6 shadow-sm">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-4/6" />
            <div className="pt-4">
              <Skeleton className="h-28 w-full rounded-lg" />
            </div>
          </div>
        </div>

        {/* Right action & urgency rail */}
        <div className="space-y-5 lg:col-span-4">
          <div className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
            <Skeleton className="mb-3 h-5 w-32" />
            <Skeleton className="mb-2 h-16 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
          <div className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
            <Skeleton className="mb-3 h-5 w-40" />
            <Skeleton className="mb-2 h-10 w-full rounded-lg" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}
