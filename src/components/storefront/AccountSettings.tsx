"use client";

import { useEffect, useState } from "react";
import { resolveStylePreset } from "@/lib/storefront-presets";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-rules";
import type { StorefrontData } from "./Storefront";
import { BuyerNav } from "./BuyerNav";

type Me = { email: string; name: string | null };

/**
 * The buyer's profile: name (editable) and password. Email is shown but not editable here.
 * Uses the signed-in user's own endpoints, so it shows nothing to a visitor who is not signed in.
 */
export function AccountSettings({ data, applicationUuid }: { data: StorefrontData; applicationUuid: string }) {
  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/auth/me", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) throw new Error("load failed");
        const body = (await res.json()) as { user: Me };
        if (!cancelled) {
          setMe(body.user);
          setName(body.user.name ?? "");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus({ kind: "error", text: "We couldn't load your account. Try again in a moment." });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/v1/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ name }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not save your name");
      setMe((m) => (m ? { ...m, name: body.user?.name ?? null } : m));
      setStatus({ kind: "ok", text: "Your name is saved." });
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "Could not save your name" });
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (next.length < PASSWORD_MIN_LENGTH) {
      setStatus({ kind: "error", text: `The new password must be at least ${PASSWORD_MIN_LENGTH} characters.` });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/v1/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not change your password");
      setCurrent("");
      setNext("");
      setStatus({ kind: "ok", text: "Your password is changed." });
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : "Could not change your password" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sf-root sf-account" data-style={resolveStylePreset(data.branding.stylePreset)} aria-label="Your account">
      <BuyerNav applicationUuid={applicationUuid} current="account" displayName={data.branding.displayName} />
      <header className="sf-header">
        <p className="sf-eyebrow">{data.branding.displayName}</p>
        <h2>Your account</h2>
      </header>

      {status && (
        <p role={status.kind === "error" ? "alert" : "status"} className={status.kind === "error" ? "sf-error" : "sf-small"}>
          {status.text}
        </p>
      )}

      {me === null && !status && <p className="sf-small">Loading…</p>}

      {me && (
        <>
          <div className="sf-summary">
            <p className="sf-small">Email</p>
            <p>{me.email}</p>
          </div>

          <form onSubmit={saveName} className="sf-signin" aria-label="Edit your name">
            <h3>Profile</h3>
            <label>
              Name
              <input value={name} maxLength={100} autoComplete="name" onChange={(e) => setName(e.target.value)} />
            </label>
            <button type="submit" className="sf-button" disabled={busy}>
              Save name
            </button>
          </form>

          <form onSubmit={changePassword} className="sf-signin" aria-label="Change your password">
            <h3>Password</h3>
            <label>
              Current password
              <input type="password" value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} required />
            </label>
            <label>
              New password
              <input type="password" value={next} minLength={PASSWORD_MIN_LENGTH} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} required />
            </label>
            <button type="submit" className="sf-button" disabled={busy}>
              Change password
            </button>
          </form>

          <p className="sf-small">
            <a href={`/store/${applicationUuid}/orders`}>View your subscriptions</a>
          </p>
        </>
      )}
    </section>
  );
}
