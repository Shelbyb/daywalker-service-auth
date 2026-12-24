"use client";

import { use, useEffect, useState } from "react";
import { Storefront, type StorefrontData } from "@/components/storefront/Storefront";
import { CheckoutView, OrderCompleteView } from "@/components/storefront/OrderViews";
import "@/components/storefront/storefront.css";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type Draft = { displayName: string; primaryColor: string; accentColor: string };
type PreviewView = "store" | "checkout" | "complete";
type Addresses = { url: string; services: Array<{ name: string; slug: string; url: string | null }> };
const VIEWS: Array<{ id: PreviewView; label: string }> = [
  { id: "store", label: "Storefront" },
  { id: "checkout", label: "Checkout" },
  { id: "complete", label: "Order complete" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none";

/**
 * Storefront editor for one application. Changes show in the preview as they're made; nothing is saved
 * until Save is pressed. The preview is inert, so buyers' actions (such as checkout) can't run from it.
 */
export default function StorefrontEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<StorefrontData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<PreviewView>("store");
  const [addresses, setAddresses] = useState<Addresses | null>(null);

  useEffect(() => {
    fetch(`/api/v1/applications/${id}/hosted`, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => body && setAddresses({ url: body.url, services: body.services ?? [] }))
      .catch(() => setAddresses(null));
  }, [id]);

  useEffect(() => {
    (async () => {
      try {
        const appRes = await fetch(`/api/v1/applications/${id}`, { credentials: "same-origin" });
        if (!appRes.ok) throw new Error("Could not load the application");
        const appBody = await appRes.json();
        const uuid: string = appBody.application?.uuid ?? appBody.uuid;
        const storeRes = await fetch(`/api/v1/apps/${uuid}/storefront`);
        if (!storeRes.ok) throw new Error("Could not load the storefront");
        const store = (await storeRes.json()) as StorefrontData;
        setData(store);
        const start: Draft = {
          displayName: store.branding.displayName,
          primaryColor: store.branding.primaryColor ?? "#1f2937",
          accentColor: store.branding.accentColor ?? "#2563eb",
        };
        setDraft(start);
        setSaved(start);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the storefront");
      }
    })();
  }, [id]);

  if (error) return <p role="alert" className="p-6 text-sm text-red-400">{error}</p>;
  if (!data || !draft || !saved) return <p className="p-6 text-sm text-slate-400">Loading storefront…</p>;

  const colorsValid = HEX.test(draft.primaryColor) && HEX.test(draft.accentColor);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const previewData: StorefrontData = {
    ...data,
    branding: {
      ...data.branding,
      displayName: draft.displayName || data.branding.displayName,
      primaryColor: colorsValid ? draft.primaryColor : data.branding.primaryColor,
      accentColor: colorsValid ? draft.accentColor : data.branding.accentColor,
    },
  };

  async function save() {
    if (!draft || !colorsValid) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/applications/${id}/branding`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not save");
      setSaved(draft);
      setNotice("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 p-6 lg:grid-cols-[320px_1fr]">
      <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Addresses</CardTitle>
          <CardDescription>Where buyers reach this application and its services.</CardDescription>
        </CardHeader>
        <div className="space-y-3 p-4 text-sm">
          {addresses ? (
            <>
              <div>
                <p className="text-xs font-semibold text-slate-300">Application</p>
                <a href={addresses.url} target="_blank" rel="noreferrer" className="break-all font-mono text-indigo-400 hover:text-indigo-300">
                  {addresses.url}
                </a>
              </div>
              {addresses.services.map((service) => (
                <div key={service.slug}>
                  <p className="text-xs font-semibold text-slate-300">{service.name}</p>
                  {service.url ? (
                    <a href={service.url} target="_blank" rel="noreferrer" className="break-all font-mono text-indigo-400 hover:text-indigo-300">
                      {service.url}
                    </a>
                  ) : (
                    <p className="text-xs text-slate-500">No address yet</p>
                  )}
                </div>
              ))}
            </>
          ) : (
            <p className="text-slate-400">Addresses are unavailable right now.</p>
          )}
        </div>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Storefront</CardTitle>
          <CardDescription>Changes appear in the preview as you make them. Save when you&apos;re done.</CardDescription>
        </CardHeader>
        <div className="space-y-4 p-4">
          <label className="block text-xs font-semibold text-slate-300">
            Display name
            <input className={inputClass} value={draft.displayName} maxLength={100} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
          </label>
          <label className="block text-xs font-semibold text-slate-300">
            Primary color
            <input className={inputClass} value={draft.primaryColor} onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })} />
          </label>
          <label className="block text-xs font-semibold text-slate-300">
            Accent color
            <input className={inputClass} value={draft.accentColor} onChange={(e) => setDraft({ ...draft, accentColor: e.target.value })} />
          </label>
          {!colorsValid && <p className="text-xs text-amber-400">Colors must be six-digit hex values, such as #2563eb.</p>}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          {notice && <p role="status" className="text-xs text-emerald-400">{notice}</p>}
          <Button onClick={save} disabled={!dirty || !colorsValid || busy} isLoading={busy} className="w-full">
            Save changes
          </Button>
        </div>
      </Card>
      </div>

      <div>
        <p className="mb-2 text-xs text-slate-400">Preview (not saved)</p>
        <div role="tablist" aria-label="Preview page" className="mb-2 flex gap-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              onClick={() => setView(v.id)}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${view === v.id ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-200"}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="rounded-xl border border-slate-800 bg-white p-4 text-slate-900" inert>
          {view === "store" && <Storefront data={previewData} apiBase="" accessToken={null} />}
          {view === "checkout" && <CheckoutView data={previewData} planId={previewData.plans[0]?.id ?? null} interval="month" preview />}
          {view === "complete" && <OrderCompleteView data={previewData} />}
        </div>
      </div>
    </div>
  );
}
