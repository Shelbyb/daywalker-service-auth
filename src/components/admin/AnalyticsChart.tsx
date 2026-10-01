"use client";

interface TimeSeriesPoint {
  label: string;
  total: number;
  success: number;
  rateLimited: number;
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

  const maxVal = Math.max(...data.map((d) => d.total), 5);

  return (
    <div className="w-full space-y-4">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
            <span>Successful Calls (200)</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
            <span>Rate Limited (429)</span>
          </div>
        </div>
        <span className="text-[11px] text-slate-500">Max peak: {maxVal} req/interval</span>
      </div>

      <div className="relative h-56 w-full flex items-end gap-2 pt-6 pb-6 border-b border-slate-800">
        {data.map((point, idx) => {
          const successHeight = (point.success / maxVal) * 100;
          const rateLimitedHeight = (point.rateLimited / maxVal) * 100;

          return (
            <div
              key={idx}
              className="group relative flex-1 h-full flex flex-col justify-end items-center"
            >
              {/* Tooltip */}
              <div className="absolute -top-10 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900 border border-slate-700 px-2 py-1 rounded text-[10px] text-white whitespace-nowrap z-20 pointer-events-none shadow-lg">
                <div className="font-bold">{point.label}</div>
                <div className="text-emerald-400">Success: {point.success}</div>
                {point.rateLimited > 0 && (
                  <div className="text-rose-400">Throttled: {point.rateLimited}</div>
                )}
              </div>

              {/* Stacked Bar */}
              <div className="w-full max-w-[28px] rounded-t-sm flex flex-col justify-end overflow-hidden bg-slate-800/40 hover:brightness-125 transition-all">
                {point.rateLimited > 0 && (
                  <div
                    style={{ height: `${rateLimitedHeight}%` }}
                    className="w-full bg-rose-500 transition-all duration-300"
                  />
                )}
                <div
                  style={{ height: `${successHeight}%` }}
                  className="w-full bg-indigo-500 transition-all duration-300"
                />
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
