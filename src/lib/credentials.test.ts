import { describe, it, beforeEach } from "node:test";
import assert from "node:assert";
import { dataStore } from "./data-store";
import {
  generateClientCredential,
  verifyClientSecretHash,
  isOriginAllowed,
  hasScope,
} from "./credential";
import { GET as getServicesRoute, POST as createServiceRoute } from "@/app/api/v1/services/route";
import { POST as createTokenRoute } from "@/app/api/v1/tokens/route";
import { POST as validateTokenRoute } from "@/app/api/v1/tokens/validate/route";
import { GET as listCredentialsRoute, POST as createCredentialRoute } from "@/app/api/v1/admin/credentials/route";
import { GET as getCredentialsAnalyticsRoute } from "@/app/api/v1/admin/analytics/credentials/route";
import { GET as getOriginsAnalyticsRoute } from "@/app/api/v1/admin/analytics/origins/route";
import { signToken } from "./auth";
import { createTestSession } from "@/tests/helpers";

describe("Client Credentials, Scope Authorization & URL Whitelisting", () => {
  let adminJwt: string;

  beforeEach(async () => {
    ({ token: adminJwt } = await createTestSession("ADMIN"));
  });

  it("should generate cryptographically secure client credentials and verify hashes", () => {
    const cred = generateClientCredential();
    assert.match(cred.clientId, /^client_live_[0-9a-f]{32}$/);
    assert.match(cred.clientSecret, /^sec_live_[0-9a-f]{48}$/);
    assert.match(cred.secretPrefix, /^sec_live_/);

    const isValid = verifyClientSecretHash(cred.clientSecret, cred.clientSecretHash);
    assert.strictEqual(isValid, true);

    const isInvalid = verifyClientSecretHash("sec_live_wrongsecret", cred.clientSecretHash);
    assert.strictEqual(isInvalid, false);
  });

  it("should accurately match allowed origins with wildcards and normalization", () => {
    const allowed = ["https://dashboard.daywalker.dev", "*.partner.org", "http://localhost:3000"];

    assert.strictEqual(isOriginAllowed("https://dashboard.daywalker.dev", allowed), true);
    assert.strictEqual(isOriginAllowed("http://localhost:3000", allowed), true);
    assert.strictEqual(isOriginAllowed("https://api.partner.org", allowed), true);
    assert.strictEqual(isOriginAllowed("https://sub.api.partner.org", allowed), true);
    assert.strictEqual(isOriginAllowed("https://partner.org", allowed), true);

    // Blocked origins
    assert.strictEqual(isOriginAllowed("https://malicious-site.com", allowed), false);
    assert.strictEqual(isOriginAllowed("https://otherpartner.org", allowed), false);

    // Empty list allows all
    assert.strictEqual(isOriginAllowed("https://any-domain.com", []), true);
    assert.strictEqual(isOriginAllowed("https://any-domain.com", ["*"]), true);
  });

  it("should verify hierarchical scope permissions", () => {
    assert.strictEqual(hasScope(["*"], "services:read"), true);
    assert.strictEqual(hasScope(["services:*"], "services:read"), true);
    assert.strictEqual(hasScope(["services:read", "tokens:read"], "services:read"), true);
    assert.strictEqual(hasScope(["services:read"], "services:write"), false);
    assert.strictEqual(hasScope(["tokens:read"], "users:read"), false);
  });

  it("should create client credentials via admin API and authenticate secured routes", async () => {
    // 1. Issue a client credential with only "services:read" scope and whitelisted origin
    const createReq = new Request("http://localhost:3000/api/v1/admin/credentials", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: `Bearer ${adminJwt}`,
      },
      body: JSON.stringify({
        name: "Test Scoped Client",
        description: "Integration client for reading services",
        scopes: ["services:read"],
        allowedOrigins: ["https://allowed.app.com"],
      }),
    });

    const createRes = await createCredentialRoute(createReq);
    assert.strictEqual(createRes.status, 201);
    const createJson = await createRes.json();
    assert.strictEqual(createJson.success, true);
    assert.ok(createJson.clientSecret);

    const clientId = createJson.credential.clientId;
    const clientSecret = createJson.clientSecret;

    // 2. Call GET /api/v1/services using client credentials from whitelisted origin -> 200 OK
    const getServicesReq = new Request("http://localhost:3000/api/v1/services", {
      method: "GET",
      headers: {
        "x-client-id": clientId,
        "x-client-secret": clientSecret,
        origin: "https://allowed.app.com",
      },
    });

    const getServicesRes = await getServicesRoute(getServicesReq);
    assert.strictEqual(getServicesRes.status, 200);
    const servicesJson = await getServicesRes.json();
    assert.strictEqual(servicesJson.success, true);

    // 3. Call GET /api/v1/services from unauthorized origin -> 403 Forbidden
    const blockedOriginReq = new Request("http://localhost:3000/api/v1/services", {
      method: "GET",
      headers: {
        "x-client-id": clientId,
        "x-client-secret": clientSecret,
        origin: "https://unauthorized-attacker.com",
      },
    });

    const blockedOriginRes = await getServicesRoute(blockedOriginReq);
    assert.strictEqual(blockedOriginRes.status, 403);
    const blockedOriginJson = await blockedOriginRes.json();
    assert.strictEqual(blockedOriginJson.error, "Forbidden");

    // 4. Call POST /api/v1/services (requires services:write) -> 403 Forbidden (missing scope)
    const writeReq = new Request("http://localhost:3000/api/v1/services", {
      method: "POST",
      headers: {
        "x-client-id": clientId,
        "x-client-secret": clientSecret,
        origin: "https://allowed.app.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Disallowed Service Creation",
        slug: `disallowed-${Date.now()}`,
      }),
    });

    const writeRes = await createServiceRoute(writeReq);
    assert.strictEqual(writeRes.status, 403);
    const writeJson = await writeRes.json();
    assert.ok(writeJson.message.includes("services:write"));
  });

  it("should support HTTP Basic authentication for client credentials", async () => {
    // 1. Create a client credential with wildcard scopes
    const { credential, clientSecret } = await dataStore.createClientCredential({
      name: "Basic Auth Automation Client",
      scopes: ["*"],
    });

    const basicCredentials = Buffer.from(`${credential.clientId}:${clientSecret}`).toString("base64");

    const req = new Request("http://localhost:3000/api/v1/services", {
      method: "GET",
      headers: {
        authorization: `Basic ${basicCredentials}`,
      },
    });

    const res = await getServicesRoute(req);
    assert.strictEqual(res.status, 200);
  });

  it("should enforce URL whitelisting on Service API Tokens in token validation", async () => {
    // 1. Create a Service
    const slug = `whitelisted-service-${Date.now()}`;
    const service = await dataStore.createService({
      name: "Whitelisted Origin Service",
      slug,
      rateLimitPerMinute: 60,
    });

    // 2. Grant Entitlement to developer user
    const devUser = (await dataStore.getUserByEmail("developer@company.com")) || (await dataStore.createUser({
      email: "developer@company.com",
      name: "Alex Dev",
      role: "USER",
    }));

    await dataStore.grantEntitlement(devUser.id, service.id);

    const userJwt = await signToken({
      id: devUser.id,
      email: devUser.email,
      role: "USER",
    });

    // 3. Create Token with allowedOrigins whitelist
    const createTokReq = new Request("http://localhost:3000/api/v1/tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: `Bearer ${userJwt}`,
      },
      body: JSON.stringify({
        name: "Restricted Web Token",
        serviceId: service.id,
        allowedOrigins: ["https://app.client.com", "http://localhost:3000"],
      }),
    });

    const createTokRes = await createTokenRoute(createTokReq);
    assert.strictEqual(createTokRes.status, 201);
    const tokJson = await createTokRes.json();
    const rawSecret = tokJson.rawSecret;

    // 4. Validate from an allowed connecting IP ("localhost" resolves to 127.0.0.1) -> 200 OK
    const validReq = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "127.0.0.1",
      },
      body: JSON.stringify({
        token: rawSecret,
        serviceSlug: slug,
      }),
    });

    const validRes = await validateTokenRoute(validReq);
    assert.strictEqual(validRes.status, 200);
    const validJson = await validRes.json();
    assert.strictEqual(validJson.valid, true);

    // 5. Validate from a disallowed IP, even while claiming an allowed Origin -> 403 Forbidden
    const invalidOriginReq = new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "203.0.113.99",
        origin: "https://app.client.com",
      },
      body: JSON.stringify({
        token: rawSecret,
        serviceSlug: slug,
      }),
    });

    const invalidOriginRes = await validateTokenRoute(invalidOriginReq);
    assert.strictEqual(invalidOriginRes.status, 403);
    const invalidOriginJson = await invalidOriginRes.json();
    assert.strictEqual(invalidOriginJson.valid, false);
    assert.strictEqual(invalidOriginJson.error, "DOMAIN_MISMATCH");
  });

  it("should aggregate client credentials analytics and caller origins", async () => {
    const credAnalyticsReq = new Request("http://localhost:3000/api/v1/admin/analytics/credentials?period=7d", {
      method: "GET",
      headers: { authorization: `Bearer ${adminJwt}` },
    });

    const credRes = await getCredentialsAnalyticsRoute(credAnalyticsReq);
    assert.strictEqual(credRes.status, 200);
    const credJson = await credRes.json();
    assert.strictEqual(credJson.success, true);
    assert.ok(credJson.summary);
    assert.ok(credJson.leaderboard);

    const originsReq = new Request("http://localhost:3000/api/v1/admin/analytics/origins?period=7d", {
      method: "GET",
      headers: { authorization: `Bearer ${adminJwt}` },
    });

    const originsRes = await getOriginsAnalyticsRoute(originsReq);
    assert.strictEqual(originsRes.status, 200);
    const originsJson = await originsRes.json();
    assert.strictEqual(originsJson.success, true);
    assert.ok(originsJson.topOrigins);
    assert.ok(originsJson.totalTrackedOrigins >= 0);
  });
});
