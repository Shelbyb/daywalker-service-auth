import { describe, it } from "node:test";
import assert from "node:assert";
import { dataStore } from "./data-store";
import { signToken } from "./auth";
import { createTestSession } from "@/tests/helpers";
import { POST as servicePostRoute } from "@/app/api/v1/services/route";
import { POST as tokenPostRoute } from "@/app/api/v1/tokens/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as webhookRoute } from "@/app/api/v1/webhooks/provision/route";

// Disabled by default. Run explicitly with: RUN_E2E=1 npm test
const describeE2E = process.env.RUN_E2E === "1" ? describe : describe.skip;

describeE2E("End-to-End System Integration Tests", () => {
  it("should enforce role-based access control (RBAC)", async () => {
    // 1. Regular user tries to create service -> 403 Forbidden
    const { token: userToken } = await createTestSession("USER");

    const userReq = new Request("http://localhost:3000/api/v1/services", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        name: "Hacker Service",
        slug: "hacker-service",
      }),
    });

    const userRes = await servicePostRoute(userReq);
    assert.strictEqual(userRes.status, 403);

    // 2. Admin creates service -> 201 Created
    const { token: adminToken } = await createTestSession("ADMIN");

    const adminReq = new Request("http://localhost:3000/api/v1/services", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: "Enterprise Translation API",
        slug: `translation-${Date.now()}`,
        rateLimitPerMinute: 45,
        rateLimitPerHour: 1000,
      }),
    });

    const adminRes = await servicePostRoute(adminReq);
    assert.strictEqual(adminRes.status, 201);
    const body = await adminRes.json();
    assert.strictEqual(body.service.rateLimitPerMinute, 45);
  });

  it("should enforce entitlement boundaries for token creation", async () => {
    const serviceEntitled = await dataStore.createService({
      name: "Authorized Service",
      slug: `auth-srv-${Date.now()}`,
    });

    const serviceUnentitled = await dataStore.createService({
      name: "Restricted Service",
      slug: `restr-srv-${Date.now()}`,
    });

    const devUser = await dataStore.createUser({
      email: `dev_${Date.now()}@allowed.com`,
      name: "Dev User",
      role: "USER",
    });
    const devToken = await signToken({
      id: devUser.id,
      email: devUser.email,
      role: "USER",
    });

    // Grant entitlement only to serviceEntitled
    await dataStore.grantEntitlement(devUser.id, serviceEntitled.id);

    // 1. Dev tries to create token for entitled service -> 201
    const allowedReq = new Request("http://localhost:3000/api/v1/tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({
        name: "Allowed Token",
        serviceId: serviceEntitled.id,
      }),
    });

    const allowedRes = await tokenPostRoute(allowedReq);
    assert.strictEqual(allowedRes.status, 201);
    const allowedBody = await allowedRes.json();
    assert.ok(allowedBody.rawSecret.startsWith("srv_live_"));

    // 2. Dev tries to create token for restricted service -> 403
    const forbiddenReq = new Request("http://localhost:3000/api/v1/tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${devToken}`,
      },
      body: JSON.stringify({
        name: "Forbidden Token",
        serviceId: serviceUnentitled.id,
      }),
    });

    const forbiddenRes = await tokenPostRoute(forbiddenReq);
    assert.strictEqual(forbiddenRes.status, 403);
  });

  it("should process webhook provisioning and immediately enable token creation and validation", async () => {
    const billingService = await dataStore.createService({
      name: "Monetized Billing Service",
      slug: `monetized-${Date.now()}`,
      rateLimitPerMinute: 20,
    });

    const customerEmail = `customer_${Date.now()}@stripe.org`;
    process.env.WEBHOOK_SECRET = "test-webhook-secret";

    // 0. Unsigned webhook requests are rejected
    const unsignedRes = await webhookRoute(
      new Request("http://localhost:3000/api/v1/webhooks/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: customerEmail, serviceSlug: billingService.slug, action: "grant" }),
      })
    );
    assert.strictEqual(unsignedRes.status, 401);

    // 1. Dispatch Billing Webhook (grant entitlement)
    const webhookReq = new Request("http://localhost:3000/api/v1/webhooks/provision", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": "test-webhook-secret" },
      body: JSON.stringify({
        email: customerEmail,
        serviceSlug: billingService.slug,
        action: "grant",
      }),
    });

    const webhookRes = await webhookRoute(webhookReq);
    assert.strictEqual(webhookRes.status, 200);

    const user = await dataStore.getUserByEmail(customerEmail);
    assert.ok(user);

    // 2. Customer creates token
    const customerJwt = await signToken({
      id: user.id,
      email: user.email,
      role: "USER",
    });

    const tokenReq = new Request("http://localhost:3000/api/v1/tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${customerJwt}`,
      },
      body: JSON.stringify({
        name: "Stripe Provisioned Token",
        serviceId: billingService.id,
      }),
    });

    const tokenRes = await tokenPostRoute(tokenReq);
    assert.strictEqual(tokenRes.status, 201);
    const tokenData = await tokenRes.json();

    // 3. Downstream client validates token
    const valReq = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: tokenData.rawSecret,
      }),
    });

    const valRes = await validateRoute(valReq);
    assert.strictEqual(valRes.status, 200);
    const valData = await valRes.json();
    assert.strictEqual(valData.valid, true);
    assert.strictEqual(valData.serviceSlug, billingService.slug);
  });
});
