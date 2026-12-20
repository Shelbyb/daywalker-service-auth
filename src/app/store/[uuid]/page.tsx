import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getStorefront } from "@/lib/storefront";
import { siteUrl } from "@/lib/site-url";
import { Storefront, type StorefrontData } from "@/components/storefront/Storefront";

type Params = { params: Promise<{ uuid: string }> };

export const dynamic = "force-dynamic";

/** Hosted storefront. The header streams immediately; plans stream in behind Suspense. */
export default function StorePage({ params }: Params) {
  return (
    <main className="mx-auto max-w-5xl p-6">
      <Suspense fallback={<p>Loading plans…</p>}>
        <Plans params={params} />
      </Suspense>
    </main>
  );
}

async function Plans({ params }: Params) {
  const { uuid } = await params;
  const storefront = await getStorefront(uuid);
  if (!storefront) notFound();
  return <Storefront data={storefront as StorefrontData} apiBase={siteUrl()} accessToken={null} />;
}
