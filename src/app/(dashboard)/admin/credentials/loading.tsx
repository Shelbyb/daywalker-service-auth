import { Skeleton, SkeletonMetricCard, SkeletonTable } from "@/components/ui/Skeleton";

export default function AdminCredentialsLoading() {
  return (
    <div className="space-y-8 animate-in fade-in-50 duration-300">
      {/* Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-64 rounded-lg" />
          <Skeleton className="h-4 w-96 rounded" />
        </div>
        <Skeleton className="h-10 w-48 rounded-lg" />
      </div>

      {/* KPI Stats */}
      <SkeletonMetricCard count={4} />

      {/* Filter / Search Bar Skeleton */}
      <div className="flex flex-col sm:flex-row gap-3">
        <Skeleton className="h-10 flex-1 rounded-lg" />
        <Skeleton className="h-10 w-44 rounded-lg" />
      </div>

      {/* Credentials Table Skeleton */}
      <SkeletonTable rows={5} cols={6} />
    </div>
  );
}
