import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import Stripe from "stripe";
import prisma from "@/lib/prisma";
import { CachedSecrets, getSecret, setSecretsProvider, SECRET_NAMES } from "@/lib/secrets";
import { MemorySecrets } from "@/lib/secrets/memory";
import { setStripeForTests, mapSubscriptionStatus } from "@/lib/connect";
import { createTestSession } from "./helpers";
import { POST as webhookRoute } from "@/app/api/v1/webhooks/stripe-connect/route";
import { POST as checkoutRoute } from "@/app/api/v1/apps/[uuid]/checkout/route";
import { POST as onboardingRoute } from "@/app/api/v1/connect/onboarding/route";

const WEBHOOK_SECRET = "whsec_test_secret_value";
// Unique per run: the test database persists between runs and these ids are unique in the schema
const RUN = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const real = new Stripe("sk_test_unused", { appInfo: { name: "test" } });

interface Captured {
  accountCreates: unknown[];
  sessionCreates: { params: Record<string, unknown>; options: unknown }[];
}

/** Fake Stripe client: real webhook verification, recorded calls for everything else. */
function fakeStripe(captured: Captured) {
  return {
    webhooks: real.webhooks,
    accounts: {
      create: async (params: unknown) => {
        captured.accountCreates.push(params);
        return { id: `acct_${RUN}_${captured.accountCreates.length}` };
      },
    },
    accountLinks: { create: async () => ({ url: "https://connect.stripe.test/onboard" }) },
    checkout: {
      sessions: {
        create: async (params: Record<string, unknown>, options: unknown) => {
          captured.sessionCreates.push({ params, options });
          return { url: "https://checkout.stripe.test/session" };
        },
      },
    },
  } as unknown as Stripe;
}

const signed = (event: object) => {
  const payload = JSON.stringify(event);
  const header = real.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return new Request("https://auth.daywalker.dev/api/v1/webhooks/stripe-connect", {
    method: "POST",
    headers: { "stripe-signature": header, "Content-Type": "application/json" },
    body: payload,
  });
};

const event = (id: string, type: string, object: object) => ({
  id,
  object: "event",
  type,
  api_version: "2024-06-20",
  created: Math.floor(Date.now() / 1000),
  livemode: false,
  pending_webhooks: 1,
  request: null,
  data: { object },
});

describe("Secrets access", () => {
  it("caches a secret until the TTL passes, and refetches after invalidation", async () => {
    let now = 0;
    let reads = 0;
    const inner = { getSecret: async () => (++reads).toString(), putSecret: async () => {} };
    const cached = new CachedSecrets(inner, 1000, () => now);
    assert.strictEqual(await cached.getSecret("a"), "1");
    assert.strictEqual(await cached.getSecret("a"), "1");
    now = 2000;
    assert.strictEqual(await cached.getSecret("a"), "2");
    cached.invalidate("a");
    assert.strictEqual(await cached.getSecret("a"), "3");
  });

  it("fails closed when no provider is configured", async () => {
    setSecretsProvider(null);
    await assert.rejects(() => getSecret("anything"), /not configured/);
  });

  it("throws for a missing secret rather than returning empty", async () => {
    await assert.rejects(() => new MemorySecrets({}).getSecret("missing"), /not found/);
  });
});

describe("Subscription status mapping", () => {
  it("maps Stripe statuses onto ours", () => {
    assert.strictEqual(mapSubscriptionStatus("active"), "ACTIVE");
    assert.strictEqual(mapSubscriptionStatus("trialing"), "ACTIVE");
    assert.strictEqual(mapSubscriptionStatus("canceled"), "CANCELED");
    assert.strictEqual(mapSubscriptionStatus("past_due"), "PENDING_PAYMENT");
  });
});

