"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

type Total = { surface: string; outcome: string; failedChecks: string; count: number };
type Daily = { day: string; surface: string; outcome: string; count: number };
type Response = { success: boolean; days: number; queued: number | null; totals: Total[]; daily: Daily[] };

const SURFACE_LABEL: Record<string, string> = {
  platform: "Platform (our host and internal APIs)",
  hosted: "Hosted domains",
  application: "Application REST endpoints",
};

const WINDOWS = [7, 30, 90] as const;

/** Admin view of origin verification: how often requests passed, and which checks failed. Counts only. */
export default function OriginChecksPage() {
  const [days, setDays] = useState<(typeof WINDOWS)[number]>(30);
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/admin/origin-checks?days=${days}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      setError(null);
      setData((await res.json()) as Response);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [days]);

  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);

  const summary = useMemo(() => {
    const bySurface = new Map<string, { verified: number; failed: number }>();
    for (const t of data?.totals ?? []) {
      const s = bySurface.get(t.surface) ?? { verified: 0, failed: 0 };
      if (t.outcome === "verified") s.verified += t.count;
      else s.failed += t.count;
      bySurface.set(t.surface, s);
    }
    const reasons = (data?.totals ?? [])
      .filter((t) => t.outcome === "failed")
      .sort((a, b) => b.count - a.count);
    return { bySurface: [...bySurface.entries()].sort(), reasons };
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Origin verification</h1>
          <p className="text-sm text-slate-400">
            Whether requests came from where they say they did. Each check stores the host and addresses the caller
            claimed, the address our edge verified, and the route path. Platform and hosted requests are logged and
            never refused. Application endpoints refuse failures only when the application turns enforcement on.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {WINDOWS.map((w) => (
            <Button key={w} variant={days === w ? "primary" : "secondary"} onClick={() => setDays(w)}>
              {w} days
            </Button>
          ))}
          <Button variant="secondary" onClick={() => void load()}>
            Refresh
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-rose-300">{error}</p>}
      {data?.queued != null && data.queued > 0 && (
        <p className="text-sm text-amber-300">{data.queued.toLocaleString()} records waiting in Valkey to be stored.</p>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {summary.bySurface.length === 0 && (
          <Card>
            <CardHeader>
              <CardTitle>No checks recorded</CardTitle>
              <CardDescription>Records are stored within 5 minutes of the first request.</CardDescription>
            </CardHeader>
          </Card>
        )}
        {summary.bySurface.map(([surface, c]) => {
          const total = c.verified + c.failed;
          const pct = total === 0 ? 0 : Math.round((c.verified / total) * 1000) / 10;
          return (
            <Card key={surface}>
              <CardHeader>
                <CardTitle>{SURFACE_LABEL[surface] ?? surface}</CardTitle>
                <CardDescription>
                  {c.verified.toLocaleString()} verified · {c.failed.toLocaleString()} failed · {pct}% verified
                </CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Failing checks</CardTitle>
          <CardDescription>Which checks failed, most common first.</CardDescription>
        </CardHeader>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400">
            <tr>
              <th className="py-2">Surface</th>
              <th>Failed checks</th>
              <th className="text-right">Count</th>
            </tr>
          </thead>
          <tbody>
            {summary.reasons.map((r) => (
              <tr key={`${r.surface}|${r.outcome}|${r.failedChecks}`} className="border-t border-slate-800">
                <td className="py-2">{SURFACE_LABEL[r.surface] ?? r.surface}</td>
                <td className="font-mono text-slate-300">{r.failedChecks || "(none)"}</td>
                <td className="text-right">{r.count.toLocaleString()}</td>
              </tr>
            ))}
            {summary.reasons.length === 0 && (
              <tr>
                <td colSpan={3} className="py-3 text-slate-500">
                  No failures in this period.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Daily</CardTitle>
        </CardHeader>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-400">
            <tr>
              <th className="py-2">Day</th>
              <th>Surface</th>
              <th>Outcome</th>
              <th className="text-right">Count</th>
            </tr>
          </thead>
          <tbody>
            {(data?.daily ?? []).map((r) => (
              <tr key={`${r.day}|${r.surface}|${r.outcome}`} className="border-t border-slate-800">
                <td className="py-2">{r.day}</td>
                <td>{SURFACE_LABEL[r.surface] ?? r.surface}</td>
                <td>{r.outcome}</td>
                <td className="text-right">{r.count.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
