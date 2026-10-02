import { describe, it, before } from "node:test";
import assert from "node:assert";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { createTestSession } from "./helpers";
import { PATCH as updateTokenRoute, GET as getTokenRoute } from "@/app/api/v1/tokens/[id]/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";

describe("Token Whitelist & Attribute Editing (/tokens)", () => {
  let userSession: { user: any; token: string };
  let otherUserSession: { user: any; token: string };
  let adminSession: { user: any; token: string };
  let testService: any;

  before(async () => {
    userSession = await createTestSession("USER");
    otherUserSession = await createTestSession("USER");
    adminSession = await createTestSession("ADMIN");

    testService = await dataStore.createService({
      name: "Token Whitelist Test Service",
      slug: `whitelist-svc-${Date.now()}`,
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
    });
  });

  it("should update token allowed origins via dataStore.updateToken", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "Initial Token Name",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://original.com"],
    });

    assert.deepStrictEqual(token.allowedOrigins, ["https://original.com"]);

    const updated = await dataStore.updateToken(token.id, {
      name: "Updated Token Name",
      allowedOrigins: ["https://newapp.com", "192.168.1.100", "*.example.com"],
    });

    assert.ok(updated);
    assert.strictEqual(updated?.name, "Updated Token Name");
    assert.deepStrictEqual(updated?.allowedOrigins, [
      "https://newapp.com",
      "192.168.1.100",
      "*.example.com",
    ]);

    // Verify persisted lookup
    const lookup = await dataStore.getTokenById(token.id);
    assert.strictEqual(lookup?.name, "Updated Token Name");
    assert.deepStrictEqual(lookup?.allowedOrigins, [
      "https://newapp.com",
      "192.168.1.100",
      "*.example.com",
    ]);
  });

  it("should allow a user to update their own token whitelist via PATCH /api/v1/tokens/[id]", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "User Whitelist Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://initial-origin.com"],
    });

    const patchReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userSession.token}`,
      },
      body: JSON.stringify({
        name: "Renamed User Token",
        allowedOrigins: ["https://dashboard.company.com", "10.0.0.1", "*.api.company.com"],
      }),
    });

    const patchRes = await updateTokenRoute(patchReq, {
      params: Promise.resolve({ id: token.id }),
    });

    assert.strictEqual(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.strictEqual(patchBody.success, true);
    assert.strictEqual(patchBody.token.name, "Renamed User Token");
    assert.deepStrictEqual(patchBody.token.allowedOrigins, [
      "https://dashboard.company.com",
      "10.0.0.1",
      "*.api.company.com",
    ]);
  });

  it("should enforce the updated whitelist during token validation", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "Enforcement Test Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://allowed-v1.com"],
    });

    // 1. Initial whitelist check: allowed-v1.com works, other.com is rejected
    const req1 = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://allowed-v1.com",
      },
      body: JSON.stringify({ token: rawToken, serviceSlug: testService.slug }),
    });
    const res1 = await validateRoute(req1);
    assert.strictEqual(res1.status, 200);

    const reqReject = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://allowed-v2.com",
      },
      body: JSON.stringify({ token: rawToken, serviceSlug: testService.slug }),
    });
    const resReject = await validateRoute(reqReject);
    assert.strictEqual(resReject.status, 403);

    // 2. Update whitelist via PATCH to include allowed-v2.com
    const patchReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userSession.token}`,
      },
      body: JSON.stringify({
        allowedOrigins: ["https://allowed-v2.com", "192.168.1.50"],
      }),
    });
    const patchRes = await updateTokenRoute(patchReq, {
      params: Promise.resolve({ id: token.id }),
    });
    assert.strictEqual(patchRes.status, 200);

    // 3. New validation: allowed-v2.com now succeeds, allowed-v1.com is rejected
    const req2 = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://allowed-v2.com",
      },
      body: JSON.stringify({ token: rawToken, serviceSlug: testService.slug }),
    });
    const res2 = await validateRoute(req2);
    assert.strictEqual(res2.status, 200);

    const reqOldReject = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://allowed-v1.com",
      },
      body: JSON.stringify({ token: rawToken, serviceSlug: testService.slug }),
    });
    const resOldReject = await validateRoute(reqOldReject);
    assert.strictEqual(resOldReject.status, 403);

    // 4. Clear whitelist to empty list (allows all origins)
    const clearReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userSession.token}`,
      },
      body: JSON.stringify({
        allowedOrigins: [],
      }),
    });
    const clearRes = await updateTokenRoute(clearReq, {
      params: Promise.resolve({ id: token.id }),
    });
    assert.strictEqual(clearRes.status, 200);

    const reqAny = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://anywhere.org",
      },
      body: JSON.stringify({ token: rawToken, serviceSlug: testService.slug }),
    });
    const resAny = await validateRoute(reqAny);
    assert.strictEqual(resAny.status, 200);
  });

  it("should prevent unauthorized users from updating tokens they do not own", async () => {
    const { tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "Owner Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
    });

    const unauthorizedReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${otherUserSession.token}`,
      },
      body: JSON.stringify({
        name: "Malicious Rename",
        allowedOrigins: ["https://evil.com"],
      }),
    });

    const unauthorizedRes = await updateTokenRoute(unauthorizedReq, {
      params: Promise.resolve({ id: token.id }),
    });

    assert.strictEqual(unauthorizedRes.status, 403);
  });

  it("should allow administrators to update any user's token", async () => {
    const { tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "User Token For Admin Edit",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://original.user.com"],
    });

    const adminReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminSession.token}`,
      },
      body: JSON.stringify({
        name: "Admin Updated Token",
        allowedOrigins: ["https://admin-whitelisted.com"],
      }),
    });

    const adminRes = await updateTokenRoute(adminReq, {
      params: Promise.resolve({ id: token.id }),
    });

    assert.strictEqual(adminRes.status, 200);
    const body = await adminRes.json();
    assert.strictEqual(body.token.name, "Admin Updated Token");
    assert.deepStrictEqual(body.token.allowedOrigins, ["https://admin-whitelisted.com"]);
  });

  it("should validate tokens when domain is passed in request body from backend service IP", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    await dataStore.createToken({
      name: "Server-to-Server Backend Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["work.daywalker.dev", "https://gigpulse.daywalker.dev"],
    });

    // 1. Backend microservice calling from server IP (e.g. 68.183.100.87) with origin in request body
    const reqWithBodyOrigin = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "68.183.100.87",
      },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: testService.slug,
        origin: "https://work.daywalker.dev",
      }),
    });
    const resWithBodyOrigin = await validateRoute(reqWithBodyOrigin);
    assert.strictEqual(resWithBodyOrigin.status, 200);
    const body1 = await resWithBodyOrigin.json();
    assert.strictEqual(body1.valid, true);

    // 2. Backend microservice passing callerOrigin / domain in body
    const reqWithDomain = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "68.183.100.87",
      },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: testService.slug,
        domain: "gigpulse.daywalker.dev",
      }),
    });
    const resWithDomain = await validateRoute(reqWithDomain);
    assert.strictEqual(resWithDomain.status, 200);
    const body2 = await resWithDomain.json();
    assert.strictEqual(body2.valid, true);

    // 3. Backend microservice passing X-Caller-Origin or X-Forwarded-Host header
    const reqWithHeader = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "68.183.100.87",
        "X-Caller-Origin": "https://work.daywalker.dev",
      },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: testService.slug,
      }),
    });
    const resWithHeader = await validateRoute(reqWithHeader);
    assert.strictEqual(resWithHeader.status, 200);
    const body3 = await resWithHeader.json();
    assert.strictEqual(body3.valid, true);

    // 4. Backend microservice calling without any origin headers/body from unwhitelisted server IP -> 403 Forbidden with helpful message
    const reqNoOrigin = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "68.183.100.87",
      },
      body: JSON.stringify({
        token: rawToken,
        serviceSlug: testService.slug,
      }),
    });
    const resNoOrigin = await validateRoute(reqNoOrigin);
    assert.strictEqual(resNoOrigin.status, 403);
    const body4 = await resNoOrigin.json();
    assert.strictEqual(body4.valid, false);
    assert.ok(body4.message.includes("68.183.100.87"));
  });
});