describe("Stripe Connect integration", () => {
  const captured: Captured = { accountCreates: [], sessionCreates: [] };
  let creator: Awaited<ReturnType<typeof createTestSession>>;
  let buyer: Awaited<ReturnType<typeof createTestSession>>;
  let appUuid: string;
  let appId: string;
  let paidPlanId: string;
  let freePlanId: string;

  before(async () => {
    setSecretsProvider(new MemorySecrets({ [SECRET_NAMES.stripeSecretKey]: "sk_test_x", [SECRET_NAMES.stripeConnectWebhookSecret]: WEBHOOK_SECRET }));
    setStripeForTests(fakeStripe(captured));
    creator = await createTestSession("USER", "connectcreator");
    buyer = await createTestSession("USER", "connectbuyer");
    const app = await prisma.application.create({ data: { ownerId: creator.user.id, name: "Paid App" } });
    appId = app.id;
    appUuid = app.uuid;
    paidPlanId = (await prisma.appPlan.create({ data: { applicationId: app.id, name: "Pro", monthlyPriceCents: 1000, annualPriceCents: 10000 } })).id;
    freePlanId = (await prisma.appPlan.create({ data: { applicationId: app.id, name: "Free", isDefault: true } })).id;
  });

  after(async () => {
    setStripeForTests(null);
    setSecretsProvider(null);
  });

  const checkout = (token: string | null, body: unknown) =>
    checkoutRoute(
      new Request(`https://auth.daywalker.dev/api/v1/apps/${appUuid}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ uuid: appUuid }) }
    );

  it("refuses checkout when the creator has not finished onboarding", async () => {
    const res = await checkout(buyer.token, { planId: paidPlanId, interval: "month" });
    assert.strictEqual(res.status, 409);
  });

  it("creates the creator's connected account once and returns an onboarding link", async () => {
    const first = await onboardingRoute(
      new Request("https://auth.daywalker.dev/api/v1/connect/onboarding", { method: "POST", headers: { Authorization: `Bearer ${creator.token}` } })
    );
    assert.strictEqual(first.status, 200);
    assert.strictEqual((await first.json()).url, "https://connect.stripe.test/onboard");
    const again = await onboardingRoute(
      new Request("https://auth.daywalker.dev/api/v1/connect/onboarding", { method: "POST", headers: { Authorization: `Bearer ${creator.token}` } })
    );
    assert.strictEqual(again.status, 200);
    assert.strictEqual(captured.accountCreates.length, 1, "account is created only once");
    const stored = await prisma.user.findUnique({ where: { id: creator.user.id } });
    assert.ok(stored?.stripeConnectAccountId);
  });

  it("refuses a free plan at checkout", async () => {
    const res = await checkout(buyer.token, { planId: freePlanId, interval: "month" });
    assert.strictEqual(res.status, 400);
  });

  it("creates a checkout on the creator's account with buyer metadata and the platform fee", async () => {
    captured.sessionCreates.length = 0;
    const res = await checkout(buyer.token, { planId: paidPlanId, interval: "year" });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(captured.sessionCreates.length, 1);
    const { params, options } = captured.sessionCreates[0];
    const creatorAccount = (await prisma.user.findUnique({ where: { id: creator.user.id } }))!.stripeConnectAccountId;
    assert.deepStrictEqual(options, { stripeAccount: creatorAccount });
    assert.deepStrictEqual(params.metadata, { userId: buyer.user.id, applicationId: appId, planId: paidPlanId });
    const lineItem = (params.line_items as { price_data: { unit_amount: number } }[])[0];
    assert.strictEqual(lineItem.price_data.unit_amount, 10000, "annual price is charged for a year interval");
  });

  it("subscribes the buyer on checkout.session.completed, once even if Stripe retries", async () => {
    const evt = event(`evt_completed_${RUN}`, "checkout.session.completed", {
      id: `cs_${RUN}`,
      object: "checkout.session",
      mode: "subscription",
      subscription: `sub_${RUN}`,
      metadata: { userId: buyer.user.id, applicationId: appId, planId: paidPlanId },
    });
    const first = await webhookRoute(signed(evt));
    assert.strictEqual(first.status, 200);
    assert.strictEqual((await first.json()).result, "applied");

    const retry = await webhookRoute(signed(evt));
    assert.strictEqual(retry.status, 200);
    assert.strictEqual((await retry.json()).duplicate, true);

    const sub = await prisma.appSubscription.findUnique({ where: { userId_applicationId: { userId: buyer.user.id, applicationId: appId } } });
    assert.strictEqual(sub?.status, "ACTIVE");
    assert.strictEqual(sub?.stripeSubscriptionId, `sub_${RUN}`);
  });

  it("cancels the subscription when Stripe reports it deleted", async () => {
    const res = await webhookRoute(signed(event(`evt_deleted_${RUN}`, "customer.subscription.deleted", { id: `sub_${RUN}`, object: "subscription", status: "canceled" })));
    assert.strictEqual(res.status, 200);
    const sub = await prisma.appSubscription.findUnique({ where: { userId_applicationId: { userId: buyer.user.id, applicationId: appId } } });
    assert.strictEqual(sub?.status, "CANCELED");
  });

  it("rejects a webhook with a bad signature", async () => {
    const payload = JSON.stringify(event(`evt_forged_${RUN}`, "checkout.session.completed", {}));
    const res = await webhookRoute(
      new Request("https://auth.daywalker.dev/api/v1/webhooks/stripe-connect", {
        method: "POST",
        headers: { "stripe-signature": "t=1,v1=forged" },
        body: payload,
      })
    );
    assert.strictEqual(res.status, 400);
  });
});
