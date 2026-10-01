import { Skeleton, SkeletonTable } from "@/components/ui/Skeleton";

export default function AdminAuditLoading() {
  return (
    <div className="space-y-6 animate-in fade-in-50 duration-300">
      <div className="space-y-1.5">
        <Skeleton className="h-7 w-48 rounded-lg" />
        <Skeleton className="h-4 w-96 rounded" />
      </div>
      <div className="flex gap-3">
        <Skeleton className="h-9 w-48 rounded-lg" />
        <Skeleton className="h-9 w-64 rounded-lg" />
      </div>
      <SkeletonTable rows={10} cols={6} />
    </div>
  );
}
