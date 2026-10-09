"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faShield, faShieldHalved, faCopy, faCheck, faKey } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { SmsMfaSection } from "@/components/account/SmsMfaSection";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

type Mode = "idle" | "setup" | "disable" | "regenerate";

async function mfaRequest(body: Record<string, unknown>) {
  const res = await fetch("/api/v1/auth/mfa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Request failed");
  return data;
}

export function MfaCard({ isAdmin, lowRecoveryCodes }: { isAdmin: boolean; lowRecoveryCodes?: boolean }) {
  // `enabled` is the authenticator app (TOTP); SMS is managed by SmsMfaSection
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [sms, setSms] = useState({ enabled: false, available: false, maskedPhone: null as string | null });
  const [remaining, setRemaining] = useState(0);
  const [mode, setMode] = useState<Mode>("idle");
  const [setupData, setSetupData] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const loadStatus = () =>
    fetch("/api/v1/auth/mfa")
      .then((r) => r.json())
      .then((d) => {
        setEnabled(Boolean(d.mfaEnabled));
        setSms({ enabled: Boolean(d.smsMfaEnabled), available: Boolean(d.smsAvailable), maskedPhone: d.maskedPhone ?? null });
        setRemaining(d.recoveryCodesRemaining ?? 0);
      })
      .catch(() => setEnabled(false));

  useEffect(() => {
    loadStatus();
  }, []);

  const reset = () => {
    setMode("idle");
    setCode("");
    setPassword("");
    setErrorMsg("");
    setSetupData(null);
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

  const startSetup = () =>
    run(async () => {
      const data = await mfaRequest({ action: "setup" });
      setSetupData({ secret: data.secret, qrCodeDataUrl: data.qrCodeDataUrl });
      setRecoveryCodes(null);
      setMode("setup");
    });

  const confirmSetup = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await mfaRequest({ action: "enable", code });
      // No new codes when SMS 2FA already issued a set (they're shared)
      setRecoveryCodes(data.recoveryCodes ?? null);
      reset();
      await loadStatus();
    });
  };

  const submitWithPassword = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const data = await mfaRequest({ action: mode, code, password });
      if (mode === "regenerate") setRecoveryCodes(data.recoveryCodes);
      else setRecoveryCodes(null);
      reset();
      await loadStatus();
    });
  };

  const copyCodes = async () => {
    if (!recoveryCodes) return;
    await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const anyEnabled = Boolean(enabled || sms.enabled);
  const methods = [enabled && "authenticator app", sms.enabled && "text message"].filter(Boolean).join(" and ");

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            {anyEnabled ? (
              <FontAwesomeIcon icon={faShield} className="h-5 w-5 text-emerald-400" />
            ) : (
              <FontAwesomeIcon icon={faShieldHalved} className="h-5 w-5 text-amber-400" />
            )}
            Two-Factor Authentication
          </CardTitle>
          <CardDescription>
            {anyEnabled
              ? `Enabled via ${methods}. ${remaining} recovery code${remaining === 1 ? "" : "s"} remaining.`
              : sms.available
                ? "Protect your account with a code from an authenticator app (1Password, Google Authenticator, Authy…) or by text message."
                : "Protect your account with a code from an authenticator app (1Password, Google Authenticator, Authy…)."}
          </CardDescription>
        </div>
      </CardHeader>

      {enabled === false && !sms.enabled && isAdmin && mode === "idle" && (
        <div className="mb-4 rounded-lg border border-amber-800 bg-amber-950/50 p-3 text-xs text-amber-200">
          Administrator accounts should always use two-factor authentication.
        </div>
      )}
      {anyEnabled && (lowRecoveryCodes || remaining <= 3) && mode === "idle" && !recoveryCodes && (
        <div className="mb-4 rounded-lg border border-amber-800 bg-amber-950/50 p-3 text-xs text-amber-200">
          You are running low on recovery codes. Generate a new set and store it safely.
        </div>
      )}

      {errorMsg && (
        <div className="mb-4 rounded-lg border border-rose-800 bg-rose-950/80 p-3 text-xs text-rose-300">{errorMsg}</div>
      )}

      {recoveryCodes && (
        <div className="mb-4 space-y-3 rounded-lg border border-indigo-800 bg-indigo-950/40 p-4">
          <p className="text-xs text-indigo-200">
            Save these recovery codes somewhere safe. Each can be used once if you lose access to your authenticator
            app or phone. They will not be shown again.
          </p>
          <div className="grid grid-cols-2 gap-2 font-mono text-sm text-white">
            {recoveryCodes.map((c) => (
              <span key={c} className="rounded bg-slate-950 px-2 py-1 text-center">
                {c}
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={copyCodes}>
              {copied ? <FontAwesomeIcon icon={faCheck} className="mr-1.5 h-3.5 w-3.5" /> : <FontAwesomeIcon icon={faCopy} className="mr-1.5 h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy codes"}
            </Button>
            <Button type="button" size="sm" onClick={() => setRecoveryCodes(null)}>
              I&apos;ve saved them
            </Button>
          </div>
        </div>
      )}

      {mode === "idle" && enabled === false && (
        <Button onClick={startSetup} isLoading={busy}>
          {sms.enabled ? "Add Authenticator App" : "Set Up Authenticator App"}
        </Button>
      )}

      {mode === "idle" && enabled && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setMode("regenerate")}>
            Regenerate Recovery Codes
          </Button>
          <Button variant="outline" className="text-rose-300 hover:text-rose-200" onClick={() => setMode("disable")}>
            Disable Authenticator App
          </Button>
        </div>
      )}

      {mode === "setup" && setupData && (
        <form onSubmit={confirmSetup} className="space-y-4">
          <div className="flex flex-col items-start gap-4 sm:flex-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={setupData.qrCodeDataUrl}
              alt="Scan with your authenticator app"
              className="h-44 w-44 rounded-lg bg-white p-2"
            />
            <div className="space-y-2 text-xs text-slate-300">
              <p>1. Scan the QR code with your authenticator app.</p>
              <p>2. Or enter this key manually:</p>
              <code className="block break-all rounded bg-slate-950 px-2 py-1 font-mono text-[11px] text-indigo-300">
                {setupData.secret}
              </code>
              <p>3. Enter the 6-digit code it shows to confirm.</p>
            </div>
          </div>
          <div className="relative max-w-xs">
            <FontAwesomeIcon icon={faKey} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              required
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
            <Button type="button" variant="outline" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {(mode === "disable" || mode === "regenerate") && (
        <form onSubmit={submitWithPassword} className="max-w-sm space-y-3">
          <p className="text-xs text-slate-400">
            Confirm with your password and a current authenticator code (or a recovery code).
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
          <input
            required
            placeholder="Authenticator or recovery code"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${inputClass} font-mono`}
          />
          <div className="flex gap-2">
            <Button type="submit" isLoading={busy}>
              {mode === "disable" ? "Disable Authenticator App" : "Generate New Codes"}
            </Button>
            <Button type="button" variant="outline" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {enabled !== null && mode === "idle" && (
        <SmsMfaSection
          enabled={sms.enabled}
          available={sms.available}
          maskedPhone={sms.maskedPhone}
          totpEnabled={Boolean(enabled)}
          onChanged={loadStatus}
          onRecoveryCodes={setRecoveryCodes}
        />
      )}
    </Card>
  );
}
