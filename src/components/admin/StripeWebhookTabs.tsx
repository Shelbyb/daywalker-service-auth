"use client";

import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy, faCheck, faLock, faEye, faEyeSlash } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type WebhookKind = "platform" | "connect";

interface StripeWebhookTabsProps {
  hasPlatformSecret: boolean;
  platformSecretMasked: string;
  hasConnectSecret: boolean;
  connectSecretMasked: string;
  onSaved: () => void;
}

const WEBHOOKS: Record<
  WebhookKind,
  {
    label: string;
    path: string;
    field: "stripe_webhook_secret" | "stripe_connect_webhook_secret";
    description: string;
    events: string[];
  }
> = {
  platform: {
    label: "Platform account",
    path: "/api/v1/webhooks/stripe",
    field: "stripe_webhook_secret",
    description: "Events on your own Stripe account. In Stripe, choose Events on your account.",
    events: [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "customer.subscription.updated",
      "customer.subscription.deleted",
    ],
  },
  connect: {
    label: "Connect accounts",
    path: "/api/v1/webhooks/stripe-connect",
    field: "stripe_connect_webhook_secret",
    description: "Events on connected accounts. In Stripe, choose Events on Connected accounts.",
    events: ["checkout.session.completed", "customer.subscription.updated", "customer.subscription.deleted"],
  },
};

export function StripeWebhookTabs({
  hasPlatformSecret,
  platformSecretMasked,
  hasConnectSecret,
  connectSecretMasked,
  onSaved,
}: StripeWebhookTabsProps) {
  const [active, setActive] = useState<WebhookKind>("platform");
  const [values, setValues] = useState<Record<WebhookKind, string>>({ platform: "", connect: "" });
  const [showSecret, setShowSecret] = useState<Record<WebhookKind, boolean>>({ platform: false, connect: false });
  const [savingKind, setSavingKind] = useState<WebhookKind | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState<WebhookKind | null>(null);

  const has: Record<WebhookKind, boolean> = { platform: hasPlatformSecret, connect: hasConnectSecret };
  const masked: Record<WebhookKind, string> = { platform: platformSecretMasked, connect: connectSecretMasked };
  const hook = WEBHOOKS[active];

  const copyUrl = (kind: WebhookKind) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    navigator.clipboard.writeText(`${origin}${WEBHOOKS[kind].path}`);
    setCopied(kind);
    setTimeout(() => setCopied(null), 2000);
  };

  const saveSecret = async (kind: WebhookKind) => {
    const value = values[kind].trim();
    if (!value) {
      setMessage({ tone: "error", text: "Paste the signing secret (whsec_...) first." });
      return;
    }
    setSavingKind(kind);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [WEBHOOKS[kind].field]: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to save the signing secret");
      setValues((v) => ({ ...v, [kind]: "" }));
      setMessage({ tone: "ok", text: `${WEBHOOKS[kind].label} signing secret saved.` });
      onSaved();
    } catch (err: any) {
      setMessage({ tone: "error", text: err.message });
    } finally {
      setSavingKind(null);
    }
  };

  return (
    <Card className="border-slate-800 bg-slate-900/60">
      <CardHeader>
        <CardTitle>Webhook Endpoints</CardTitle>
        <CardDescription>Add one endpoint per kind of event in Stripe, then save its signing secret here.</CardDescription>
      </CardHeader>

      <div className="p-6 pt-0 space-y-4 text-xs">
        <div role="tablist" className="flex gap-1 border-b border-slate-800">
          {(Object.keys(WEBHOOKS) as WebhookKind[]).map((kind) => (
            <button
              key={kind}
              role="tab"
              aria-selected={active === kind}
              onClick={() => {
                setActive(kind);
                setMessage(null);
              }}
              className={`px-3 py-2 -mb-px border-b-2 text-xs font-semibold transition-colors ${
                active === kind
                  ? "border-indigo-400 text-white"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {WEBHOOKS[kind].label}
              {has[kind] ? <span className="ml-2 text-[10px] text-emerald-400">saved</span> : null}
            </button>
          ))}
        </div>

        <p className="text-slate-400 leading-relaxed">{hook.description}</p>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Endpoint URL
          </label>
          <div className="flex items-center space-x-2 p-2 rounded-lg bg-slate-950 border border-slate-800">
            <code className="flex-1 font-mono text-[11px] text-indigo-400 break-all">
              {typeof window !== "undefined" ? window.location.origin : "https://auth.daywalker.dev"}
              {hook.path}
            </code>
            <button
              type="button"
              onClick={() => copyUrl(active)}
              className="text-slate-400 hover:text-white transition-colors"
              title="Copy endpoint URL"
            >
              {copied === active ? (
                <FontAwesomeIcon icon={faCheck} className="h-4 w-4 text-emerald-400" />
              ) : (
                <FontAwesomeIcon icon={faCopy} className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
            Events to send
          </label>
          <ul className="space-y-1 text-slate-300 list-disc list-inside">
            {hook.events.map((e) => (
              <li key={e}>
                <code className="font-mono text-slate-400">{e}</code>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Signing secret (whsec_...)
            </label>
            {has[active] && (
              <span className="text-[10px] text-emerald-400 font-mono">Current: {masked[active]}</span>
            )}
          </div>
          <div className="relative">
            <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type={showSecret[active] ? "text" : "password"}
              placeholder={has[active] ? "Enter a new signing secret to replace..." : "whsec_..."}
              value={values[active]}
              onChange={(e) => setValues((v) => ({ ...v, [active]: e.target.value }))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-10 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowSecret((s) => ({ ...s, [active]: !s[active] }))}
              className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
            >
              <FontAwesomeIcon icon={showSecret[active] ? faEyeSlash : faEye} className="h-4 w-4" />
            </button>
          </div>
        </div>

        {message && (
          <div
            className={`p-3 rounded-lg border text-[11px] ${
              message.tone === "ok"
                ? "bg-emerald-950/60 border-emerald-800 text-emerald-300"
                : "bg-rose-950/60 border-rose-800 text-rose-300"
            }`}
          >
            {message.text}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-slate-800">
          <Button
            type="button"
            isLoading={savingKind === active}
            onClick={() => saveSecret(active)}
            className="text-xs"
          >
            Save {WEBHOOKS[active].label} secret
          </Button>
        </div>
      </div>
    </Card>
  );
}
