"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type Plan = {
  id: string;
  name: string;
  description: string | null;
  monthlyPriceCents: number;
  annualPriceCents: number | null;
  trialDays: number;
  seats: number | null;
  status?: "ACTIVE" | "REVOKED";
};

type Form = { name: string; description: string; monthly: string; annual: string; seats: string; trialDays: string };

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

const emptyForm: Form = { name: "", description: "", monthly: "", annual: "", seats: "", trialDays: "0" };

/** Dollars text to cents. Blank is null. Returns NaN for text that is not a number. */
function toCents(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

function toForm(p: Plan): Form {
  return {
    name: p.name,
    description: p.description ?? "",
    monthly: (p.monthlyPriceCents / 100).toFixed(2),
    annual: p.annualPriceCents === null ? "" : (p.annualPriceCents / 100).toFixed(2),
    seats: p.seats === null ? "" : String(p.seats),
    trialDays: String(p.trialDays),
  };
}

function toBody(f: Form) {
  const monthly = toCents(f.monthly) ?? 0;
  const annual = toCents(f.annual);
  const seats = f.seats.trim() === "" ? null : Number(f.seats);
  return {
    name: f.name.trim(),
    description: f.description.trim() || null,
    monthlyPriceCents: monthly,
    annualPriceCents: annual,
    trialDays: Number(f.trialDays) || 0,
    seats,
  };
}

function validate(f: Form): string | null {
  if (!f.name.trim()) return "Give the plan a name.";
  const monthly = toCents(f.monthly);
  if (monthly === null || Number.isNaN(monthly) || monthly < 0) return "Enter a monthly price, or 0 for a free plan.";
  const annual = toCents(f.annual);
  if (annual !== null && Number.isNaN(annual)) return "The annual price must be a number.";
  if (f.seats.trim() !== "" && (!Number.isInteger(Number(f.seats)) || Number(f.seats) < 1)) {
    return "Seats must be a whole number of at least 1, or blank for unlimited.";
  }
  return null;
}

/**
 * Creates and edits the application's plans (price, annual price, seats, trial). Plans are the
 * columns of the feature grid. Saved right away, through the plan endpoints.
 */
export function PlansCard({
  applicationId,
  onPlansChange,
}: {
  applicationId: string;
  onPlansChange: (plans: Array<{ id: string; name: string }>) => void;
}) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const res = await fetch(`/api/v1/applications/${applicationId}/plans`, { credentials: "same-origin" });
    if (!res.ok) return;
    const list = ((await res.json()).plans ?? []) as Plan[];
    setPlans(list);
    onPlansChange(list.map((p) => ({ id: p.id, name: p.name })));
  }

  useEffect(() => {
    load();
    // Reload only when the application changes; saves reload explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId]);

  function startEdit(target: Plan | "new") {
    setError(null);
    if (target === "new") {
      setEditing("new");
      setForm(emptyForm);
    } else {
      setEditing(target.id);
      setForm(toForm(target));
    }
  }

  /** Archive (REVOKED) or restore (ACTIVE) a plan. Archived plans stay in the grid but stop taking signups. */
  async function setStatus(p: Plan, status: "ACTIVE" | "REVOKED") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/applications/${applicationId}/plans/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ status }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not change the plan");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the plan");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const problem = validate(form);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const isNew = editing === "new";
      const res = await fetch(
        isNew ? `/api/v1/applications/${applicationId}/plans` : `/api/v1/applications/${applicationId}/plans/${editing}`,
        {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(toBody(form)),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not save the plan");
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the plan");
    } finally {
      setBusy(false);
    }
  }

  const formView = (
    <div className="grid gap-3 rounded-lg border border-slate-800 p-3 sm:grid-cols-2">
      <label className="text-xs font-semibold text-slate-300 sm:col-span-2">
        Name
        <input className={inputClass} value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </label>
      <label className="text-xs font-semibold text-slate-300 sm:col-span-2">
        Description
        <input className={inputClass} value={form.description} maxLength={500} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      </label>
      <label className="text-xs font-semibold text-slate-300">
        Monthly price (USD)
        <input className={inputClass} inputMode="decimal" placeholder="0.00" value={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.value })} />
      </label>
      <label className="text-xs font-semibold text-slate-300">
        Annual price (USD, optional)
        <input className={inputClass} inputMode="decimal" placeholder="blank = monthly only" value={form.annual} onChange={(e) => setForm({ ...form, annual: e.target.value })} />
      </label>
      <label className="text-xs font-semibold text-slate-300">
        Seats (blank = unlimited)
        <input className={inputClass} inputMode="numeric" value={form.seats} onChange={(e) => setForm({ ...form, seats: e.target.value })} />
      </label>
      <label className="text-xs font-semibold text-slate-300">
        Trial days
        <input className={inputClass} inputMode="numeric" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
      </label>
      {error && <p role="alert" className="text-xs text-red-400 sm:col-span-2">{error}</p>}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button variant="ghost" size="sm" onClick={() => setEditing(null)} disabled={busy}>Cancel</Button>
        <Button variant="primary" size="sm" onClick={save} disabled={busy}>
          {editing === "new" ? "Create plan" : "Save plan"}
        </Button>
      </div>
    </div>
  );

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1">
        <CardTitle>Plans</CardTitle>
        <CardDescription>Price, seats and trial for each tier. Each plan becomes a column in the feature grid.</CardDescription>
      </CardHeader>
      <div className="space-y-3 p-4 text-sm">
        {plans === null && <p className="text-slate-400">Loading plans…</p>}
        {error && editing === null && <p role="alert" className="text-xs text-red-400">{error}</p>}
        {plans?.length === 0 && editing === null && (
          <p className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-500">
            No plans yet. Create the first one, for example a monthly plan with a price and a seat limit.
          </p>
        )}
        {plans?.map((p) =>
          editing === p.id ? (
            <div key={p.id}>{formView}</div>
          ) : (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 p-3">
              <div>
                <p className="font-semibold text-white">
                  {p.name}
                  {p.status === "REVOKED" && <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-xs font-normal text-slate-400">Archived</span>}
                </p>
                <p className="text-xs text-slate-400">
                  ${(p.monthlyPriceCents / 100).toFixed(2)}/mo
                  {p.annualPriceCents !== null && ` · $${(p.annualPriceCents / 100).toFixed(2)}/yr`}
                  {p.seats !== null ? ` · ${p.seats} ${p.seats === 1 ? "seat" : "seats"}` : " · unlimited seats"}
                  {p.trialDays > 0 && ` · ${p.trialDays}-day trial`}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => startEdit(p)} disabled={busy}>Edit</Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setStatus(p, p.status === "REVOKED" ? "ACTIVE" : "REVOKED")}
                >
                  {p.status === "REVOKED" ? "Restore" : "Archive"}
                </Button>
              </div>
            </div>
          )
        )}
        {editing === "new" ? (
          formView
        ) : editing === null && plans !== null ? (
          <Button variant="ghost" size="sm" onClick={() => startEdit("new")} className="w-full">New plan</Button>
        ) : null}
      </div>
    </Card>
  );
}
