import type Stripe from "stripe";
import { PLATFORM_FEES, platformFeeCents } from "@/config/fees";

export interface CheckoutPlan {
  name: string;
  currency: string;
  monthlyPriceCents: number;
  annualPriceCents: number | null;
  trialDays: number;
}

export interface CheckoutInput {
  plan: CheckoutPlan;
  interval: "month" | "year";
  connectedAccountId: string;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
}

export type CheckoutBuildResult =
  | { ok: true; params: Stripe.Checkout.SessionCreateParams; requestOptions: { stripeAccount: string } }
  | { ok: false; message: string };

/**
 * Builds a Stripe Checkout subscription for a connected creator's plan.
 * - A free plan needs no checkout and is refused here.
 * - A trial collects the card up front (`payment_method_collection: "always"`) and charges
 *   nothing until the trial ends.
 * - The platform fee comes from `config/fees.ts`, applied as `application_fee_amount` on each invoice.
 */
export function buildSubscriptionCheckout(input: CheckoutInput): CheckoutBuildResult {
  const { plan, interval } = input;
  if (plan.monthlyPriceCents === 0) {
    return { ok: false, message: "Free plans do not need checkout" };
  }
  const unitAmount = interval === "year" ? plan.annualPriceCents : plan.monthlyPriceCents;
  if (unitAmount === null || unitAmount === undefined) {
    return { ok: false, message: "This plan has no annual price" };
  }
  if (unitAmount <= 0) {
    return { ok: false, message: "Price must be greater than zero" };
  }

  const subscriptionData: Stripe.Checkout.SessionCreateParams.SubscriptionData = {
    application_fee_percent: PLATFORM_FEES.applicationFeePercent,
    metadata: { platform_fee_fixed_cents: String(PLATFORM_FEES.applicationFeeFixedCents) },
  };
  if (plan.trialDays > 0) subscriptionData.trial_period_days = plan.trialDays;

  return {
    ok: true,
    params: {
      mode: "subscription",
      customer_email: input.customerEmail,
      payment_method_collection: plan.trialDays > 0 ? "always" : "if_required",
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: plan.currency,
            unit_amount: unitAmount,
            product_data: { name: `${plan.name} (${interval === "year" ? "annual" : "monthly"})` },
            recurring: { interval },
          },
        },
      ],
      subscription_data: subscriptionData,
    },
    // Stripe Connect: the session is created on the creator's connected account, passed as a request option
    requestOptions: { stripeAccount: input.connectedAccountId },
  };
}

/** Platform fee in cents for one charge at this price, for display and reporting. */
export function previewPlatformFee(priceCents: number): number {
  return platformFeeCents(priceCents);
}
