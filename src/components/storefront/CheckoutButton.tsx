"use client";
import { useRef, useState } from "react";

export interface CheckoutButtonProps {
  /** Storefront base URL, e.g. https://auth.daywalker.dev */
  apiBase: string;
  applicationUuid: string;
  planId: string;
  interval: "month" | "year";
  /**
   * The buyer's access token. Embedded storefronts receive it from the creator's own sign-in.
   * Hosted pages leave it null and rely on the same-origin session cookie instead.
   */
  accessToken: string | null;
  /** True on hosted pages, where the buyer signed in and the session cookie is sent with the request. */
  useSessionCookie?: boolean;
  label?: string;
}

/** Starts checkout and redirects to the Stripe-hosted page. */
export function CheckoutButton({ apiBase, applicationUuid, planId, interval, accessToken, useSessionCookie = false, label = "Subscribe" }: CheckoutButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per click, reused if the same click is retried, so a double-submit can't open two Checkout sessions
  const idempotencyKey = useRef<string | null>(null);

  async function start() {
    if (!accessToken && !useSessionCookie) {
      setError("Sign in to subscribe");
      return;
    }
    setBusy(true);
    setError(null);
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const res = await fetch(`${apiBase}/api/v1/apps/${applicationUuid}/checkout`, {
        method: "POST",
        credentials: accessToken ? "omit" : "same-origin",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey.current,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ planId, interval }),
      });
      // The server has answered, so a retry is a new attempt. A network failure keeps the key instead.
      idempotencyKey.current = null;
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) throw new Error(res.status === 401 ? "Sign in to subscribe" : (body.message ?? "Checkout failed"));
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
