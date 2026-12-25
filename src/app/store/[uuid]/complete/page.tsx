import { notFound } from "next/navigation";
import { getStorefront } from "@/lib/storefront";
import { parseInterval, parsePlanId } from "@/lib/checkout-query";
import { OrderCompleteView } from "@/components/storefront/OrderViews";
import type { StorefrontData } from "@/components/storefront/Storefront";
import "@/components/storefront/storefront.css";

type Params = { params: Promise<{ uuid: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export const dynamic = "force-dynamic";

/**
 * Stripe returns the buyer here after a successful payment. The subscription is confirmed by webhook, so
 * the page doesn't read the session; it only thanks the buyer and links back.
 */
export default async function OrderCompletePage({ params, searchParams }: Params) {
  const { uuid } = await params;
  const query = await searchParams;
  const planId = parsePlanId(query.planId);
  const interval = parseInterval(query.interval);
  const storefront = await getStorefront(uuid);
  if (!storefront) notFound();

  return (
    <main className="mx-auto max-w-2xl p-6">
      <OrderCompleteView data={storefront as StorefrontData} planId={planId} interval={interval} backHref={`/store/${uuid}`} />
    </main>
  );
}
