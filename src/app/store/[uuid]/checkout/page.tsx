import { notFound } from "next/navigation";
import { getStorefront } from "@/lib/storefront";
import { getBuyerSignedIn } from "@/lib/buyer-session";
import { parseInterval, parsePlanId } from "@/lib/checkout-query";
import { CheckoutView } from "@/components/storefront/OrderViews";
import { BuyerSignIn } from "@/components/storefront/BuyerSignIn";
import type { StorefrontData } from "@/components/storefront/Storefront";
import "@/components/storefront/storefront.css";

type Params = { params: Promise<{ uuid: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export const dynamic = "force-dynamic";

/** Review step before payment. Payment entry stays on Stripe; the session cookie carries the buyer. */
export default async function CheckoutPage({ params, searchParams }: Params) {
  const { uuid } = await params;
  const query = await searchParams;
  const storefront = await getStorefront(uuid);
  if (!storefront) notFound();
  const signedIn = await getBuyerSignedIn();
  const planId = parsePlanId(query.planId);
  const interval = parseInterval(query.interval);
  const cancelled = query.cancelled === "1";

  return (
    <main className="mx-auto max-w-2xl p-6">
      {cancelled && <p role="status" className="sf-small">Payment was cancelled. Nothing has been charged.</p>}
      {signedIn ? (
        <CheckoutView data={storefront as StorefrontData} planId={planId} interval={interval} useSessionCookie />
      ) : (
        <BuyerSignIn applicationUuid={storefront.application.uuid} />
      )}
    </main>
  );
}
