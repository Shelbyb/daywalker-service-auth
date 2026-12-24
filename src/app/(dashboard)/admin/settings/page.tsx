"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCreditCard,
  faKey,
  faLock,
  faCircleCheck,
  faCircleExclamation,
  faEye,
  faEyeSlash,
  faBolt,
  faRotate,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { useSettingsStore } from "@/lib/stores/useSettingsStore";
import { EmailSettingsCard } from "@/components/admin/EmailSettingsCard";
import { RetentionSettingsCard } from "@/components/admin/RetentionSettingsCard";
import { SignupSettingsCard } from "@/components/admin/SignupSettingsCard";
import { TwilioSettingsCard } from "@/components/admin/TwilioSettingsCard";
import { StripeWebhookTabs } from "@/components/admin/StripeWebhookTabs";

export default function AdminSettingsPage() {
  const {
    publishableKey,
    secretKey,
    currency,
    testMode,
    isLoading,
    isSaving,
    saveSuccess,
    errorMessage,
    setPublishableKey,
    setSecretKey,
    setCurrency,
    setIsLoading,
    setIsSaving,
    setSaveSuccess,
    setErrorMessage,
    setAllSettings,
  } = useSettingsStore();

  const [hasSecretKey, setHasSecretKey] = useState(false);
  const [hasWebhookSecret, setHasWebhookSecret] = useState(false);
  const [hasConnectWebhookSecret, setHasConnectWebhookSecret] = useState(false);
  const [connectWebhookSecretMasked, setConnectWebhookSecretMasked] = useState("");
  const [secretKeyMasked, setSecretKeyMasked] = useState("");
  const [webhookSecretMasked, setWebhookSecretMasked] = useState("");
  const [showSecretKey, setShowSecretKey] = useState(false);

  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    details?: any;
  } | null>(null);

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
        setHasConnectWebhookSecret(data.settings.stripe_has_connect_webhook_secret);
        setConnectWebhookSecretMasked(data.settings.stripe_connect_webhook_secret_masked || "");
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

        {/* Webhook endpoints, one tab per Stripe webhook */}
        <div className="space-y-6">
          <StripeWebhookTabs
            hasPlatformSecret={hasWebhookSecret}
            platformSecretMasked={webhookSecretMasked}
            hasConnectSecret={hasConnectWebhookSecret}
            connectSecretMasked={connectWebhookSecretMasked}
            onSaved={loadSettings}
          />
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
