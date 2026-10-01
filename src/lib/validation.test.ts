import { describe, it } from "node:test";
import assert from "node:assert";
import { dataStore } from "./data-store";
import { generateApiToken, hashToken } from "./token";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";

describe("Token Lifecycle & Validation Engine", () => {
  it("should create token and successfully validate against target service", async () => {
    const user = (await dataStore.getUserByEmail("developer@company.com")) || (await dataStore.createUser({
      email: `val_user_${Date.now()}@test.com`,
    }));
    const service = await dataStore.createService({
      name: "Fast Validation Service",
      slug: `fast-val-${Date.now()}`,
      rateLimitPerMinute: 10,
    });

    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const tokenRecord = await dataStore.createToken({
      name: "Integration Test Token",
      keyPrefix,
      tokenHash,
      userId: user.id,
      serviceId: service.id,
    });

    assert.ok(tokenRecord.id);

    // Validate using route handler
    const req = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: service.slug,
      }),
    });

    const res = await validateRoute(req);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.valid, true);
    assert.strictEqual(body.serviceSlug, service.slug);
    assert.strictEqual(body.tokenId, tokenRecord.id);
    assert.strictEqual(body.rateLimit.limit, 10);
    assert.ok(body.rateLimit.remaining <= 10);
  });

  it("should reject invalid, revoked, or mismatched tokens", async () => {
    const user = (await dataStore.getUserByEmail("developer@company.com")) || (await dataStore.createUser({
      email: `val_user2_${Date.now()}@test.com`,
    }));
    const service = await dataStore.createService({
      name: "Secure Service",
      slug: `sec-srv-${Date.now()}`,
      rateLimitPerMinute: 100,
    });

    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const tokenRecord = await dataStore.createToken({
      name: "Revokable Token",
      keyPrefix,
      tokenHash,
      userId: user.id,
      serviceId: service.id,
    });

    // 1. Invalid token random string
    const invalidReq = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: "srv_live_0000000000000000000000000000000000000000000000000000000000000000",
        serviceSlug: service.slug,
      }),
    });
    const resInvalid = await validateRoute(invalidReq);
    assert.strictEqual(resInvalid.status, 401);

    // 2. Mismatched service slug
    const mismatchReq = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: "wrong-slug",
      }),
    });
    const resMismatch = await validateRoute(mismatchReq);
    assert.strictEqual(resMismatch.status, 403);

    // 3. Revoked token
    await dataStore.revokeToken(tokenRecord.id);
    const revokedReq = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: service.slug,
      }),
    });
    const resRevoked = await validateRoute(revokedReq);
    assert.strictEqual(resRevoked.status, 401);
  });

  it("should enforce rate limiting and return 429 when quota exceeded", async () => {
    const user = (await dataStore.getUserByEmail("developer@company.com")) || (await dataStore.createUser({
      email: `val_user3_${Date.now()}@test.com`,
    }));
    const service = await dataStore.createService({
      name: "Throttled Service",
      slug: `throttle-srv-${Date.now()}`,
      rateLimitPerMinute: 3, // Very low limit for quick test
    });

    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    await dataStore.createToken({
      name: "Throttled Token",
      keyPrefix,
      tokenHash,
      userId: user.id,
      serviceId: service.id,
    });

    // Call 3 times (within limit)
    for (let i = 0; i < 3; i++) {
      const req = new Request("http://localhost:3000/api/v1/tokens/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken, serviceSlug: service.slug }),
      });
      const res = await validateRoute(req);
      assert.strictEqual(res.status, 200);
    }

    // 4th call should return 429 Too Many Requests
    const reqExceed = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: rawToken, serviceSlug: service.slug }),
    });
    const resExceed = await validateRoute(reqExceed);
    assert.strictEqual(resExceed.status, 429);
    assert.ok(resExceed.headers.get("Retry-After"));
  });
});
