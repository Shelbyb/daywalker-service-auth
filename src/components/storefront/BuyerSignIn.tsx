"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Password sign-in for the hosted storefront. The login route sets an httpOnly session cookie on
 * this origin, so the token never reaches JavaScript and checkout sends the cookie automatically.
 * SMS second factor isn't offered here; those buyers finish at /login.
 */
export function BuyerSignIn() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = mfaToken
        ? await fetch("/api/v1/auth/login/mfa", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mfaToken, code, method: "totp" }),
          })
        : await fetch("/api/v1/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
          });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.mfaRequired) {
        setMfaToken(body.mfaToken);
        setBusy(false);
        return;
      }
      if (!res.ok) {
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

  return (
    <form onSubmit={submit} className="sf-signin" aria-label="Sign in to subscribe">
      <h3>Sign in to subscribe</h3>
      {mfaToken ? (
        <label>
          Authenticator code
          <input name="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
        </label>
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
      {error && <p role="alert" className="sf-error">{error}</p>}
    </form>
  );
}
