"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faEnvelope,
  faPaperPlane,
  faCircleCheck,
  faCircleExclamation,
  faLock,
  faServer,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";
const labelClass = "block text-xs font-semibold text-slate-300 mb-1";

interface EmailSettings {
  smtp_host: string;
  smtp_port: string;
  smtp_secure: boolean;
  smtp_user: string;
  smtp_from_email: string;
  smtp_from_name: string;
}

const EMPTY: EmailSettings = {
  smtp_host: "",
  smtp_port: "",
  smtp_secure: true,
  smtp_user: "",
  smtp_from_email: "",
  smtp_from_name: "",
};

export function EmailSettingsCard() {
  const [form, setForm] = useState<EmailSettings>(EMPTY);
  const [password, setPassword] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const load = async () => {
    const res = await fetch("/api/v1/admin/settings/email");
    const data = await res.json();
    if (res.ok) {
      const { smtp_has_password, ...rest } = data.settings;
      setForm({ ...EMPTY, ...rest });
      setHasPassword(Boolean(smtp_has_password));
    }
  };

  useEffect(() => {
    load().catch(() => setMessage({ tone: "error", text: "Failed to load email settings" }));
  }, []);

  const set = <K extends keyof EmailSettings>(key: K, value: EmailSettings[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, ...(password ? { smtp_password: password } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to save");
      setPassword("");
      setMessage({ tone: "success", text: data.message });
      await load();
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    setIsTesting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", ...(testTo ? { to: testTo } : {}) }),
      });
      const data = await res.json();
      setMessage({ tone: res.ok ? "success" : "error", text: data.message });
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <Card className="p-0">
      <CardHeader className="p-6 pb-4 mb-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <FontAwesomeIcon icon={faEnvelope} className="h-5 w-5 text-indigo-400" />
            Email (SMTP)
          </CardTitle>
          <CardDescription>
            Used for invites and password resets. Works with any SMTP provider (Resend, Postmark, SES, Mailgun…).
          </CardDescription>
        </div>
      </CardHeader>

      <form onSubmit={handleSave} className="space-y-4 p-6 pt-0">
        {message && (
          <div
            className={`flex items-center gap-2 rounded-lg border p-3 text-xs ${
              message.tone === "error"
                ? "border-rose-800 bg-rose-950/80 text-rose-300"
                : "border-emerald-800 bg-emerald-950/80 text-emerald-300"
            }`}
          >
            {message.tone === "error" ? (
              <FontAwesomeIcon icon={faCircleExclamation} className="h-4 w-4 shrink-0" />
            ) : (
              <FontAwesomeIcon icon={faCircleCheck} className="h-4 w-4 shrink-0" />
            )}
            {message.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className={labelClass}>SMTP Host</label>
            <div className="relative">
              <FontAwesomeIcon icon={faServer} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                required
                placeholder="smtp.example.com"
                value={form.smtp_host}
                onChange={(e) => set("smtp_host", e.target.value)}
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>Port</label>
            <input
              required
              inputMode="numeric"
              placeholder="465"
              value={form.smtp_port}
              onChange={(e) => set("smtp_port", e.target.value.replace(/\D/g, ""))}
              className={inputClass}
            />
          </div>
        </div>

        <label className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={form.smtp_secure}
            onChange={(e) => set("smtp_secure", e.target.checked)}
            className="mt-0.5 accent-indigo-500"
          />
          <span>
            <span className="font-semibold text-slate-200">Implicit TLS (encrypted port)</span>
            <span className="block text-slate-400">
              On for ports like 465 / 2465. Off for STARTTLS ports like 587 / 2587 (TLS is still required).
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Username</label>
            <input
              autoComplete="off"
              value={form.smtp_user}
              onChange={(e) => set("smtp_user", e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Password / API Key</label>
            <div className="relative">
              <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                autoComplete="new-password"
                placeholder={hasPassword ? "•••••••• (saved — leave blank to keep)" : ""}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>From Email</label>
            <input
              type="email"
              required
              placeholder="no-reply@yourdomain.com"
              value={form.smtp_from_email}
              onChange={(e) => set("smtp_from_email", e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>From Name</label>
            <input
              placeholder="ServiceAuth"
              value={form.smtp_from_name}
              onChange={(e) => set("smtp_from_name", e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button type="submit" isLoading={isSaving}>
            Save Email Settings
          </Button>
          <div className="flex items-center gap-2">
            <input
              type="email"
              placeholder="Send test to (default: you)"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              className={`${inputClass} sm:w-60`}
            />
            <Button type="button" variant="outline" onClick={handleTest} isLoading={isTesting}>
              <FontAwesomeIcon icon={faPaperPlane} className="mr-1.5 h-3.5 w-3.5" />
              Test
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
