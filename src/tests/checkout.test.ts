import { describe, it } from "node:test";
import assert from "node:assert";
import { PLATFORM_FEES, platformFeeCents } from "@/config/fees";
import { buildSubscriptionCheckout, type CheckoutPlan } from "@/lib/checkout";

const plan = (extra: Partial<CheckoutPlan> = {}): CheckoutPlan => ({
  name: "Pro",
  currency: "usd",
  monthlyPriceCents: 1000,
  annualPriceCents: 10000,
  trialDays: 0,
  ...extra,
});

const input = (p: CheckoutPlan, interval: "month" | "year" = "month") => ({
  plan: p,
  interval,
  connectedAccountId: "acct_123",
  customerEmail: "buyer@example.com",
  successUrl: "https://creator.example/success",
  cancelUrl: "https://creator.example/cancel",
});

describe("Platform fees", () => {
  it("takes the percentage plus the fixed amount, from config", () => {
    // 5% of 1000 = 50, plus 30 fixed
    assert.strictEqual(platformFeeCents(1000), 50 + PLATFORM_FEES.applicationFeeFixedCents);
  });

  it("never takes more than the charge itself", () => {
    assert.strictEqual(platformFeeCents(10), 10);
  });
});

describe("Subscription checkout", () => {
  it("refuses a free plan, which needs no checkout", () => {
    const r = buildSubscriptionCheckout(input(plan({ monthlyPriceCents: 0, annualPriceCents: null })));
    assert.strictEqual(r.ok, false);
  });

  it("builds a monthly subscription on the connected account with the configured fee", () => {
    const r = buildSubscriptionCheckout(input(plan()));
    assert.ok(r.ok);
    assert.strictEqual(r.params.mode, "subscription");
    assert.strictEqual(r.requestOptions.stripeAccount, "acct_123");
    assert.strictEqual(r.params.subscription_data?.application_fee_percent, PLATFORM_FEES.applicationFeePercent);
    const price = r.params.line_items?.[0].price_data;
    assert.strictEqual(price?.unit_amount, 1000);
    assert.deepStrictEqual(price?.recurring, { interval: "month" });
  });

  it("uses the annual price for an annual interval", () => {
    const r = buildSubscriptionCheckout(input(plan(), "year"));
    assert.ok(r.ok);
    assert.strictEqual(r.params.line_items?.[0].price_data?.unit_amount, 10000);
    assert.deepStrictEqual(r.params.line_items?.[0].price_data?.recurring, { interval: "year" });
  });

  it("refuses an annual interval when the plan has no annual price", () => {
    const r = buildSubscriptionCheckout(input(plan({ annualPriceCents: null }), "year"));
    assert.strictEqual(r.ok, false);
  });

  it("collects the card up front when there is a trial, and sets the trial length", () => {
    const r = buildSubscriptionCheckout(input(plan({ trialDays: 14 })));
    assert.ok(r.ok);
    assert.strictEqual(r.params.payment_method_collection, "always");
    assert.strictEqual(r.params.subscription_data?.trial_period_days, 14);
  });

  it("omits the trial when there is none", () => {
    const r = buildSubscriptionCheckout(input(plan()));
    assert.ok(r.ok);
    assert.strictEqual(r.params.subscription_data?.trial_period_days, undefined);
    assert.strictEqual(r.params.payment_method_collection, "if_required");
  });
});
