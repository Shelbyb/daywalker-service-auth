"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMobileScreen, faKey } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

type Mode = "idle" | "phone" | "verify" | "disable" | "regenerate";

async function smsRequest(body: Record<string, unknown>) {
  const res = await fetch("/api/v1/auth/mfa/sms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}

/**
 * SMS (Twilio Verify) two-factor, shown inside MfaCard. Recovery codes are shared
 * with the authenticator method, so new codes are handed back to the parent card.
 */
export function SmsMfaSection({
  enabled,
  available,
  maskedPhone,
  totpEnabled,
  onChanged,
  onRecoveryCodes,
}: {
  enabled: boolean;
  available: boolean;
  maskedPhone: string | null;
  totpEnabled: boolean;
  onChanged: () => Promise<unknown>;
  onRecoveryCodes: (codes: string[]) => void;
}) {
  const [mode, setMode] = useState<Mode>("idle");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const reset = () => {
    setMode("idle");
    setPhone("");
    setCode("");
    setPassword("");
    setSentTo(null);
    setErrorMsg("");
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErrorMsg("");
    try {
      await fn();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setBusy(false);
    }
  };

  const sendToNewNumber = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await smsRequest({ action: "start", phoneNumber: phone });
      setSentTo(data.maskedPhone);
      setMode("verify");
    });
  };

  const confirmNumber = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await smsRequest({ action: "enable", code });
      if (data.recoveryCodes) onRecoveryCodes(data.recoveryCodes);
      reset();
      await onChanged();
    });
  };

  const sendToEnrolledNumber = () =>
    run(async () => {
      const data = await smsRequest({ action: "send" });
      setSentTo(data.maskedPhone);
    });

  const submitWithPassword = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await smsRequest({ action: mode, code, password });
      if (mode === "regenerate" && data.recoveryCodes) onRecoveryCodes(data.recoveryCodes);
      reset();
      await onChanged();
    });
  };

  if (!enabled && !available) {
    // Nothing to manage, and SMS can't be set up (Twilio isn't configured)
    return null;
  }

  return (
    <div className="mt-6 border-t border-slate-800 pt-5">
      <div className="mb-3 flex items-start gap-3">
        <FontAwesomeIcon
          icon={faMobileScreen}
          className={`mt-0.5 h-4 w-4 ${enabled ? "text-emerald-400" : "text-slate-500"}`}
        />
        <div>
          <p className="text-sm font-semibold text-white">Text message (SMS)</p>
          <p className="text-xs text-slate-400">
            {enabled
              ? `Codes are sent to ${maskedPhone ?? "your phone"}.`
              : "Get a code by text message when you sign in."}
            {enabled && !available && " SMS is temporarily unavailable, so use a recovery code to sign in."}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="mb-3 rounded-lg border border-rose-800 bg-rose-950/80 p-3 text-xs text-rose-300">{errorMsg}</div>
      )}

      {mode === "idle" && !enabled && (
        <Button variant="outline" onClick={() => setMode("phone")}>
          Set Up SMS
        </Button>
      )}

      {mode === "idle" && enabled && (
        <div className="flex flex-wrap gap-2">
          {!totpEnabled && (
            <Button variant="outline" onClick={() => setMode("regenerate")}>
              Regenerate Recovery Codes
            </Button>
          )}
          <Button variant="outline" className="text-rose-300 hover:text-rose-200" onClick={() => setMode("disable")}>
            Disable SMS
          </Button>
        </div>
      )}

      {mode === "phone" && (
        <form onSubmit={sendToNewNumber} className="max-w-sm space-y-3">
          <p className="text-xs text-slate-400">Enter your mobile number in international format.</p>
          <input
            type="tel"
            required
            autoFocus
            autoComplete="tel"
            placeholder="+1 555 010 9999"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={inputClass}
          />
          <div className="flex gap-2">
            <Button type="submit" isLoading={busy}>
              Send Code
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {mode === "verify" && (
        <form onSubmit={confirmNumber} className="max-w-sm space-y-3">
          <p className="text-xs text-slate-400">Enter the code we sent to {sentTo ?? "your phone"}.</p>
          <div className="relative">
            <FontAwesomeIcon icon={faKey} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} pl-9 font-mono tracking-widest`}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" isLoading={busy}>
              Verify &amp; Enable
            </Button>
            <Button type="button" variant="outline" onClick={() => setMode("phone")}>
              Change Number
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {(mode === "disable" || mode === "regenerate") && (
        <form onSubmit={submitWithPassword} className="max-w-sm space-y-3">
          <p className="text-xs text-slate-400">
            Confirm with your password and a code texted to {maskedPhone ?? "your phone"} (or a recovery code).
          </p>
          <input
            type="password"
            required
            placeholder="Password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          <div className="flex gap-2">
            <input
              required
              placeholder="SMS or recovery code"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} font-mono`}
            />
            {available && (
              <Button type="button" variant="outline" isLoading={busy && !password} onClick={sendToEnrolledNumber}>
                {sentTo ? "Resend" : "Text Code"}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="submit" isLoading={busy}>
              {mode === "disable" ? "Disable SMS" : "Generate New Codes"}
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
