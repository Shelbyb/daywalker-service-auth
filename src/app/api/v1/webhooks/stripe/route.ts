import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { getStripe } from "@/lib/stripe";
import { getPlatformWebhookSecret } from "@/lib/platform-stripe";

/**
 * Stripe webhook endpoint. Configure in the Stripe Dashboard → Developers → Webhooks:
 *   URL:    https://<your-domain>/api/v1/webhooks/stripe
 *   Events: checkout.session.completed, checkout.session.async_payment_succeeded,
 *           customer.subscription.updated, customer.subscription.deleted
 * and paste the signing secret (whsec_…) into Admin → Settings → Stripe.
 *
 * Every request is authenticated by verifying the Stripe-Signature header.
 */
export async function POST(request: Request) {
  const signingSecret = await getPlatformWebhookSecret();
  if (!signingSecret) {
    console.error("[Stripe Webhook] platform webhook secret is not configured; rejecting request");
    return NextResponse.json(
      { error: "Service Unavailable", message: "Stripe webhook is not configured" },
      { status: 503 }
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Bad Request", message: "Missing Stripe-Signature" }, { status: 400 });
  }

  // Signature verification needs the exact raw body
  const rawBody = await request.text();
  // constructEvent is local HMAC verification; the API key is not used for it
  const stripe = (await getStripe()) ?? new Stripe("sk_test_signature_verification_only");

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, signingSecret);
  } catch (err) {
    console.warn("[Stripe Webhook] Signature verification failed:", (err as Error).message);
    return NextResponse.json({ error: "Bad Request", message: "Invalid signature" }, { status: 400 });
  }

  // Stripe retries deliveries; skip events we've already applied
  const alreadyProcessed = await prisma.processedWebhookEvent.findUnique({ where: { id: event.id } });
  if (alreadyProcessed) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, request);
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await handleSubscriptionChange(event.data.object as Stripe.Subscription, event.type, request);
        break;
      default:
        // Unhandled event types are acknowledged so Stripe stops retrying
        break;
    }

    await prisma.processedWebhookEvent.upsert({
      where: { id: event.id },
      update: {},
      create: { id: event.id, provider: "stripe", type: event.type },
    });
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[Stripe Webhook] Failed to process", event.type, event.id, err);
    // 500 makes Stripe retry later
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session, request: Request) {
  // Delayed payment methods complete later via async_payment_succeeded
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return;
  }

  const userId = session.metadata?.userId || session.client_reference_id;
  const itemType = session.metadata?.itemType;
  const itemId = session.metadata?.itemId;
  if (!userId || !itemId || (itemType !== "TIER" && itemType !== "SERVICE")) {
    console.warn("[Stripe Webhook] checkout session missing metadata", session.id);
    return;
  }

  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) {
    console.warn("[Stripe Webhook] checkout for unknown user", userId);
    return;
  }

  const customerId = idOf(session.customer);
  const subscriptionId = idOf(session.subscription);

  if (itemType === "TIER") {
    const tier = await dataStore.getTierById(itemId);
    if (!tier) throw new Error(`Tier ${itemId} not found`);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        tierId: tier.id,
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
      },
    });
  } else {
    await dataStore.grantEntitlement(user.id, itemId);
    if (customerId && !user.stripeCustomerId) {
      await prisma.user.update({ where: { id: user.id }, data: { stripeCustomerId: customerId } });
    }
  }

  await recordAudit({
    action: itemType === "TIER" ? "billing.tier.purchased" : "billing.service.purchased",
    actor: { type: "SYSTEM", email: "stripe" },
    targetType: "user",
    targetId: user.id,
    metadata: {
      email: user.email,
      itemId,
      sessionId: session.id,
      amountTotal: session.amount_total,
      currency: session.currency,
    },
    request,
  });
}

async function handleSubscriptionChange(
  subscription: Stripe.Subscription,
  eventType: string,
  request: Request
) {
  const ended =
    eventType === "customer.subscription.deleted" ||
    ["canceled", "unpaid", "incomplete_expired"].includes(subscription.status);
  if (!ended) return;

  const user = await prisma.user.findFirst({ where: { stripeSubscriptionId: subscription.id } });
  if (!user) return;

  const defaultTier = await dataStore.getDefaultTier();
  await prisma.user.update({
    where: { id: user.id },
    data: { tierId: defaultTier?.id ?? null, stripeSubscriptionId: null },
  });

  await recordAudit({
    action: "billing.subscription.ended",
    actor: { type: "SYSTEM", email: "stripe" },
    targetType: "user",
    targetId: user.id,
    metadata: { email: user.email, subscriptionId: subscription.id, status: subscription.status },
    request,
  });
}
