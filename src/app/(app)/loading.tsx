import { Skeleton, SkeletonCards, SkeletonTable } from '@/components/ui/feedback';

/** Default loading skeleton for authenticated app routes. */
export default function AppLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
      </div>
      <SkeletonCards count={4} />
      <div className="rounded-xl border border-card-border bg-card shadow-sm">
        <SkeletonTable rows={6} cols={5} />
      </div>
    </div>
  );
}
