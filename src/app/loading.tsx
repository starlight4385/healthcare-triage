import { NovumIcon } from '@/components/ui/novum-logo';
import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

export default function RootLoading() {
  return (
    <div className="min-h-screen bg-transparent p-6 space-y-8 animate-in fade-in duration-300">
      {/* Clean brand header */}
      <div className="flex items-center justify-between border-b border-border/60 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-card border border-card-border/80 shadow-xs">
            <NovumIcon size={24} className="shrink-0" />
          </div>
          <div>
            <span className="text-sm font-semibold tracking-tight text-foreground">Novum Triage</span>
            <p className="text-xs text-muted-foreground">Loading workspace...</p>
          </div>
        </div>
      </div>

      {/* Main loading content skeleton */}
      <div className="space-y-6 max-w-7xl mx-auto">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36 rounded-full" />
          <Skeleton className="h-7 w-64 rounded-xl" />
          <Skeleton className="h-4 w-80 max-w-full rounded-full" />
        </div>

        <SkeletonCards count={6} />

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-card-border/80 bg-card/85 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-32 rounded-full" />
              <Skeleton className="h-5 w-12 rounded-full" />
            </div>
            <SkeletonTable rows={4} cols={3} />
          </div>

          <div className="rounded-2xl border border-card-border/80 bg-card/85 p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-36 rounded-full" />
              <Skeleton className="h-5 w-12 rounded-full" />
            </div>
            <SkeletonTable rows={4} cols={3} />
          </div>
        </div>
      </div>
    </div>
  );
}
