import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getStorefront } from "@/lib/storefront";
import { siteUrl } from "@/lib/site-url";
import { getBuyerSignedIn } from "@/lib/buyer-session";
import Image from "next/image";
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
  const buyerSignedIn = await getBuyerSignedIn();
  return (
    <Storefront
      data={storefront as StorefrontData}
      apiBase={siteUrl()}
      accessToken={null}
      buyerSignedIn={buyerSignedIn}
      renderLogo={(src) => (
        // Optimized: AVIF/WebP, responsive sizes, lazy loading, and the logo's own host allow-listed in next.config.ts
        <Image src={src} alt="" width={160} height={160} sizes="160px" className="sf-logo" style={{ height: "auto", width: "auto", maxWidth: 160, maxHeight: 160 }} />
      )}
    />
  );
}
