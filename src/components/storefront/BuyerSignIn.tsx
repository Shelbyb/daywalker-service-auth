"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

type MfaMethod = "totp" | "sms";

/**
 * Password sign-in for the hosted storefront. The login route sets an httpOnly session cookie on
 * this origin, so the token never reaches JavaScript and checkout sends the cookie automatically.
 * Second factor: the authenticator app, or a code texted to the enrolled phone when SMS is available.
 */
export function BuyerSignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaMethods, setMfaMethods] = useState<MfaMethod[]>([]);
  const [mfaMethod, setMfaMethod] = useState<MfaMethod>("totp");
  const [maskedPhone, setMaskedPhone] = useState<string | null>(null);
  const [smsAvailable, setSmsAvailable] = useState(false);
  const [smsSent, setSmsSent] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function resetSecondFactor() {
    setMfaToken(null);
    setMfaMethods([]);
    setMfaMethod("totp");
    setMaskedPhone(null);
    setSmsAvailable(false);
    setSmsSent(false);
    setInfo(null);
    setCode("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = mfaToken
        ? await fetch("/api/v1/auth/login/mfa", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mfaToken, code, method: mfaMethod }),
          })
        : await fetch("/api/v1/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
          });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.mfaRequired) {
        const methods: MfaMethod[] = body.mfaMethods ?? ["totp"];
        setMfaToken(body.mfaToken);
        setMfaMethods(methods);
        setMfaMethod(methods.includes("totp") ? "totp" : "sms");
        setMaskedPhone(body.maskedPhone ?? null);
        setSmsAvailable(Boolean(body.smsAvailable));
        setSmsSent(false);
        setPassword("");
        setBusy(false);
        return;
      }
      if (!res.ok) {
        // An expired challenge means start over with the password
        if (res.status === 401 && mfaToken && /expired/i.test(body.message ?? "")) resetSecondFactor();
        setError(body.message ?? "Sign-in failed");
        setBusy(false);
        return;
      }
      setPassword("");
      setCode("");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
      setBusy(false);
    }
  }

  async function sendSmsCode() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/v1/auth/login/mfa/sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mfaToken }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not send code");
      setSmsSent(true);
      setInfo(`Code sent to ${body.maskedPhone ?? maskedPhone ?? "your phone"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code");
    } finally {
      setBusy(false);
    }
  }

  function chooseMethod(m: MfaMethod) {
    setMfaMethod(m);
    setCode("");
    setError(null);
    setInfo(null);
  }

  const showMethodPicker = mfaToken !== null && mfaMethods.length > 1;

  return (
    <form onSubmit={submit} className="sf-signin" aria-label="Sign in to subscribe">
      <h3>Sign in to subscribe</h3>
      {mfaToken ? (
        <>
          {showMethodPicker && (
            <div role="group" aria-label="Second factor" className="sf-toggle">
              {(["totp", "sms"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mfaMethod === m}
                  onClick={() => chooseMethod(m)}
                >
                  {m === "totp" ? "Authenticator" : "Text message"}
                </button>
              ))}
            </div>
          )}
          {mfaMethod === "sms" && smsAvailable && (
            <button type="button" className="sf-button" disabled={busy} onClick={sendSmsCode}>
              {smsSent ? "Resend code" : `Text me a code${maskedPhone ? ` at ${maskedPhone}` : ""}`}
            </button>
          )}
          <label>
            {mfaMethod === "sms" ? "Text message code" : "Authenticator code"}
            <input name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
        </>
      ) : (
        <>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
        </>
      )}
      <button type="submit" disabled={busy} className="sf-button">
        {busy ? "Signing in…" : mfaToken ? "Verify" : "Sign in"}
      </button>
      {info && <p role="status">{info}</p>}
      {error && <p role="alert" className="sf-error">{error}</p>}
    </form>
  );
}
