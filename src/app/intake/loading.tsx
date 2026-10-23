import { NovumIcon } from '@/components/ui/novum-logo';
import { Skeleton } from '@/components/ui/feedback';

export default function IntakeLoading() {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 animate-in fade-in duration-200">
      <div className="w-full max-w-lg space-y-6 text-center">
        <div className="inline-flex relative items-center justify-center mx-auto mb-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-2xl bg-primary/20 opacity-75" />
          <NovumIcon size={48} className="relative rounded-2xl shadow-lg" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-bold tracking-tight text-foreground">Preparing Patient Intake</h2>
          <p className="text-xs text-muted-foreground flex items-center justify-center gap-1.5">
            <span className="size-1.5 rounded-full bg-primary animate-pulse" />
            Loading multilingual intake and audio speech recognition...
          </p>
        </div>

        <div className="rounded-2xl border border-card-border bg-card p-6 shadow-sm space-y-4 text-left">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="flex gap-3 pt-2">
            <Skeleton className="h-11 flex-1 rounded-xl" />
            <Skeleton className="h-11 w-28 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}
