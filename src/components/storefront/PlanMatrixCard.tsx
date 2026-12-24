"use client";

import { useState } from "react";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type FeatureRow = { displayName: string; key: string };
type PlanColumn = { id: string; name: string };

/**
 * Ticks which catalog features each plan includes. Rows are the Features card's list, so every tier
 * is built from one list. Each change saves right away; the buyer-facing matrix updates on publish.
 */
export function PlanMatrixCard({
  applicationId,
  features,
  plans,
  assignments,
  onAssignmentsChange,
}: {
  applicationId: string;
  features: FeatureRow[];
  plans: PlanColumn[] | null;
  assignments: Record<string, string[]> | null;
  onAssignmentsChange: (next: Record<string, string[]>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [savingPlan, setSavingPlan] = useState<string | null>(null);

  async function toggle(planId: string, key: string) {
    if (!assignments) return;
    const current = new Set(assignments[planId] ?? []);
    if (current.has(key)) current.delete(key);
    else current.add(key);
    const next = { ...assignments, [planId]: [...current] };
    onAssignmentsChange(next);
    setSavingPlan(planId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/applications/${applicationId}/plan-features`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ planId, includedKeys: next[planId] }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message ?? "Could not save this plan");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this plan");
      onAssignmentsChange(assignments);
    } finally {
      setSavingPlan(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1">
        <CardTitle>Plan features</CardTitle>
        <CardDescription>Tick the features each plan includes. Rows come from the Features list above.</CardDescription>
      </CardHeader>
      <div className="space-y-3 p-4 text-sm">
        {plans === null || assignments === null ? (
          <p className="text-slate-400">Loading plans…</p>
        ) : plans.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-500">
            No plans yet. Create a plan and it appears here as a column.
          </p>
        ) : features.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-500">
            Add features above first. Each one becomes a row here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="text-slate-400">
                  <th scope="col" className="p-2 font-medium">Feature</th>
                  {plans.map((p) => (
                    <th key={p.id} scope="col" className="p-2 text-center font-medium">
                      {p.name}
                      {savingPlan === p.id && <span className="ml-1 text-slate-500">…</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {features.map((f) => (
                  <tr key={f.key} className="border-t border-slate-800">
                    <th scope="row" className="p-2 font-normal text-slate-200">{f.displayName || "Untitled feature"}</th>
                    {plans.map((p) => {
                      const on = (assignments[p.id] ?? []).includes(f.key);
                      return (
                        <td key={p.id} className="p-2 text-center">
                          <input
                            type="checkbox"
                            checked={on}
                            aria-label={`${p.name}: ${f.displayName}`}
                            onChange={() => toggle(p.id, f.key)}
                            className="h-4 w-4 accent-indigo-500"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      </div>
    </Card>
  );
}
