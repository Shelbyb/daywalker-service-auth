import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getAppUrl } from "@/lib/env";
import { getStripe, isSimulatedCheckoutAllowed, stripeModeFromKey } from "@/lib/stripe";
import { getPlatformStripeSecretKey } from "@/lib/platform-stripe";
import { isServiceVisibleTo } from "@/lib/service-status";

export async function POST(request: Request) {
  const auth = await requireAuth(request, "tokens:write");
  if (auth.response) {
    return auth.response;
  }
  if (auth.auth.type !== "USER") {
    return NextResponse.json(
      { error: "Forbidden", message: "Checkout requires a signed-in user session" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const { tierId, tierSlug, serviceId, serviceSlug } = body;

    let itemType: "TIER" | "SERVICE" | null = null;
    let itemName = "";
    let itemPrice = 0;
    let itemId = "";

    // 1. Check if Tier is targeted
    if (tierId || tierSlug) {
      itemType = "TIER";
      const tier = tierId
        ? await dataStore.getTierById(tierId)
        : await dataStore.getTierBySlug(tierSlug);

      if (!tier) {
        return NextResponse.json(
          { error: "Not Found", message: "Target billing tier not found" },
          { status: 404 }
        );
      }

      // Requirement: Deactivated / archived billing tiers cannot be purchased
      if (!tier.isActive || tier.isArchived || tier.deletedAt) {
        return NextResponse.json(
          {
            error: "Bad Request",
            message: `Billing tier '${tier.name}' is deactivated or archived and cannot be purchased.`,
          },
          { status: 400 }
        );
      }

      itemId = tier.id;
      itemName = tier.name;
      itemPrice = tier.price;
    } else if (serviceId || serviceSlug) {
      itemType = "SERVICE";
      const service = serviceId
        ? await dataStore.getServiceById(serviceId)
        : await dataStore.getServiceBySlug(serviceSlug);

      if (!service || !isServiceVisibleTo(service, auth.user.role)) {
        return NextResponse.json(
          { error: "Not Found", message: "Target service not found" },
          { status: 404 }
        );
      }

      // Requirement: only LIVE, active services can be purchased (not draft, testing, inactive, or archived)
      if (service.status !== "ACTIVE" || service.deletedAt) {
        return NextResponse.json(
          {
            error: "Bad Request",
            message: `Service '${service.name}' is not available for purchase.`,
          },
          { status: 400 }
        );
      }

      itemId = service.id;
      itemName = service.name;
      itemPrice = 19.0; // Default service standalone price
    } else {
      return NextResponse.json(
        {
          error: "Bad Request",
          message: "Either tierId, tierSlug, serviceId, or serviceSlug must be provided",
        },
        { status: 400 }
      );
    }

    const currency = ((await dataStore.getSetting("stripe_currency")) || "usd").toLowerCase();

    // If Free tier, switch immediately (no payment involved)
    if (itemType === "TIER" && itemPrice === 0) {
      await dataStore.updateUser(auth.user.id, { tierId: itemId });
      await recordAudit({
        action: "billing.tier.change",
        auth: auth.auth,
        targetType: "tier",
        targetId: itemId,
        metadata: { tier: itemName, price: 0 },
        request,
      });
      return NextResponse.json({
        success: true,
        isFree: true,
        message: `Successfully switched to ${itemName}`,
        user: { id: auth.user.id, tierId: itemId },
      });
    }

    const stripe = await getStripe();

    if (!stripe) {
      if (!isSimulatedCheckoutAllowed()) {
        return NextResponse.json(
          { error: "Service Unavailable", message: "Payments are not configured. Please contact support." },
          { status: 503 }
        );
      }
      // Development only: simulate a completed purchase without Stripe
      if (itemType === "TIER") {
        await dataStore.updateUser(auth.user.id, { tierId: itemId });
      } else {
        await dataStore.grantEntitlement(auth.user.id, itemId);
      }
      return NextResponse.json({
        success: true,
        simulated: true,
        mode: "simulated",
        currency,
        amount: itemPrice,
        itemName,
        itemType,
        message: `Simulated checkout completed for ${itemName} (no Stripe key configured; development only)`,
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: auth.user.id },
      select: { id: true, email: true, stripeCustomerId: true },
    });
    if (!user) {
      return NextResponse.json({ error: "Not Found", message: "User not found" }, { status: 404 });
    }

    const tier = itemType === "TIER" ? await dataStore.getTierById(itemId) : null;
    const interval =
      tier?.billingFrequency === "MONTHLY" ? "month" : tier?.billingFrequency === "YEARLY" ? "year" : null;
    const metadata = { userId: user.id, itemType, itemId };
    const appUrl = getAppUrl();

    const session = await stripe.checkout.sessions.create({
      mode: interval ? "subscription" : "payment",
      client_reference_id: user.id,
      ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: user.email }),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency,
            unit_amount: Math.round(itemPrice * 100),
            product_data: { name: itemName },
            ...(interval ? { recurring: { interval } } : {}),
          },
        },
      ],
      metadata,
      ...(interval ? { subscription_data: { metadata } } : { payment_intent_data: { metadata } }),
      // Redirects are always to our own origin (never caller-supplied) to prevent open redirects
      success_url: `${appUrl}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/?checkout=cancelled`,
    });

    await recordAudit({
      action: "billing.checkout.created",
      auth: auth.auth,
      targetType: itemType.toLowerCase(),
      targetId: itemId,
      metadata: { item: itemName, amount: itemPrice, currency, sessionId: session.id },
      request,
    });

    // Access is granted by the Stripe webhook once payment succeeds, not here.
    return NextResponse.json({
      success: true,
      mode: stripeModeFromKey((await getPlatformStripeSecretKey()) || ""),
      sessionId: session.id,
      checkoutUrl: session.url,
      currency,
      amount: itemPrice,
      itemName,
      itemType,
      message: `Redirecting to Stripe Checkout for ${itemName}`,
    });
  } catch (err: any) {
    console.error("[Stripe Checkout Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: err.message || "Failed to create checkout session" },
      { status: 500 }
    );
  }
}
