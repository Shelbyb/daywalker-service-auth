import React from "react";
import { twMerge } from "tailwind-merge";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string;
}

/**
 * Base animated skeleton element for streaming fallbacks.
 */
export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      className={twMerge(
        "animate-pulse rounded-md bg-slate-800/80 border border-slate-700/30",
        className
      )}
      {...props}
    />
  );
}

/**
 * Skeleton placeholder for KPI / Metric Cards.
 */
export function SkeletonMetricCard({ count = 4 }: { count?: number }) {
  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-${count} gap-5`}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 shadow-sm space-y-3"
        >
          <div className="flex items-center justify-between">
            <Skeleton className="h-3.5 w-28 rounded" />
            <Skeleton className="h-5 w-5 rounded-full" />
          </div>
          <div className="flex items-baseline space-x-3 pt-1">
            <Skeleton className="h-8 w-20 rounded" />
            <Skeleton className="h-4 w-14 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton placeholder for data tables (Tokens, Users, Credentials).
 */
export function SkeletonTable({
  rows = 5,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-900/50">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-6 py-3.5">
        <Skeleton className="h-4 w-36 rounded" />
        <Skeleton className="h-4 w-20 rounded" />
      </div>

      {/* Column Headers */}
      <div className="grid grid-cols-6 gap-4 border-b border-slate-800/80 bg-slate-950/40 px-6 py-3">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 w-full max-w-[100px] rounded" />
        ))}
      </div>

      {/* Rows */}
      <div className="divide-y divide-slate-800/60">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="grid grid-cols-6 gap-4 items-center px-6 py-4 animate-pulse"
          >
            <div className="flex items-center space-x-3 col-span-2">
              <Skeleton className="h-8 w-8 rounded-lg shrink-0" />
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-32 rounded" />
                <Skeleton className="h-3 w-48 rounded" />
              </div>
            </div>
            <Skeleton className="h-4 w-20 rounded" />
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-4 w-24 rounded" />
            <div className="flex justify-end space-x-2">
              <Skeleton className="h-7 w-16 rounded" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Skeleton placeholder for Service Cards grid.
 */
export function SkeletonServiceGrid({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <Skeleton className="h-10 w-10 rounded-lg" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-28 rounded" />
                <Skeleton className="h-3 w-20 rounded" />
              </div>
            </div>
            <Skeleton className="h-5 w-14 rounded-full" />
          </div>

          <Skeleton className="h-10 w-full rounded" />

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>

          <div className="pt-2 flex justify-between items-center">
            <Skeleton className="h-4 w-24 rounded" />
            <Skeleton className="h-8 w-24 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton placeholder for Time-series & Bar Charts.
 */
export function SkeletonChart({ height = "h-72" }: { height?: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-40 rounded" />
          <Skeleton className="h-3 w-60 rounded" />
        </div>
        <Skeleton className="h-7 w-28 rounded-md" />
      </div>

      <div className={`w-full ${height} flex items-end justify-between gap-2 pt-6 px-2`}>
        {Array.from({ length: 12 }).map((_, i) => {
          const heights = ["40%", "65%", "30%", "85%", "55%", "90%", "45%", "75%", "60%", "95%", "50%", "80%"];
          return (
            <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
              <div
                className="w-full rounded-t bg-slate-800/80 animate-pulse border border-slate-700/30"
                style={{ height: heights[i % heights.length] }}
              />
              <Skeleton className="h-2.5 w-6 rounded" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
