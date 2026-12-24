"use client";

import { use, useEffect, useState } from "react";
import { Storefront, type StorefrontData } from "@/components/storefront/Storefront";
import "@/components/storefront/storefront.css";

/**
 * Draft preview on the dashboard origin. Shows the storefront as the editor currently has it, including
 * unsaved changes, and updates as they are made in the editor open in another tab. Nothing here is live:
 * the public address keeps serving the saved storefront.
 */
export default function StorefrontDraftPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<StorefrontData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);

  // Start from the saved storefront so there is something to show before the editor sends its state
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
        setData((current) => current ?? store);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the storefront");
      }
    })();
  }, [id]);

  // The editor sends its state on every change; apply each one as it arrives
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`storefront-preview:${id}`);
    channel.onmessage = (event: MessageEvent<string>) => {
      setData(JSON.parse(event.data) as StorefrontData);
      setLive(true);
    };
    return () => channel.close();
  }, [id]);

  return (
    <div className="space-y-4 p-6">
      <div className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-300">
        Draft preview. {live ? "Updating as you edit in the storefront editor." : "Open the storefront editor in another tab to see your changes here."}
        {" "}Not live: the public address shows the saved storefront.
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {data && <Storefront data={data} apiBase="" accessToken={null} />}
    </div>
  );
}
