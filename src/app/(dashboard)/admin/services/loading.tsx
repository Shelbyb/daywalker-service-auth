import { Skeleton, SkeletonMetricCard, SkeletonServiceGrid } from "@/components/ui/Skeleton";

export default function AdminServicesLoading() {
  return (
    <div className="space-y-8 animate-in fade-in-50 duration-300">
      {/* Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-64 rounded-lg" />
          <Skeleton className="h-4 w-96 rounded" />
        </div>
        <Skeleton className="h-10 w-44 rounded-lg" />
      </div>

      {/* KPI Stats */}
      <SkeletonMetricCard count={3} />

      {/* Service Cards Grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-44 rounded" />
          <Skeleton className="h-4 w-28 rounded" />
        </div>
        <SkeletonServiceGrid count={4} />
      </div>
    </div>
  );
}
