import { AlertTriangle } from 'lucide-react';
import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

export default function EmergencyLoading() {
  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="flex items-center justify-between border-b border-red-500/20 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
              <AlertTriangle className="size-4 animate-pulse" />
            </span>
            <span className="text-xl font-bold tracking-tight text-foreground">
              Emergency Department (ED) Fast-Track
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Loading real-time acute emergency queue & urgency triage alerts...
          </p>
        </div>
      </div>

      <SkeletonCards count={4} />

      <div className="rounded-xl border border-red-500/20 bg-card shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-20" />
        </div>
        <SkeletonTable rows={5} cols={5} />
      </div>
    </div>
  );
}
