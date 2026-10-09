"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faUserPlus } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

export function SignupSettingsCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/v1/admin/settings/signup")
      .then((r) => r.json())
      .then((d) => setEnabled(Boolean(d.settings?.signup_enabled)))
      .catch(() => setMessage({ tone: "error", text: "Failed to load signup settings" }));
  }, []);

  const handleToggle = async () => {
    if (enabled === null) return;
    const next = !enabled;
    setIsSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signup_enabled: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Request failed");
      setEnabled(next);
      setMessage({ tone: "success", text: data.message });
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <FontAwesomeIcon icon={faUserPlus} className="h-5 w-5 text-indigo-400" />
            Public Signup
          </CardTitle>
          <CardDescription>Let anyone create an account at /signup.</CardDescription>
        </div>
      </CardHeader>
      <div className="space-y-4">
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
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <div>
            <p className="text-sm font-semibold text-white">Signup is {enabled ? "enabled" : "disabled"}</p>
            <p className="text-[11px] text-slate-500">
              New accounts get the USER role and the default tier.
            </p>
          </div>
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
              enabled
                ? "border-emerald-800 bg-emerald-950/80 text-emerald-400"
                : "border-slate-700 bg-slate-800/80 text-slate-300"
            }`}
          >
            {enabled === null ? "…" : enabled ? "On" : "Off"}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500">
          New users have to verify their email before they can sign in, so email must be configured. Signups are
          rate-limited per IP and per email address.
        </p>
        <Button
          type="button"
          variant={enabled ? "outline" : "primary"}
          onClick={handleToggle}
          isLoading={isSaving}
          disabled={enabled === null}
        >
          {enabled ? "Disable Signup" : "Enable Signup"}
        </Button>
      </div>
    </Card>
  );
}
