"use client";
import { useState } from "react";

export interface CheckoutButtonProps {
  /** Storefront base URL, e.g. https://auth.daywalker.dev */
  apiBase: string;
  applicationUuid: string;
  planId: string;
  interval: "month" | "year";
  /** The buyer's access token. Embedded storefronts receive it from the creator's own sign-in. */
  accessToken: string | null;
  label?: string;
}

/** Starts checkout and redirects to the Stripe-hosted page. */
export function CheckoutButton({ apiBase, applicationUuid, planId, interval, accessToken, label = "Subscribe" }: CheckoutButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    if (!accessToken) {
      setError("Sign in to subscribe");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/apps/${applicationUuid}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ planId, interval }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) throw new Error(body.message ?? "Checkout failed");
      window.location.assign(body.url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={start} disabled={busy} className="sf-button">
        {busy ? "Redirecting…" : label}
      </button>
      {error && <p role="alert" className="sf-error">{error}</p>}
    </div>
  );
}
