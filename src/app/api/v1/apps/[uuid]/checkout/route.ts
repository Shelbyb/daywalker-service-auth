import { withIdempotency } from "@/lib/idempotency";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { buildSubscriptionCheckout } from "@/lib/checkout";
import { getConnectStripe } from "@/lib/connect";
import { siteUrl } from "@/lib/site-url";

type Params = { params: Promise<{ uuid: string }> };

/**
 * POST /api/v1/apps/:uuid/checkout — starts a subscription for the signed-in buyer.
 * Body: { planId, interval: "month" | "year" }. Returns a Stripe Checkout URL on the creator's account.
 */
async function handlePost(request: Request, { params }: Params) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;

  const { uuid } = await params;
  let body: { planId?: unknown; interval?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  const interval = body.interval === "year" ? "year" : body.interval === "month" ? "month" : null;
  if (!interval || typeof body.planId !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "planId and interval (month or year) are required" }, { status: 400 });
  }

  const application = await prisma.application.findUnique({
    where: { uuid },
    include: { owner: { select: { stripeConnectAccountId: true } } },
  });
  if (!application || application.status !== "ACTIVE" || application.disabledAt) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  const plan = await prisma.appPlan.findFirst({
    where: { id: body.planId, applicationId: application.id, status: "ACTIVE" },
  });
  if (!plan) return NextResponse.json({ error: "Not Found", message: "Plan not found" }, { status: 404 });

  const connectedAccountId = application.owner.stripeConnectAccountId;
  if (!connectedAccountId) {
    return NextResponse.json({ error: "Conflict", message: "This creator has not finished Stripe onboarding" }, { status: 409 });
  }

  const buyer = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { id: true, email: true } });
  if (!buyer) return NextResponse.json({ error: "Not Found", message: "User not found" }, { status: 404 });

  const built = buildSubscriptionCheckout({
    plan,
    interval,
    connectedAccountId,
    customerEmail: buyer.email,
    // The storefront's own pages: the buyer returns to this application's order-complete page
    successUrl: `${siteUrl()}/store/${uuid}/complete?session_id={CHECKOUT_SESSION_ID}&planId=${encodeURIComponent(plan.id)}&interval=${interval}`,
    cancelUrl: `${siteUrl()}/store/${uuid}/checkout?planId=${encodeURIComponent(plan.id)}&interval=${interval}&cancelled=1`,
  });
  if (!built.ok) return NextResponse.json({ error: "Bad Request", message: built.message }, { status: 400 });

  // Metadata ties the webhook back to our user, application and plan
  const metadata = { userId: buyer.id, applicationId: application.id, planId: plan.id };
  const sessionParams = {
    ...built.params,
    metadata,
    subscription_data: { ...built.params.subscription_data, metadata },
  };

  try {
    const stripe = await getConnectStripe();
    // The caller's Idempotency-Key also goes to Stripe, so a retry can't create a second session
    const idempotencyKey = request.headers.get("idempotency-key") ?? undefined;
    const session = await stripe.checkout.sessions.create(sessionParams, { ...built.requestOptions, ...(idempotencyKey ? { idempotencyKey } : {}) });
    return NextResponse.json({ success: true, url: session.url });
  } catch (err) {
    console.error("[Checkout Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Could not start checkout" }, { status: 500 });
  }
}

export const POST = withIdempotency(handlePost);
