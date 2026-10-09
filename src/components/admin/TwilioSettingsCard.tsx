"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCommentSms,
  faPlug,
  faCircleCheck,
  faCircleExclamation,
  faLock,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";
const labelClass = "block text-xs font-semibold text-slate-300 mb-1";

interface TwilioSettings {
  twilio_enabled: boolean;
  twilio_account_sid_masked: string;
  twilio_verify_service_sid: string;
  has_account_sid: boolean;
  has_auth_token: boolean;
}

export function TwilioSettingsCard() {
  const [saved, setSaved] = useState<TwilioSettings | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [accountSid, setAccountSid] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [serviceSid, setServiceSid] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const load = async () => {
    const res = await fetch("/api/v1/admin/settings/twilio");
    const data = await res.json();
    if (res.ok) {
      setSaved(data.settings);
      setEnabled(Boolean(data.settings.twilio_enabled));
      setServiceSid(data.settings.twilio_verify_service_sid || "");
    }
  };

  useEffect(() => {
    load().catch(() => setMessage({ tone: "error", text: "Failed to load Twilio settings" }));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings/twilio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          twilio_enabled: enabled,
          ...(accountSid ? { twilio_account_sid: accountSid } : {}),
          ...(authToken ? { twilio_auth_token: authToken } : {}),
          ...(serviceSid ? { twilio_verify_service_sid: serviceSid } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to save");
      setAccountSid("");
      setAuthToken("");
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
      const res = await fetch("/api/v1/admin/settings/twilio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const data = await res.json();
      setMessage({ tone: res.ok && data.success ? "success" : "error", text: data.message });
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
            <FontAwesomeIcon icon={faCommentSms} className="h-5 w-5 text-indigo-400" />
            SMS Two-Factor (Twilio Verify)
          </CardTitle>
          <CardDescription>
            Lets users receive sign-in codes by text message, alongside authenticator apps.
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
            <FontAwesomeIcon
              icon={message.tone === "error" ? faCircleExclamation : faCircleCheck}
              className="h-4 w-4 shrink-0"
            />
            {message.text}
          </div>
        )}

        <label className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-0.5 accent-indigo-500"
          />
          <span>
            <span className="font-semibold text-slate-200">Offer SMS two-factor authentication</span>
            <span className="block text-slate-400">
              Turning this off doesn&apos;t remove anyone&apos;s SMS enrollment, but SMS-only users will have to sign
              in with a recovery code until it&apos;s back on.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass}>Account SID</label>
            <input
              autoComplete="off"
              placeholder={saved?.has_account_sid ? `${saved.twilio_account_sid_masked} (saved)` : "AC…"}
              value={accountSid}
              onChange={(e) => setAccountSid(e.target.value.trim())}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className={labelClass}>Auth Token</label>
            <div className="relative">
              <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                autoComplete="new-password"
                placeholder={saved?.has_auth_token ? "•••••••• (saved, leave blank to keep)" : ""}
                value={authToken}
                onChange={(e) => setAuthToken(e.target.value)}
                className={`${inputClass} pl-9`}
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelClass}>Verify Service SID</label>
            <input
              autoComplete="off"
              placeholder="VA…"
              value={serviceSid}
              onChange={(e) => setServiceSid(e.target.value.trim())}
              className={`${inputClass} font-mono`}
            />
          </div>
        </div>

        <div className="rounded-lg border border-indigo-900/60 bg-indigo-950/40 p-3 text-[11px] leading-relaxed text-slate-300">
          <span className="font-semibold text-indigo-300">Before enabling: </span>
          in the Twilio console, turn on <span className="font-semibold">Fraud Guard</span> for the Verify service and
          limit <span className="font-semibold">Geo Permissions</span> to the countries your users are in. That protects
          you from SMS pumping fraud. The auth token is stored encrypted.
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button type="submit" isLoading={isSaving}>
            Save Twilio Settings
          </Button>
          <Button type="button" variant="outline" onClick={handleTest} isLoading={isTesting}>
            <FontAwesomeIcon icon={faPlug} className="mr-1.5 h-3.5 w-3.5" />
            Test Connection
          </Button>
        </div>
      </form>
    </Card>
  );
}
