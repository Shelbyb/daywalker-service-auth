import { notFound } from "next/navigation";
import { getStorefront } from "@/lib/storefront";
import { getBuyerSignedIn } from "@/lib/buyer-session";
import { OrderHistoryView } from "@/components/storefront/OrderHistory";
import { BuyerSignIn } from "@/components/storefront/BuyerSignIn";
import type { StorefrontData } from "@/components/storefront/Storefront";
import "@/components/storefront/storefront.css";

type Params = { params: Promise<{ uuid: string }> };

export const dynamic = "force-dynamic";

/** The buyer's own subscriptions to this application. Signed-out visitors see the sign-in form. */
export default async function OrderHistoryPage({ params }: Params) {
  const { uuid } = await params;
  const storefront = await getStorefront(uuid);
  if (!storefront) notFound();
  const signedIn = await getBuyerSignedIn();

  return (
    <main className="mx-auto max-w-2xl p-6">
      {signedIn ? (
        <OrderHistoryView data={storefront as StorefrontData} applicationUuid={uuid} />
      ) : (
        <BuyerSignIn applicationUuid={storefront.application.uuid} />
      )}
    </main>
  );
}
