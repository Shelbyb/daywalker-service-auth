"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCreditCard,
  faKey,
  faLock,
  faGlobe,
  faCircleCheck,
  faCircleExclamation,
  faEye,
  faEyeSlash,
  faBolt,
  faRotate,
  faCopy,
  faCheck,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { useSettingsStore } from "@/lib/stores/useSettingsStore";
import { EmailSettingsCard } from "@/components/admin/EmailSettingsCard";
import { RetentionSettingsCard } from "@/components/admin/RetentionSettingsCard";
import { SignupSettingsCard } from "@/components/admin/SignupSettingsCard";
import { TwilioSettingsCard } from "@/components/admin/TwilioSettingsCard";

export default function AdminSettingsPage() {
  const {
    publishableKey,
    secretKey,
    webhookSecret,
    currency,
    testMode,
    isLoading,
    isSaving,
    saveSuccess,
    errorMessage,
    setPublishableKey,
    setSecretKey,
    setWebhookSecret,
    setCurrency,
    setTestMode,
    setIsLoading,
    setIsSaving,
    setSaveSuccess,
    setErrorMessage,
    setAllSettings,
  } = useSettingsStore();

  const [hasSecretKey, setHasSecretKey] = useState(false);
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [secretKeyMasked, setSecretKeyMasked] = useState("");
  const [webhookSecretMasked, setWebhookSecretMasked] = useState("");
  const [showSecretKey, setShowSecretKey] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);

  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    details?: any;
  } | null>(null);

  const [copiedUrl, setCopiedUrl] = useState(false);

  // Fetch current settings from backend
  const loadSettings = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/v1/admin/settings");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to load system settings");
      }

      if (data.settings) {
        setAllSettings({
          publishableKey: data.settings.stripe_publishable_key,
          currency: data.settings.stripe_currency,
          testMode: data.settings.stripe_test_mode,
        });
        setHasSecretKey(data.settings.stripe_has_secret_key);
        setHasWebhookSecret(data.settings.stripe_has_webhook_secret);
        setSecretKeyMasked(data.settings.stripe_secret_key_masked || "");
        setWebhookSecretMasked(data.settings.stripe_webhook_secret_masked || "");
      }
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    setErrorMessage(null);
    setTestResult(null);

    try {
      const payload: any = {
        stripe_publishable_key: publishableKey,
        stripe_currency: currency,
        stripe_test_mode: testMode,
      };

      if (secretKey.trim()) {
        payload.stripe_secret_key = secretKey.trim();
      }
      if (webhookSecret.trim()) {
        payload.stripe_webhook_secret = webhookSecret.trim();
      }

      const res = await fetch("/api/v1/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to save settings");
      }

      setSaveSuccess(true);
      setSecretKey("");
      setWebhookSecret("");
      await loadSettings();
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test_connection",
          stripe_secret_key: secretKey.trim() || undefined,
          stripe_test_mode: testMode,
        }),
      });

      const data = await res.json();
      setTestResult({
        success: res.ok,
        message: data.message || (res.ok ? "Connection test passed" : "Connection failed"),
        details: data.details,
      });
    } catch (err: any) {
      setTestResult({
        success: false,
        message: `Connection error: ${err.message}`,
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleCopyWebhookUrl = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/api/v1/webhooks/stripe`;
    navigator.clipboard.writeText(url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center space-x-2">
            <FontAwesomeIcon icon={faCreditCard} className="h-6 w-6 text-indigo-400" />
            <span>Platform Settings</span>
          </h1>
          <p className="text-sm text-slate-400">
            Payments (Stripe), outgoing email (SMTP), and data retention.
          </p>
        </div>

        <Button
          variant="outline"
          onClick={loadSettings}
          disabled={isLoading || isSaving}
          className="text-xs"
        >
          <FontAwesomeIcon icon={faRotate} className={`mr-1.5 h-3.5 w-3.5 ${isLoading ? "animate-spin text-indigo-400" : ""}`} />
          Reload Settings
        </Button>
      </div>

      {/* Success / Error Banners */}
      {saveSuccess && (
        <div className="flex items-center space-x-2 rounded-lg bg-emerald-950/80 border border-emerald-800 p-4 text-xs text-emerald-300 animate-in fade-in">
          <FontAwesomeIcon icon={faCircleCheck} className="h-5 w-5 text-emerald-400 shrink-0" />
          <span>Stripe payment gateway configurations saved and securely encrypted.</span>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-center space-x-2 rounded-lg bg-rose-950/80 border border-rose-800 p-4 text-xs text-rose-300">
          <FontAwesomeIcon icon={faCircleExclamation} className="h-5 w-5 text-rose-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Settings Form */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="border-slate-800 bg-slate-900/60">
            <CardHeader>
              <CardTitle>Stripe Credentials & Mode</CardTitle>
              <CardDescription>
                Keys are stored encrypted using AES-256-GCM authenticated cipher.
              </CardDescription>
            </CardHeader>

            <form onSubmit={handleSave} className="space-y-5 p-6 pt-0">
              <div className="p-3.5 rounded-lg border border-slate-800 bg-slate-950 text-[11px] text-slate-400">
                <span className="font-semibold text-white">Test vs. live mode</span> follows your secret key:
                {" "}<code className="font-mono">sk_test_…</code> uses Stripe&apos;s sandbox,{" "}
                <code className="font-mono">sk_live_…</code> charges real cards. Users only receive access after
                Stripe confirms payment via the webhook below.
              </div>

              {/* Publishable Key */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Stripe Publishable Key (pk_...)
                </label>
                <div className="relative">
                  <FontAwesomeIcon icon={faKey} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder="pk_test_51MockStripePublishableKey..."
                    value={publishableKey}
                    onChange={(e) => setPublishableKey(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Secret Key */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Stripe Secret Key (sk_...)
                  </label>
                  {hasSecretKey && (
                    <span className="text-[10px] text-emerald-400 font-mono">
                      Current: {secretKeyMasked}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <FontAwesomeIcon icon={faLock} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type={showSecretKey ? "text" : "password"}
                    placeholder={hasSecretKey ? "Enter new key to replace existing..." : "sk_test_..."}
                    value={secretKey}
                    onChange={(e) => setSecretKey(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-10 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecretKey(!showSecretKey)}
                    className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
                  >
                    {showSecretKey ? <FontAwesomeIcon icon={faEyeSlash} className="h-4 w-4" /> : <FontAwesomeIcon icon={faEye} className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Webhook Secret */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">
                    Stripe Webhook Signing Secret (whsec_...)
                  </label>
                  {hasWebhookSecret && (
                    <span className="text-[10px] text-emerald-400 font-mono">
                      Current: {webhookSecretMasked}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <FontAwesomeIcon icon={faGlobe} className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type={showWebhookSecret ? "text" : "password"}
                    placeholder={hasWebhookSecret ? "Enter new webhook secret to replace..." : "whsec_..."}
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-10 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                    className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
                  >
                    {showWebhookSecret ? <FontAwesomeIcon icon={faEyeSlash} className="h-4 w-4" /> : <FontAwesomeIcon icon={faEye} className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Billing Currency */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Default Billing Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="usd">USD — United States Dollar ($)</option>
                  <option value="eur">EUR — Euro (€)</option>
                  <option value="gbp">GBP — British Pound (£)</option>
                  <option value="cad">CAD — Canadian Dollar (CA$)</option>
                  <option value="aud">AUD — Australian Dollar (AU$)</option>
                  <option value="jpy">JPY — Japanese Yen (¥)</option>
                </select>
              </div>

              {/* Form Actions */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestConnection}
                  disabled={isTesting || (!hasSecretKey && !secretKey)}
                  className="text-xs text-indigo-300 border-indigo-900/60 hover:bg-indigo-950/40"
                >
                  <FontAwesomeIcon icon={faBolt} className={`mr-1.5 h-3.5 w-3.5 ${isTesting ? "animate-spin text-indigo-400" : ""}`} />
                  {isTesting ? "Testing Gateway..." : "Test Stripe Connection"}
                </Button>

                <Button type="submit" isLoading={isSaving} className="text-xs">
                  Save Stripe Settings
                </Button>
              </div>
            </form>
          </Card>

          {/* Test Result Display */}
          {testResult && (
            <div
              className={`p-4 rounded-xl border text-xs animate-in fade-in ${
                testResult.success
                  ? "bg-emerald-950/60 border-emerald-800 text-emerald-300"
                  : "bg-rose-950/60 border-rose-800 text-rose-300"
              }`}
            >
              <div className="flex items-center space-x-2 font-semibold mb-1">
                {testResult.success ? (
                  <FontAwesomeIcon icon={faCircleCheck} className="h-4 w-4 text-emerald-400" />
                ) : (
                  <FontAwesomeIcon icon={faCircleExclamation} className="h-4 w-4 text-rose-400" />
                )}
                <span>{testResult.message}</span>
              </div>
              {testResult.details && (
                <div className="mt-2 p-2.5 rounded bg-slate-950/80 border border-slate-800/80 font-mono text-[11px] text-slate-300">
                  <div>Gateway: {testResult.details.gateway}</div>
                  <div>Mode: {testResult.details.mode}</div>
                  <div>Latency: {testResult.details.latencyMs}ms</div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Info & Webhook Setup Card */}
        <div className="space-y-6">
          <Card className="border-slate-800 bg-slate-900/60">
            <CardHeader>
              <CardTitle>Webhook Integration</CardTitle>
              <CardDescription>
                Register this endpoint in your Stripe Dashboard under Developers → Webhooks.
              </CardDescription>
            </CardHeader>

            <div className="p-6 pt-0 space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                  Stripe Webhook Endpoint
                </label>
                <div className="flex items-center space-x-2 p-2 rounded-lg bg-slate-950 border border-slate-800">
                  <code className="flex-1 font-mono text-[11px] text-indigo-400 break-all">
                    /api/v1/webhooks/stripe
                  </code>
                  <button
                    onClick={handleCopyWebhookUrl}
                    className="text-slate-400 hover:text-white transition-colors"
                    title="Copy Endpoint"
                  >
                    {copiedUrl ? <FontAwesomeIcon icon={faCheck} className="h-4 w-4 text-emerald-400" /> : <FontAwesomeIcon icon={faCopy} className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                  Supported Events
                </label>
                <ul className="space-y-1.5 text-slate-300 list-disc list-inside">
                  <li><code className="font-mono text-slate-400">checkout.session.completed</code></li>
                  <li><code className="font-mono text-slate-400">checkout.session.async_payment_succeeded</code></li>
                  <li><code className="font-mono text-slate-400">customer.subscription.updated</code></li>
                  <li><code className="font-mono text-slate-400">customer.subscription.deleted</code></li>
                </ul>
              </div>

              <div className="p-3 rounded-lg bg-indigo-950/40 border border-indigo-900/60 text-slate-300 text-[11px] leading-relaxed">
                <span className="font-semibold text-indigo-300">Security Notice: </span>
                Every webhook is rejected unless its <code className="font-mono">Stripe-Signature</code> header verifies against your Webhook Signing Secret.
              </div>
            </div>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <EmailSettingsCard />
        </div>
        <RetentionSettingsCard />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <TwilioSettingsCard />
        </div>
        <SignupSettingsCard />
      </div>
    </div>
  );
}
