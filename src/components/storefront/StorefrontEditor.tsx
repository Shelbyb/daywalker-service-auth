"use client";

import { useEffect, useState } from "react";
import { Storefront, type StorefrontData } from "@/components/storefront/Storefront";
import { CheckoutView, OrderCompleteView } from "@/components/storefront/OrderViews";
import "@/components/storefront/storefront.css";
import { CustomDomainCard } from "@/components/storefront/CustomDomainCard";
import { PlanMatrixCard } from "@/components/storefront/PlanMatrixCard";
import { PlansCard } from "@/components/storefront/PlansCard";
import { STYLE_PRESETS, STYLE_PRESET_LABELS, resolveStylePreset, type StylePreset } from "@/lib/storefront-presets";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";

type Draft = { displayName: string; primaryColor: string; accentColor: string; stylePreset: StylePreset };
type PreviewView = "store" | "checkout" | "complete";
type FeatureDraft = { displayName: string; description: string; key: string };
type Addresses = { url: string; previewUrl: string; services: Array<{ name: string; slug: string; url: string | null }> };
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
 * until Save draft is pressed, and buyers see changes only after Publish. The preview is inert, so buyers' actions (such as checkout) can't run from it.
 */
export function StorefrontEditor({ id }: { id: string }) {
  const [data, setData] = useState<StorefrontData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<PreviewView>("store");
  const [addresses, setAddresses] = useState<Addresses | null>(null);
  const [features, setFeatures] = useState<FeatureDraft[] | null>(null);
  const [plans, setPlans] = useState<Array<{ id: string; name: string }> | null>(null);
  const [assignments, setAssignments] = useState<Record<string, string[]> | null>(null);
  const [featuresSaved, setFeaturesSaved] = useState<string>("[]");
  const [logoBusy, setLogoBusy] = useState(false);


  useEffect(() => {
    fetch(`/api/v1/applications/${id}/hosted`, { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => body && setAddresses({ url: body.url, previewUrl: body.previewUrl, services: body.services ?? [] }))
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
        const draftRes = await fetch(`/api/v1/applications/${id}/draft`, { credentials: "same-origin" });
        if (!draftRes.ok) throw new Error("Could not load the draft");
        const { draft: d } = (await draftRes.json()) as {
          draft: { displayName: string; primaryColor: string | null; accentColor: string | null; stylePreset: string | null; logoUrl: string | null; logoBlurDataUrl: string | null; features: FeatureDraft[] };
        };
        // The editor edits the draft; the plans come from the live storefront
        setData({
          ...store,
          branding: { ...store.branding, displayName: d.displayName, primaryColor: d.primaryColor, accentColor: d.accentColor, stylePreset: resolveStylePreset(d.stylePreset), logoUrl: d.logoUrl, logoBlurDataUrl: d.logoBlurDataUrl },
        });
        const start: Draft = {
          displayName: d.displayName,
          primaryColor: d.primaryColor ?? "#1f2937",
          accentColor: d.accentColor ?? "#2563eb",
          stylePreset: resolveStylePreset(d.stylePreset),
        };
        setDraft(start);
        setSaved(start);
        const list: FeatureDraft[] = d.features.map((f) => ({ displayName: f.displayName, description: f.description, key: f.key }));
        setFeatures(list);
        setFeaturesSaved(JSON.stringify(list));
        const [plansRes, assignRes] = await Promise.all([
          fetch(`/api/v1/applications/${id}/plans`, { credentials: "same-origin" }),
          fetch(`/api/v1/applications/${id}/plan-features`, { credentials: "same-origin" }),
        ]);
        if (plansRes.ok) setPlans(((await plansRes.json()).plans ?? []) as Array<{ id: string; name: string }>);
        if (assignRes.ok) setAssignments(((await assignRes.json()).assignments ?? {}) as Record<string, string[]>);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the storefront");
      }
    })();
  }, [id]);

  /** Saves the draft: text, colors and features. Buyers don't see it until it's published. */
  async function saveDraftChanges(): Promise<boolean> {
    if (!draft || !features || !colorsValid) return false;
    const res = await fetch(`/api/v1/applications/${id}/draft`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ displayName: draft.displayName, primaryColor: draft.primaryColor, accentColor: draft.accentColor, stylePreset: draft.stylePreset, features }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || "Could not save the draft");
    setSaved(draft);
    setFeaturesSaved(JSON.stringify(features));
    return true;
  }

  async function save() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (await saveDraftChanges()) setNotice("Draft saved. Publish to show it on the live storefront.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the draft");
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await saveDraftChanges();
      const res = await fetch(`/api/v1/applications/${id}/draft/publish`, { method: "POST", credentials: "same-origin" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Could not publish");
      setNotice("Published. The live storefront now shows this draft.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish");
    } finally {
      setBusy(false);
    }
  }

  // Uploads go straight to storage: request a signed URL, PUT the file, then confirm it. The logo is saved on confirm.
  async function uploadLogo(file: File) {
    setError(null);
    setNotice(null);
    setLogoBusy(true);
    try {
      const presign = await fetch(`/api/v1/applications/${id}/branding/logo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
      });
      const signed = await presign.json().catch(() => ({}));
      if (!presign.ok) throw new Error(signed.message || "Could not start the upload");

      const put = await fetch(signed.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("The logo upload failed");

      const confirm = await fetch(`/api/v1/applications/${id}/branding/logo/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ key: signed.key }),
      });
      const confirmed = await confirm.json().catch(() => ({}));
      if (!confirm.ok) throw new Error(confirmed.message || "Could not save the logo");

      const branding = confirmed.branding;
      setData((current) =>
        current ? { ...current, branding: { ...current.branding, logoUrl: branding.logoUrl, logoBlurDataUrl: branding.logoBlurDataUrl ?? null } } : current
      );
      setNotice("Logo added to the draft. Publish to put it on the live storefront.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the logo");
    } finally {
      setLogoBusy(false);
    }
  }

  // Only a failed load replaces the editor; a failed save shows inline, where the user can retry
  if (error && !data) return <p role="alert" className="p-6 text-sm text-red-400">{error}</p>;
  if (!data || !draft || !saved) return <p className="p-6 text-sm text-slate-400">Loading storefront…</p>;

  const colorsValid = HEX.test(draft.primaryColor) && HEX.test(draft.accentColor);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved) || JSON.stringify(features) !== featuresSaved;

  const previewData: StorefrontData = {
    ...data,
    branding: {
      ...data.branding,
      displayName: draft.displayName || data.branding.displayName,
      primaryColor: colorsValid ? draft.primaryColor : data.branding.primaryColor,
      accentColor: colorsValid ? draft.accentColor : data.branding.accentColor,
      stylePreset: draft.stylePreset,
    },
  };

  // What the storefront would look like with the draft, including unsaved features. The preview page reads it.
  const livePreview: StorefrontData = {
    ...previewData,
    features: features ? features.map((f) => ({ displayName: f.displayName, description: f.description })) : previewData.features,
  };

  return (
    <div className="grid gap-6 p-6 lg:grid-cols-[340px_1fr] xl:grid-cols-[380px_1fr]">
      <div className="space-y-6">
      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Addresses</CardTitle>
          <CardDescription>Where buyers reach this application and its services.</CardDescription>
        </CardHeader>
        <div className="space-y-3 p-4 text-sm">
          {addresses ? (
            <>
              <div>
                <p className="text-xs font-semibold text-slate-300">Preview</p>
                <a href={`/applications/${id}/preview`} target="_blank" rel="noreferrer" className="break-all font-mono text-indigo-400 hover:text-indigo-300">
                  Open the draft preview
                </a>
                <p className="mt-2 text-xs font-semibold text-slate-300">Live on auth</p>
                <a href={addresses.previewUrl} target="_blank" rel="noreferrer" className="break-all font-mono text-slate-400 hover:text-slate-300">
                  {addresses.previewUrl}
                </a>
                <p className="mt-2 text-xs font-semibold text-slate-300">Public address</p>
                <a href={addresses.url} target="_blank" rel="noreferrer" className="break-all font-mono text-slate-400 hover:text-slate-300">
                  {addresses.url}
                </a>
              </div>
              {addresses.services.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-500">
                  No services linked yet. Once this application is linked to a service, its address appears here.
                </p>
              )}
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
      <CustomDomainCard applicationId={id} />
      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Logo</CardTitle>
          <CardDescription>PNG, JPEG or WebP, up to 2 MB. Added to the draft when the upload finishes; publish to go live.</CardDescription>
        </CardHeader>
        <div className="space-y-3 p-4 text-sm">
          {data.branding.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.branding.logoUrl} alt="" className="h-12 w-auto rounded bg-white p-1" />
          ) : (
            <div className="flex h-12 items-center justify-center rounded border border-dashed border-slate-700 text-xs text-slate-500">
              No logo yet
            </div>
          )}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={logoBusy}
            aria-label="Upload logo"
            className="block w-full text-xs text-slate-300"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadLogo(file);
              e.target.value = "";
            }}
          />
          {logoBusy && <p className="text-xs text-slate-400">Uploading…</p>}
        </div>
      </Card>
      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Features</CardTitle>
          <CardDescription>Shown to buyers on your storefront. The key is what your app checks; buyers never see it.</CardDescription>
        </CardHeader>
        <div className="space-y-3 p-4 text-sm">
          {features === null && <p className="text-slate-400">Loading features…</p>}
          {features?.length === 0 && (
            <p className="rounded-lg border border-dashed border-slate-700 p-3 text-xs text-slate-500">
              No features yet. Add one to let your app check what a buyer has access to.
            </p>
          )}
          {features?.map((f, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-slate-800 p-3">
              <input
                className={inputClass}
                placeholder="Name shown to buyers"
                aria-label={`Feature ${i + 1} name`}
                maxLength={80}
                value={f.displayName}
                onChange={(e) => setFeatures(features.map((x, j) => (j === i ? { ...x, displayName: e.target.value } : x)))}
              />
              <input
                className={inputClass}
                placeholder="Description (optional)"
                aria-label={`Feature ${i + 1} description`}
                maxLength={300}
                value={f.description}
                onChange={(e) => setFeatures(features.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
              />
              <input
                className={`${inputClass} font-mono`}
                placeholder="key, e.g. shop:premium:ai"
                aria-label={`Feature ${i + 1} key`}
                maxLength={120}
                value={f.key}
                onChange={(e) => setFeatures(features.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  className="text-xs text-rose-400 hover:text-rose-300"
                  onClick={() => setFeatures(features.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          {features && (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setFeatures([...features, { displayName: "", description: "", key: "" }])}
                disabled={features.length >= 50}
              >
                Add feature
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={save}
                disabled={busy || !dirty}
              >
                Save draft
              </Button>
            </div>
          )}
        </div>
      </Card>
      <PlansCard applicationId={id} onPlansChange={setPlans} />
      <PlanMatrixCard
        applicationId={id}
        features={(features ?? []).filter((f) => f.key.trim())}
        plans={plans}
        assignments={assignments}
        onAssignmentsChange={setAssignments}
      />
      <Card>
        <CardHeader className="flex-col items-start gap-1">
          <CardTitle>Storefront</CardTitle>
          <CardDescription>Changes appear in the preview as you make them. Save the draft, then publish it to the live storefront.</CardDescription>
        </CardHeader>
        <div className="space-y-4 p-4">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-300">Style</span>
            <div role="radiogroup" aria-label="Style preset" className="grid grid-cols-2 gap-2">
              {STYLE_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={draft.stylePreset === p}
                  onClick={() => setDraft({ ...draft, stylePreset: p })}
                  className={`rounded-lg border p-3 text-left transition ${draft.stylePreset === p ? "border-indigo-500 bg-indigo-500/10" : "border-slate-700 hover:border-slate-500"}`}
                >
                  <span className="block text-sm font-semibold text-white">{STYLE_PRESET_LABELS[p].name}</span>
                  <span className="mt-0.5 block text-xs text-slate-400">{STYLE_PRESET_LABELS[p].description}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">Applies to pricing, sign-in, checkout and order complete.</p>
          </div>
          <label className="block text-xs font-semibold text-slate-300">
            Display name
            <input className={inputClass} value={draft.displayName} maxLength={100} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
          </label>
          <ColorField label="Primary color" value={draft.primaryColor} onChange={(v) => setDraft({ ...draft, primaryColor: v })} />
          <ColorField label="Accent color" value={draft.accentColor} onChange={(v) => setDraft({ ...draft, accentColor: v })} />
          {!colorsValid && <p className="text-xs text-amber-400">Colors must be six-digit hex values, such as #2563eb.</p>}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          {notice && <p role="status" className="text-xs text-emerald-400">{notice}</p>}
          <div className="flex gap-2">
            <Button onClick={save} disabled={!dirty || !colorsValid || busy} className="flex-1">
              Save draft
            </Button>
            <Button onClick={publish} disabled={!colorsValid || busy} isLoading={busy} className="flex-1">
              Publish
            </Button>
          </div>
        </div>
      </Card>
      </div>

      <div className="lg:sticky lg:top-6 lg:self-start">
        <p className="mb-3 text-xs font-medium uppercase tracking-wider text-slate-500">Live preview · not saved</p>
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
          <PreviewBroadcaster applicationId={id} data={livePreview} />
          {view === "store" && (
            previewData.plans.length > 0 ? (
              <Storefront data={previewData} apiBase="" accessToken={null} />
            ) : (
              <EmptyStorefront name={previewData.branding.displayName} />
            )
          )}
          {view === "checkout" && (
            previewData.plans.length > 0 ? (
              <CheckoutView data={previewData} planId={previewData.plans[0].id} interval="month" preview />
            ) : (
              <EmptyStorefront name={previewData.branding.displayName} note="Checkout appears once a plan exists." />
            )
          )}
          {view === "complete" && <OrderCompleteView data={previewData} />}
        </div>
      </div>
    </div>
  );
}

/** Sends the editor's current storefront to the preview page on this origin. Renders nothing. */
function PreviewBroadcaster({ applicationId, data }: { applicationId: string; data: StorefrontData }) {
  const payload = JSON.stringify(data);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`storefront-preview:${applicationId}`);
    channel.postMessage(payload);
    channel.close();
  }, [applicationId, payload]);
  return null;
}

/** Hex color with a native swatch picker. Keeps the text field so exact values can still be typed. */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const valid = HEX.test(value);
  return (
    <div className="space-y-1.5">
      <span className="text-xs font-semibold text-slate-300">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} swatch`}
          value={valid ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-10 cursor-pointer rounded-md border border-slate-700 bg-slate-950 p-1"
        />
        <input
          className={`${inputClass} font-mono ${valid ? "" : "border-amber-500"}`}
          value={value}
          aria-label={`${label} hex value`}
          maxLength={7}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

/** Shown in the preview when an application has no plans yet, so the page never looks blank. */
function EmptyStorefront({ name, note = "Add a plan to show pricing and checkout here." }: { name: string; note?: string }) {
  return (
    <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
      <div className="h-10 w-10 rounded-full bg-slate-200" aria-hidden />
      <p className="mt-2 text-base font-semibold text-slate-800">{name || "Your storefront"}</p>
      <p className="max-w-xs text-sm text-slate-500">{note}</p>
    </div>
  );
}

