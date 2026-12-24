"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type Verification = { recordType: "TXT"; name: string; value: string } | null;
type DomainState = {
  customDomain: string | null;
  customDomainStatus: string | null;
  verification: Verification;
};

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

const STEPS: Record<string, string> = {
  PENDING: "1 of 3 · Add the TXT record below at your DNS provider, then check it.",
  VERIFIED: "2 of 3 · Domain verified. Request its certificate, then activate once it is issued.",
  ACTIVE: "Live. Buyers can reach your pages at this domain.",
};

/**
 * Connects the application's own domain to its hosted pages. Uses the owner-only domain routes:
 * set the domain, prove ownership with a DNS TXT record, request a certificate, then activate.
 */
export function CustomDomainCard({ applicationId }: { applicationId: string }) {
  const base = `/api/v1/applications/${applicationId}/hosted/domain`;
  const [state, setState] = useState<DomainState | null>(null);
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function load() {
    const res = await fetch(`/api/v1/applications/${applicationId}/hosted`, { credentials: "same-origin" });
    if (res.ok) {
      const body = await res.json();
      setState({
        customDomain: body.customDomain,
        customDomainStatus: body.customDomainStatus,
        verification: body.verification ?? null,
      });
    }
  }

  useEffect(() => {
    load();
    // Only reload when the application changes; the buttons below reload after each step
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId]);

  async function call(path: string, init: RequestInit, okText: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(path, { credentials: "same-origin", ...init });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ kind: "error", text: body.message ?? "Something went wrong" });
      } else {
        setMessage({ kind: "ok", text: okText });
        if (body.verification) setDomain(body.customDomain ?? "");
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  const status = state?.customDomainStatus ?? null;
  const hasDomain = Boolean(state?.customDomain);

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-1">
        <CardTitle>Custom domain</CardTitle>
        <CardDescription>Serve these pages from your own domain instead of the daywalker.host address.</CardDescription>
      </CardHeader>
      <div className="space-y-4 p-4 text-sm">
        {!hasDomain && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              call(base, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ domain }) }, "Domain saved. Now add the TXT record.");
            }}
          >
            <input className={inputClass} placeholder="shop.example.com" value={domain} onChange={(e) => setDomain(e.target.value)} />
            <Button type="submit" disabled={busy || !domain.trim()}>Set domain</Button>
          </form>
        )}

        {hasDomain && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-white">{state?.customDomain}</span>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => call(base, { method: "DELETE" }, "Custom domain removed.")}
              >
                Remove
              </Button>
            </div>
            {status && STEPS[status] && <p className="text-slate-300">{STEPS[status]}</p>}

            {status === "PENDING" && state?.verification && (
              <div className="space-y-1 rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-300">
                <div>Type: {state.verification.recordType}</div>
                <div className="break-all">Name: {state.verification.name}</div>
                <div className="break-all">Value: {state.verification.value}</div>
              </div>
            )}

            {status === "PENDING" && (
              <Button disabled={busy} onClick={() => call(`${base}/verify`, { method: "POST" }, "Domain verified.")}>
                Check DNS
              </Button>
            )}
            {status === "VERIFIED" && (
              <Button
                disabled={busy}
                onClick={() => call(`${base}/certificate`, { method: "POST" }, "Certificate requested.")}
              >
                Request certificate
              </Button>
            )}
            {status === "VERIFIED" && (
              <Button disabled={busy} onClick={() => call(`${base}/activate`, { method: "POST" }, "Domain is live.")}>
                Activate domain
              </Button>
            )}
          </>
        )}

        {message && (
          <p className={message.kind === "ok" ? "text-emerald-400" : "text-red-400"}>{message.text}</p>
        )}
      </div>
    </Card>
  );
}
