import {
  Skeleton,
  SkeletonMetricCard,
  SkeletonChart,
  SkeletonTable,
} from "@/components/ui/Skeleton";

export default function AdminAnalyticsLoading() {
  return (
    <div className="space-y-8 animate-in fade-in-50 duration-300">
      {/* Header & Window Filter Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-64 rounded-lg" />
          <Skeleton className="h-4 w-96 rounded" />
        </div>
        <div className="flex space-x-1 p-1 rounded-lg border border-slate-800 bg-slate-900/60">
          <Skeleton className="h-7 w-14 rounded-md" />
          <Skeleton className="h-7 w-14 rounded-md" />
          <Skeleton className="h-7 w-14 rounded-md" />
          <Skeleton className="h-7 w-16 rounded-md" />
        </div>
      </div>

      {/* KPI Cards */}
      <SkeletonMetricCard count={4} />

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <SkeletonChart height="h-72" />
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
          <Skeleton className="h-5 w-40 rounded" />
          <Skeleton className="h-3.5 w-48 rounded" />
          <div className="space-y-3 pt-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center justify-between p-3 rounded-lg bg-slate-950/40 border border-slate-800/60">
                <div className="space-y-1">
                  <Skeleton className="h-4 w-28 rounded" />
                  <Skeleton className="h-3 w-16 rounded" />
                </div>
                <Skeleton className="h-5 w-12 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Leaderboard / Table */}
      <SkeletonTable rows={5} cols={5} />
    </div>
  );
}
