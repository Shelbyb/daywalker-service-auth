import { Skeleton, SkeletonTable } from "@/components/ui/Skeleton";

export default function TokensLoading() {
  return (
    <div className="space-y-6 animate-in fade-in-50 duration-300">
      {/* Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-56 rounded-lg" />
          <Skeleton className="h-4 w-96 rounded" />
        </div>
        <Skeleton className="h-10 w-44 rounded-lg" />
      </div>

      {/* Table Skeleton */}
      <SkeletonTable rows={6} cols={5} />
    </div>
  );
}
