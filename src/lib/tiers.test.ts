import { describe, it } from "node:test";
import assert from "node:assert";
import { dataStore } from "./data-store";
import { signToken } from "./auth";
import { createTestSession } from "@/tests/helpers";
import { POST as userPostRoute } from "@/app/api/v1/admin/users/route";
import { POST as tierPostRoute, GET as tierGetRoute } from "@/app/api/v1/tiers/route";
import { POST as tierBulkRoute } from "@/app/api/v1/tiers/bulk/route";
import { POST as tokenPostRoute } from "@/app/api/v1/tokens/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";

describe("Tiers, Admin User Provisioning & Service Token Limits", () => {
  it("should enforce maximum API key limits per user per service", async () => {
    // 1. Create a service with maxTokensPerUser = 2
    const cappedService = await dataStore.createService({
      name: "Capped Service",
      slug: `capped-${Date.now()}`,
      maxTokensPerUser: 2,
    });

    const testUser = await dataStore.createUser({
      email: `tok_limit_${Date.now()}@test.com`,
      name: "Token Limit Tester",
      role: "USER",
    });

    const userJwt = await signToken({
      id: testUser.id,
      email: testUser.email,
      role: "USER",
    });

    // Grant entitlement to service
    await dataStore.grantEntitlement(testUser.id, cappedService.id);

    // 2. Issue 1st token -> success (201)
    const tok1Res = await tokenPostRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userJwt}` },
        body: JSON.stringify({ name: "Token #1", serviceId: cappedService.id }),
      })
    );
    assert.strictEqual(tok1Res.status, 201);
    const tok1Data = await tok1Res.json();

    // 3. Issue 2nd token -> success (201)
    const tok2Res = await tokenPostRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userJwt}` },
        body: JSON.stringify({ name: "Token #2", serviceId: cappedService.id }),
      })
    );
    assert.strictEqual(tok2Res.status, 201);

    // 4. Issue 3rd token -> Quota Exceeded (400)
    const tok3Res = await tokenPostRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userJwt}` },
        body: JSON.stringify({ name: "Token #3 (Excess)", serviceId: cappedService.id }),
      })
    );
    assert.strictEqual(tok3Res.status, 400);
    const tok3Data = await tok3Res.json();
    assert.strictEqual(tok3Data.error, "Quota Exceeded");
    assert.ok(tok3Data.message.includes("Maximum API token limit (2) reached"));

    // 5. Revoking 1st token frees quota for a new token
    await dataStore.revokeToken(tok1Data.token.id, testUser.id);

    const tok4Res = await tokenPostRoute(
      new Request("http://localhost:3000/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userJwt}` },
        body: JSON.stringify({ name: "Token #4 (After Revoke)", serviceId: cappedService.id }),
      })
    );
    assert.strictEqual(tok4Res.status, 201);
  });

  it("should allow admins to create new users with any role (ADMIN/USER) and tier", async () => {
    const adminUser = await dataStore.createUser({
      email: `admin_mgr_${Date.now()}@test.com`,
      role: "ADMIN",
    });
    const adminJwt = await signToken({
      id: adminUser.id,
      email: adminUser.email,
      role: "ADMIN",
    });

    const defaultTier = await dataStore.getDefaultTier();

    // 1. Admin creates a new admin user
    const createAdminReq = new Request("http://localhost:3000/api/v1/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({
        email: `new_admin_${Date.now()}@corp.local`,
        name: "Second Admin",
        password: "SecurePassword123!",
        role: "ADMIN",
        tierId: defaultTier?.id,
      }),
    });

    const createAdminRes = await userPostRoute(createAdminReq);
    assert.strictEqual(createAdminRes.status, 201);
    const adminBody = await createAdminRes.json();
    assert.strictEqual(adminBody.user.role, "ADMIN");
    assert.strictEqual(adminBody.user.email.includes("new_admin_"), true);

    // 2. Admin creates a standard USER
    const createUserReq = new Request("http://localhost:3000/api/v1/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({
        email: `new_user_${Date.now()}@customer.com`,
        name: "Customer User",
        password: "CustomerPassword123!",
        role: "USER",
      }),
    });

    const createUserRes = await userPostRoute(createUserReq);
    assert.strictEqual(createUserRes.status, 201);
    const userBody = await createUserRes.json();
    assert.strictEqual(userBody.user.role, "USER");

    // 3. Regular user trying to create users gets 403 Forbidden
    const { token: regJwt } = await createTestSession("USER");

    const forbiddenReq = new Request("http://localhost:3000/api/v1/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${regJwt}` },
      body: JSON.stringify({
        email: "hacker@evil.com",
        password: "123",
        role: "ADMIN",
      }),
    });

    const forbiddenRes = await userPostRoute(forbiddenReq);
    assert.strictEqual(forbiddenRes.status, 403);
  });

  it("should create billing tiers with price and billing frequency, and enforce service exclusivity", async () => {
    const adminUser = await dataStore.createUser({
      email: `admin_tier_${Date.now()}@test.com`,
      role: "ADMIN",
    });
    const adminJwt = await signToken({
      id: adminUser.id,
      email: adminUser.email,
      role: "ADMIN",
    });

    // 1. Create a "Turbo User" Tier with price and billing frequency
    const tierReq = new Request("http://localhost:3000/api/v1/tiers", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({
        name: "Turbo User Special",
        slug: `turbo-special-${Date.now()}`,
        description: "Special high-throughput tier",
        price: 99.0,
        billingFrequency: "MONTHLY",
        rateLimitPerMinute: 1200,
        rateLimitPerHour: 25000,
        maxTokensPerUser: 50,
      }),
    });

    const tierRes = await tierPostRoute(tierReq);
    assert.strictEqual(tierRes.status, 201);
    const tierData = await tierRes.json();
    const turboTierId = tierData.tier.id;
    assert.strictEqual(tierData.tier.price, 99.0);
    assert.strictEqual(tierData.tier.billingFrequency, "MONTHLY");

    // 2. Create an exclusive service assigned only to this Turbo Tier
    const exclusiveService = await dataStore.createService({
      name: "Exclusive Turbo Streaming Engine",
      slug: `turbo-stream-${Date.now()}`,
      isExclusiveTier: true,
      tierIds: [turboTierId],
    });

    // Also attach service in tier
    await dataStore.bulkUpdateServicesForTier(turboTierId, [exclusiveService.id]);

    // 3. User on Free Tier (not in Turbo Tier) tries to create token for exclusive service -> 403 Forbidden
    const freeUser = await dataStore.createUser({
      email: `free_user_${Date.now()}@test.com`,
      role: "USER",
    });
    await dataStore.grantEntitlement(freeUser.id, exclusiveService.id);

    const freeUserJwt = await signToken({
      id: freeUser.id,
      email: freeUser.email,
      role: "USER",
    });

    const freeUserTokenReq = new Request("http://localhost:3000/api/v1/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${freeUserJwt}` },
      body: JSON.stringify({
        name: "Attempted Free Token",
        serviceId: exclusiveService.id,
      }),
    });

    const freeUserTokenRes = await tokenPostRoute(freeUserTokenReq);
    assert.strictEqual(freeUserTokenRes.status, 403);
    const freeBody = await freeUserTokenRes.json();
    assert.ok(freeBody.message.includes("exclusive to specific billing tiers"));

    // 4. Upgrade user to Turbo Tier -> succeeds (201)
    await dataStore.updateUser(freeUser.id, { tierId: turboTierId });

    const upgradedTokenReq = new Request("http://localhost:3000/api/v1/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${freeUserJwt}` },
      body: JSON.stringify({
        name: "Turbo Subscriber Token",
        serviceId: exclusiveService.id,
      }),
    });

    const upgradedTokenRes = await tokenPostRoute(upgradedTokenReq);
    assert.strictEqual(upgradedTokenRes.status, 201);
  });

  it("should bulk update services for tiers", async () => {
    const adminUser = await dataStore.createUser({
      email: `admin_bulk_${Date.now()}@test.com`,
      role: "ADMIN",
    });
    const adminJwt = await signToken({
      id: adminUser.id,
      email: adminUser.email,
      role: "ADMIN",
    });

    const tier = await dataStore.createTier({
      name: "Enterprise Bulk Tier",
      slug: `ent-bulk-${Date.now()}`,
      price: 299.0,
      billingFrequency: "YEARLY",
    });

    const s1 = await dataStore.createService({ name: "Bulk Svc 1", slug: `bulk1-${Date.now()}` });
    const s2 = await dataStore.createService({ name: "Bulk Svc 2", slug: `bulk2-${Date.now()}` });

    const bulkReq = new Request("http://localhost:3000/api/v1/tiers/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({
        tierId: tier.id,
        serviceIds: [s1.id, s2.id],
        action: "set",
      }),
    });

    const bulkRes = await tierBulkRoute(bulkReq);
    assert.strictEqual(bulkRes.status, 200);
    const bulkBody = await bulkRes.json();
    assert.strictEqual(bulkBody.success, true);
    assert.strictEqual(bulkBody.tier.services.length, 2);
  });
});
