import { NovumIcon } from '@/components/ui/novum-logo';
import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

export default function RootLoading() {
  return (
    <div className="min-h-screen bg-background p-6 space-y-8 animate-in fade-in duration-300">
      {/* Brand pulse header */}
      <div className="flex items-center justify-between border-b border-border/60 pb-4">
        <div className="flex items-center gap-3">
          <div className="relative flex items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-xl bg-primary/20 opacity-75" />
            <NovumIcon size={36} className="relative rounded-xl shadow-md" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-foreground">NOVUM Triage</span>
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary ring-1 ring-inset ring-primary/20">
                Clinical Workspace
              </span>
            </div>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
              <span className="size-1.5 rounded-full bg-primary animate-pulse" />
              Loading real-time queue & triage data...
            </p>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2">
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-8 rounded-full" />
        </div>
      </div>

      {/* Main loading content skeleton */}
      <div className="space-y-6 max-w-7xl mx-auto">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>

        <SkeletonCards count={6} />

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-16" />
            </div>
            <SkeletonTable rows={4} cols={4} />
          </div>

          <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-16" />
            </div>
            <SkeletonTable rows={4} cols={4} />
          </div>
        </div>
      </div>
    </div>
  );
}
