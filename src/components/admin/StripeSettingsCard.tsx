"use client";

import { useState, type ReactNode } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy, faCheck, faLock, faEye, faEyeSlash } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type WebhookKind = "platform" | "connect";
type StripeTab = "credentials" | WebhookKind;

interface StripeSettingsCardProps {
  /** Credentials form and test result, rendered in the first tab. */
  credentials: ReactNode;
  hasPlatformSecret: boolean;
  platformSecretMasked: string;
  hasConnectSecret: boolean;
  connectSecretMasked: string;
  onSaved: () => void;
}

const TAB_LABELS: Record<StripeTab, string> = {
  credentials: "Credentials & Mode",
  platform: "Platform Account Webhook",
  connect: "Connect Accounts Webhook",
};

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

const TABS: StripeTab[] = ["credentials", "platform", "connect"];

export function StripeSettingsCard({
  credentials,
  hasPlatformSecret,
  platformSecretMasked,
  hasConnectSecret,
  connectSecretMasked,
  onSaved,
}: StripeSettingsCardProps) {
  const [active, setActive] = useState<StripeTab>("credentials");
  const [values, setValues] = useState<Record<WebhookKind, string>>({ platform: "", connect: "" });
  const [showSecret, setShowSecret] = useState<Record<WebhookKind, boolean>>({ platform: false, connect: false });
  const [savingKind, setSavingKind] = useState<WebhookKind | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState<WebhookKind | null>(null);

  const has: Record<WebhookKind, boolean> = { platform: hasPlatformSecret, connect: hasConnectSecret };
  const masked: Record<WebhookKind, string> = { platform: platformSecretMasked, connect: connectSecretMasked };
  const isWebhookTab = active !== "credentials";
  const kind = active as WebhookKind;

  const selectTab = (tab: StripeTab) => {
    setActive(tab);
    setMessage(null);
  };

  const copyUrl = (k: WebhookKind) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    navigator.clipboard.writeText(`${origin}${WEBHOOKS[k].path}`);
    setCopied(k);
    setTimeout(() => setCopied(null), 2000);
  };

  const saveSecret = async (k: WebhookKind) => {
    const value = values[k].trim();
    if (!value) {
      setMessage({ tone: "error", text: "Paste the signing secret (whsec_...) first." });
      return;
    }
    setSavingKind(k);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [WEBHOOKS[k].field]: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to save the signing secret");
      setValues((v) => ({ ...v, [k]: "" }));
      setMessage({ tone: "ok", text: `${WEBHOOKS[k].label} signing secret saved.` });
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
        <CardTitle>Stripe</CardTitle>
        <CardDescription>Keys, webhook endpoints and signing secrets for payments.</CardDescription>
      </CardHeader>

      <div className="p-6 pt-0 space-y-4 text-xs">
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-slate-800">
          {TABS.map((tab) => {
            const saved = tab !== "credentials" && has[tab as WebhookKind];
            return (
              <button
                key={tab}
                role="tab"
                aria-selected={active === tab}
                onClick={() => selectTab(tab)}
                className={`px-3 py-2 -mb-px border-b-2 text-xs font-semibold transition-colors ${
                  active === tab
                    ? "border-indigo-400 text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                {TAB_LABELS[tab]}
                {saved ? <span className="ml-2 text-[10px] text-emerald-400">saved</span> : null}
              </button>
            );
          })}
        </div>

        {active === "credentials" && credentials}

        {isWebhookTab && (
          <>
            <p className="text-slate-400 leading-relaxed">{WEBHOOKS[kind].description}</p>

            <div>
              <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                Endpoint URL
              </label>
              <div className="flex items-center space-x-2 p-2 rounded-lg bg-slate-950 border border-slate-800">
                <code className="flex-1 font-mono text-[11px] text-indigo-400 break-all">
                  {typeof window !== "undefined" ? window.location.origin : "https://auth.daywalker.dev"}
                  {WEBHOOKS[kind].path}
                </code>
                <button
                  type="button"
                  onClick={() => copyUrl(kind)}
                  className="text-slate-400 hover:text-white transition-colors"
                  title="Copy endpoint URL"
                >
                  {copied === kind ? (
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
                {WEBHOOKS[kind].events.map((e) => (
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
                {has[kind] && (
                  <span className="text-[10px] text-emerald-400 font-mono">Current: {masked[kind]}</span>
                )}
              </div>
              <div className="relative">
                <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type={showSecret[kind] ? "text" : "password"}
                  placeholder={has[kind] ? "Enter a new signing secret to replace..." : "whsec_..."}
                  value={values[kind]}
                  onChange={(e) => setValues((v) => ({ ...v, [kind]: e.target.value }))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-10 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((s) => ({ ...s, [kind]: !s[kind] }))}
                  className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
                >
                  <FontAwesomeIcon icon={showSecret[kind] ? faEyeSlash : faEye} className="h-4 w-4" />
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
                isLoading={savingKind === kind}
                onClick={() => saveSecret(kind)}
                className="text-xs"
              >
                Save {WEBHOOKS[kind].label} secret
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
