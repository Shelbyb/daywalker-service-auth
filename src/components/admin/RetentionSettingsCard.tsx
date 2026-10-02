"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBoxArchive } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

export function RetentionSettingsCard() {
  const [usageDays, setUsageDays] = useState("");
  const [auditDays, setAuditDays] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isPruning, setIsPruning] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/admin/settings/retention")
      .then((r) => r.json())
      .then((d) => {
        setUsageDays(String(d.settings.usage_log_retention_days));
        setAuditDays(String(d.settings.audit_log_retention_days));
      })
      .catch(() => setMessage({ tone: "error", text: "Failed to load retention settings" }));
  }, []);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/v1/admin/settings/retention", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Request failed");
    return data;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setMessage(null);
    try {
      const data = await post({
        usage_log_retention_days: Number(usageDays),
        audit_log_retention_days: Number(auditDays),
      });
      setMessage({ tone: "success", text: data.message });
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrune = async () => {
    if (!confirm("Permanently delete records older than the retention periods now?")) return;
    setIsPruning(true);
    setMessage(null);
    try {
      const data = await post({ action: "prune" });
      const r = data.result;
      setMessage({
        tone: "success",
        text: `Removed ${r.tokenUsageLogs + r.credentialUsageLogs} usage logs and ${r.auditLogs} audit events.`,
      });
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setIsPruning(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <FontAwesomeIcon icon={faBoxArchive} className="h-5 w-5 text-indigo-400" />
            Data Retention
          </CardTitle>
          <CardDescription>Older records are deleted automatically every 6 hours.</CardDescription>
        </div>
      </CardHeader>
      <form onSubmit={handleSave} className="space-y-4">
        {message && (
          <div
            className={`rounded-lg border p-3 text-xs ${
              message.tone === "error"
                ? "border-rose-800 bg-rose-950/80 text-rose-300"
                : "border-emerald-800 bg-emerald-950/80 text-emerald-300"
            }`}
          >
            {message.text}
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">Usage logs (days)</label>
          <input
            inputMode="numeric"
            value={usageDays}
            onChange={(e) => setUsageDays(e.target.value.replace(/\D/g, ""))}
            className={inputClass}
          />
          <p className="mt-1 text-[11px] text-slate-500">Token & client-credential request logs used by analytics.</p>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">Audit log (days)</label>
          <input
            inputMode="numeric"
            value={auditDays}
            onChange={(e) => setAuditDays(e.target.value.replace(/\D/g, ""))}
            className={inputClass}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" isLoading={isSaving}>
            Save
          </Button>
          <Button type="button" variant="outline" onClick={handlePrune} isLoading={isPruning}>
            Run Cleanup Now
          </Button>
        </div>
      </form>
    </Card>
  );
}
