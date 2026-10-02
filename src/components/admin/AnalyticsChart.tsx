"use client";

export interface TimeSeriesPoint {
  label: string;
  total: number;
  success: number;
  rateLimited: number;
  error?: number;
}

interface AnalyticsChartProps {
  data: TimeSeriesPoint[];
  period?: string;
}

export function AnalyticsChart({ data }: AnalyticsChartProps) {
  if (!data || data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-slate-500 text-xs">
        No validation traffic recorded for this period
      </div>
    );
  }

  const maxVal = Math.max(
    ...data.map(
      (d) =>
        d.total || (d.success || 0) + (d.rateLimited || 0) + (d.error || 0)
    ),
    5
  );

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center space-x-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
            <span className="text-slate-300">Successful Calls (200)</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
            <span className="text-slate-300">Rate Limited (429)</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
            <span className="text-slate-300">Errors (4xx / 5xx)</span>
          </div>
        </div>
        <span className="text-[11px] text-slate-500">Max peak: {maxVal} req/interval</span>
      </div>

      <div className="relative h-56 w-full flex items-end gap-2 pt-6 pb-6 border-b border-slate-800">
        {data.map((point, idx) => {
          const successVal = point.success || 0;
          const rateLimitedVal = point.rateLimited || 0;
          const errorVal = point.error || 0;
          const totalVal =
            point.total || successVal + rateLimitedVal + errorVal;

          const successHeight = (successVal / maxVal) * 100;
          const rateLimitedHeight = (rateLimitedVal / maxVal) * 100;
          const errorHeight = (errorVal / maxVal) * 100;

          return (
            <div
              key={idx}
              className="group relative flex-1 h-full flex flex-col justify-end items-center"
            >
              {/* Tooltip */}
              <div className="absolute -top-16 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900/95 backdrop-blur-sm border border-slate-700 px-2.5 py-1.5 rounded-lg text-[10px] text-white whitespace-nowrap z-20 pointer-events-none shadow-2xl">
                <div className="font-bold text-slate-200 border-b border-slate-800 pb-1 mb-1">
                  {point.label}
                </div>
                <div className="flex items-center justify-between space-x-3 text-indigo-400 font-medium">
                  <span>Success:</span>
                  <span>{successVal}</span>
                </div>
                {rateLimitedVal > 0 && (
                  <div className="flex items-center justify-between space-x-3 text-amber-400 font-medium">
                    <span>Throttled (429):</span>
                    <span>{rateLimitedVal}</span>
                  </div>
                )}
                {errorVal > 0 && (
                  <div className="flex items-center justify-between space-x-3 text-rose-400 font-medium">
                    <span>Errors:</span>
                    <span>{errorVal}</span>
                  </div>
                )}
                <div className="flex items-center justify-between space-x-3 text-slate-400 text-[9px] pt-1 border-t border-slate-800/80 mt-1">
                  <span>Total:</span>
                  <span className="font-semibold text-slate-300">{totalVal}</span>
                </div>
              </div>

              {/* Stacked Bar (Top: Errors, Middle: Rate Limited, Bottom: Success) */}
              <div className="w-full max-w-[28px] rounded-t-sm flex flex-col justify-end overflow-hidden bg-slate-800/40 hover:brightness-125 transition-all">
                {errorVal > 0 && (
                  <div
                    style={{ height: `${errorHeight}%` }}
                    className="w-full bg-rose-500 transition-all duration-300"
                  />
                )}
                {rateLimitedVal > 0 && (
                  <div
                    style={{ height: `${rateLimitedHeight}%` }}
                    className="w-full bg-amber-500 transition-all duration-300"
                  />
                )}
                {successVal > 0 && (
                  <div
                    style={{ height: `${successHeight}%` }}
                    className="w-full bg-indigo-500 transition-all duration-300"
                  />
                )}
              </div>

              {/* X Axis Label */}
              <span className="absolute -bottom-5 text-[10px] text-slate-500 font-mono truncate w-full text-center">
                {point.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
