"use client";

import React, { useState, useEffect } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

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

interface CustomTooltipProps {
  active?: boolean;
  payload?: any[];
  label?: string;
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload || !payload.length) {
    return null;
  }

  const dataPoint = payload[0]?.payload as TimeSeriesPoint | undefined;
  const successVal = dataPoint?.success ?? 0;
  const rateLimitedVal = dataPoint?.rateLimited ?? 0;
  const errorVal = dataPoint?.error ?? 0;
  const totalVal = dataPoint?.total ?? successVal + rateLimitedVal + errorVal;

  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900/95 p-3 text-xs shadow-2xl backdrop-blur-sm min-w-[170px]">
      <div className="font-semibold text-slate-200 border-b border-slate-800 pb-1.5 mb-2 font-mono">
        {label}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between space-x-3 text-indigo-400 font-medium">
          <div className="flex items-center space-x-1.5">
            <span className="h-2 w-2 rounded-sm bg-indigo-500" />
            <span>Success (200):</span>
          </div>
          <span className="font-semibold text-white">{successVal.toLocaleString()}</span>
        </div>

        {rateLimitedVal > 0 && (
          <div className="flex items-center justify-between space-x-3 text-amber-400 font-medium">
            <div className="flex items-center space-x-1.5">
              <span className="h-2 w-2 rounded-sm bg-amber-500" />
              <span>Throttled (429):</span>
            </div>
            <span className="font-semibold text-white">{rateLimitedVal.toLocaleString()}</span>
          </div>
        )}

        {errorVal > 0 && (
          <div className="flex items-center justify-between space-x-3 text-rose-400 font-medium">
            <div className="flex items-center space-x-1.5">
              <span className="h-2 w-2 rounded-sm bg-rose-500" />
              <span>Errors:</span>
            </div>
            <span className="font-semibold text-white">{errorVal.toLocaleString()}</span>
          </div>
        )}

        <div className="flex items-center justify-between space-x-3 text-slate-400 text-[11px] pt-1.5 border-t border-slate-800/80 mt-1">
          <span>Total Requests:</span>
          <span className="font-bold text-slate-200">{totalVal.toLocaleString()}</span>
        </div>
      </div>
    </div>
  );
}

export function AnalyticsChart({ data }: AnalyticsChartProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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
    0
  );

  return (
    <div className="w-full space-y-4">
      {/* Legend & Summary Info */}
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
        <span className="text-[11px] text-slate-500">Peak: {maxVal.toLocaleString()} req/interval</span>
      </div>

      {/* Recharts Container */}
      <div className="h-60 w-full pt-2">
        {mounted ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#334155"
                opacity={0.4}
                vertical={false}
              />
              <XAxis
                dataKey="label"
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: "#334155" }}
                dy={6}
              />
              <YAxis
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: "#334155" }}
                allowDecimals={false}
              />
              <Tooltip
                content={<CustomTooltip />}
                cursor={{ fill: "rgba(255, 255, 255, 0.05)" }}
              />
              <Bar
                dataKey="success"
                name="Success (200)"
                stackId="traffic"
                fill="#6366f1"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="rateLimited"
                name="Rate Limited (429)"
                stackId="traffic"
                fill="#f59e0b"
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="error"
                name="Errors (4xx/5xx)"
                stackId="traffic"
                fill="#f43f5e"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full w-full flex items-center justify-center text-slate-600 text-xs animate-pulse">
            Loading chart...
          </div>
        )}
      </div>
    </div>
  );
}
