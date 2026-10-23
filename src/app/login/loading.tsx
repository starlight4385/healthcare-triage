import { NovumIcon } from '@/components/ui/novum-logo';
import { Skeleton } from '@/components/ui/feedback';

export default function LoginLoading() {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 animate-in fade-in duration-200">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="inline-flex relative items-center justify-center mx-auto mb-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-2xl bg-primary/20 opacity-75" />
          <NovumIcon size={44} className="relative rounded-2xl shadow-md" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold tracking-tight text-foreground">Novum Triage System</h1>
          <p className="text-xs text-muted-foreground">Connecting to secure clinical environment...</p>
        </div>

        <div className="rounded-2xl border border-card-border bg-card p-6 shadow-sm space-y-4 text-left">
          <div className="space-y-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
          <Skeleton className="h-11 w-full rounded-lg pt-2" />
        </div>
      </div>
    </div>
  );
}
