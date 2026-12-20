import { NextResponse } from "next/server";
import Stripe from "stripe";
import { applyConnectEvent, claimWebhookEvent, getConnectStripe, getConnectWebhookSecret } from "@/lib/connect";

/**
 * POST /api/v1/webhooks/stripe-connect
 * Verifies the Stripe signature against the raw body, then applies the event once.
 * Duplicates return 200 so Stripe stops retrying. Processing errors return 500 so Stripe retries.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const raw = await request.text();
  if (!signature) return NextResponse.json({ error: "Bad Request", message: "Missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    const stripe = await getConnectStripe();
    const secret = await getConnectWebhookSecret();
    event = stripe.webhooks.constructEvent(raw, signature, secret);
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Invalid signature" }, { status: 400 });
  }

  try {
    const first = await claimWebhookEvent(event.id, event.type);
    if (!first) return NextResponse.json({ received: true, duplicate: true });
    const result = await applyConnectEvent(event);
    return NextResponse.json({ received: true, result });
  } catch (err) {
    console.error("[Stripe Connect Webhook Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Processing failed" }, { status: 500 });
  }
}
