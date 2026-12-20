import Stripe from "stripe";
import prisma from "@/lib/prisma";
import { getSecret, SECRET_NAMES } from "@/lib/secrets";

export const STRIPE_PROVIDER = "stripe-connect";

let stripeOverride: Stripe | null = null;

/** Tests inject a Stripe client here. Production always builds one from the secret store. */
export function setStripeForTests(client: Stripe | null): void {
  stripeOverride = client;
}

/** Stripe client for the platform account. The key comes from AWS Secrets Manager, cached by CachedSecrets. */
export async function getConnectStripe(): Promise<Stripe> {
  if (stripeOverride) return stripeOverride;
  const key = await getSecret(SECRET_NAMES.stripeSecretKey);
  return new Stripe(key, { appInfo: { name: "daywalker-api-service" } });
}

export async function getConnectWebhookSecret(): Promise<string> {
  return getSecret(SECRET_NAMES.stripeConnectWebhookSecret);
}

/**
 * Creates (once) the creator's Express connected account and stores its id.
 * Returns the existing id if one is already linked, so repeated calls are safe.
 */
export async function ensureConnectAccount(stripe: Stripe, user: { id: string; email: string; stripeConnectAccountId: string | null }): Promise<string> {
  if (user.stripeConnectAccountId) return user.stripeConnectAccountId;
  // One connected account per user: the key makes a retried request return the same account
  const account = await stripe.accounts.create(
    {
      type: "express",
      email: user.email,
      capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
      metadata: { platformUserId: user.id },
    },
    { idempotencyKey: `connect-account:${user.id}` }
  );
  await prisma.user.update({ where: { id: user.id }, data: { stripeConnectAccountId: account.id } });
  return account.id;
}

export async function createOnboardingLink(stripe: Stripe, accountId: string, baseUrl: string): Promise<string> {
  const link = await stripe.accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${baseUrl}/dashboard/connect?refresh=1`,
    return_url: `${baseUrl}/dashboard/connect?done=1`,
  });
  return link.url;
}

/**
 * Records a webhook event id once. Returns false if it was already processed,
 * so Stripe retries never apply twice.
 */
export async function claimWebhookEvent(eventId: string, type: string): Promise<boolean> {
  try {
    await prisma.processedWebhookEvent.create({ data: { id: eventId, provider: STRIPE_PROVIDER, type } });
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") return false;
    throw err;
  }
}

const subscriptionIdOf = (s: string | Stripe.Subscription | null): string | null =>
  typeof s === "string" ? s : s?.id ?? null;

/** Maps Stripe subscription statuses onto our AppSubscription statuses. */
export function mapSubscriptionStatus(status: Stripe.Subscription.Status): "ACTIVE" | "CANCELED" | "PENDING_PAYMENT" {
  if (status === "active" || status === "trialing") return "ACTIVE";
  if (status === "canceled" || status === "unpaid" || status === "incomplete_expired") return "CANCELED";
  return "PENDING_PAYMENT";
}

/**
 * Applies one verified Stripe event to our records. Unknown events are ignored.
 * Metadata (userId, applicationId, planId) is written by our checkout route and is trusted only
 * because the event's signature has already been verified.
 */
export async function applyConnectEvent(event: Stripe.Event): Promise<"applied" | "ignored"> {
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const { userId, applicationId, planId } = session.metadata ?? {};
    const stripeSubscriptionId = subscriptionIdOf(session.subscription);
    if (session.mode !== "subscription" || !userId || !applicationId || !planId || !stripeSubscriptionId) {
      return "ignored";
    }
    await prisma.appSubscription.upsert({
      where: { userId_applicationId: { userId, applicationId } },
      update: { planId, status: "ACTIVE", stripeSubscriptionId },
      create: { userId, applicationId, planId, status: "ACTIVE", stripeSubscriptionId },
    });
    return "applied";
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const sub = event.data.object as Stripe.Subscription;
    const status = event.type === "customer.subscription.deleted" ? "CANCELED" : mapSubscriptionStatus(sub.status);
    const updated = await prisma.appSubscription.updateMany({
      where: { stripeSubscriptionId: sub.id },
      data: { status },
    });
    return updated.count > 0 ? "applied" : "ignored";
  }

  return "ignored";
}
