import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import prisma from "@/lib/prisma";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { resolveSigningKey, setSigningKeysForTests } from "@/lib/signing-keys";
import { createTestSession } from "./helpers";
import { makeSigningKey, signedRequest } from "./signing";
import { makeDpopKey, postProof } from "./dpop-helpers";
import { POST as registerKeyRoute } from "@/app/api/v1/keys/register/route";
import { GET as listKeysRoute } from "@/app/api/v1/keys/route";
import { DELETE as revokeKeyRoute } from "@/app/api/v1/keys/[keyId]/route";
import { POST as tokenRoute } from "@/app/api/v1/oauth/token/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";

const TOKEN_URL = "https://auth.daywalker.dev/api/v1/oauth/token";
const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";

describe("Signing Key Lifecycle & Management", () => {
  let owner: { user: any };
  let service: any;
  let token: any;
  let dpopKey: ReturnType<typeof makeDpopKey>;

  const stamp = Date.now();
  let created = Math.floor(Date.now() / 1000) - 200;
  const nextCreated = () => created++;

  before(async () => {
    setSigningKeysForTests(null);
    dpopKey = makeDpopKey();
    owner = await createTestSession("USER");
    service = await dataStore.createService({
      name: `Key Lifecycle Service ${stamp}`,
      slug: `key-svc-${stamp}`,
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
    });
    await dataStore.grantEntitlement(owner.user.id, service.id);

    const { rawToken, tokenHash, keyPrefix } = await generateApiToken();
    token = await dataStore.createToken({
      name: "Test API Key",
      keyPrefix,
      tokenHash,
      userId: owner.user.id,
      serviceId: service.id,
      allowedOrigins: ["api.lifecycle.dev", "alt.lifecycle.dev"],
    });
    token.rawToken = rawToken;
  });

  after(async () => {
    setSigningKeysForTests(null);
  });

  const register = (bearer: string, body: Record<string, unknown>) =>
    registerKeyRoute(
      new Request("https://auth.daywalker.dev/api/v1/keys/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
        body: JSON.stringify(body),
      })
    );

  const listKeys = (bearer: string, domain?: string) => {
    const url = new URL("https://auth.daywalker.dev/api/v1/keys");
    if (domain) url.searchParams.set("domain", domain);
    return listKeysRoute(
      new Request(url.toString(), {
        method: "GET",
        headers: { Authorization: `Bearer ${bearer}` },
      })
    );
  };

  const revokeKey = (bearer: string, keyId: string) =>
    revokeKeyRoute(
      new Request(`https://auth.daywalker.dev/api/v1/keys/${keyId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${bearer}` },
      }),
      { params: Promise.resolve({ keyId }) }
    );

  const grant = async (signingKey: ReturnType<typeof makeSigningKey>, bearer: string) =>
    tokenRoute(
      signedRequest(signingKey.privateKey, {
        kid: signingKey.jwk.kid ?? "key-default",
        bearer,
        url: TOKEN_URL,
        created: nextCreated(),
        body: JSON.stringify({ grant_type: "client_credentials" }),
        headers: { DPoP: await postProof(await dpopKey, "/api/v1/oauth/token") },
      })
    );

  const refresh = async (refreshToken: string) =>
    tokenRoute(
      new Request(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", DPoP: await postProof(await dpopKey, "/api/v1/oauth/token") },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
      })
    );

  const validate = async (rawToken: string, accessToken: string) =>
    validateRoute(
      new Request(VALIDATE_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `DPoP ${accessToken}`,
          DPoP: await postProof(await dpopKey, "/api/v1/tokens/validate", accessToken),
        },
        body: JSON.stringify({ token: rawToken }),
      })
    );

  describe("1. Expiration & TTL", () => {
    it("validates expiresAt and ttlSeconds format and ranges", async () => {
      const k = makeSigningKey();
      // Invalid ttlSeconds (< 3600 or > 2592000)
      const resLow = await register(token.rawToken, { keyId: `k-low-${stamp}`, domain: "api.lifecycle.dev", publicKey: k.jwk, ttlSeconds: 300 });
      assert.strictEqual(resLow.status, 400);
      assert.strictEqual((await resLow.json()).error, "invalid_ttl_seconds");

      const resHigh = await register(token.rawToken, { keyId: `k-high-${stamp}`, domain: "api.lifecycle.dev", publicKey: k.jwk, ttlSeconds: 3000000 });
      assert.strictEqual(resHigh.status, 400);
      assert.strictEqual((await resHigh.json()).error, "invalid_ttl_seconds");

      // Invalid expiresAt (in the past or invalid string)
      const resPast = await register(token.rawToken, { keyId: `k-past-${stamp}`, domain: "api.lifecycle.dev", publicKey: k.jwk, expiresAt: "2020-01-01T00:00:00.000Z" });
      assert.strictEqual(resPast.status, 400);
      assert.strictEqual((await resPast.json()).error, "invalid_expires_at");

      const resInvalid = await register(token.rawToken, { keyId: `k-inv-${stamp}`, domain: "api.lifecycle.dev", publicKey: k.jwk, expiresAt: "not-a-date" });
      assert.strictEqual(resInvalid.status, 400);
      assert.strictEqual((await resInvalid.json()).error, "invalid_expires_at");
    });

    it("registers a key with ttlSeconds and sets expiresAt properly", async () => {
      const k = makeSigningKey();
      const res = await register(token.rawToken, {
        keyId: `k-ttl-${stamp}`,
        domain: "api.lifecycle.dev",
        publicKey: k.jwk,
        ttlSeconds: 3600,
      });
      assert.strictEqual(res.status, 201);
      const body = await res.json();
      assert.ok(body.expiresAt);
      const expTime = new Date(body.expiresAt).getTime();
      assert.ok(expTime > Date.now() + 3500 * 1000 && expTime <= Date.now() + 3605 * 1000);
    });

    it("enforces key expiry on resolveSigningKey, grant, and refresh", async () => {
      const kid = `k-exp-${stamp}`;
      const k = makeSigningKey(kid);
      // Register with valid future expiration first
      const res = await register(token.rawToken, {
        keyId: kid,
        domain: "api.lifecycle.dev",
        publicKey: k.jwk,
        ttlSeconds: 3600,
      });
      assert.strictEqual(res.status, 201);

      // Successfully grant tokens
      const grantRes = await grant(k, token.rawToken);
      assert.strictEqual(grantRes.status, 200);
      const grantBody = await grantRes.json();
      const accessToken = grantBody.access_token;
      const refreshToken = grantBody.refresh_token;

      // Access token validates while key is unexpired
      const valRes = await validate(token.rawToken, accessToken);
      assert.strictEqual(valRes.status, 200);

      // Now expire the key in the database
      const past = new Date(Date.now() - 1000);
      await prisma.serviceSigningKey.update({
        where: { serviceId_keyId: { serviceId: service.id, keyId: kid } },
        data: { expiresAt: past },
      });

      // resolveSigningKey should return null for expired key
      const resolved = await resolveSigningKey(service.id, kid);
      assert.strictEqual(resolved, null);

      // RFC 9421 / OAuth grant with expired key should fail
      const failedGrant = await grant(k, token.rawToken);
      assert.strictEqual(failedGrant.status, 401);

      // Refresh with expired signing key should fail with invalid_grant and end session
      const failedRefresh = await refresh(refreshToken);
      assert.strictEqual(failedRefresh.status, 400);
      assert.strictEqual((await failedRefresh.json()).error, "invalid_grant");

      // Validate token with expired key should return 401 INVALID_API_KEY
      const failedVal = await validate(token.rawToken, accessToken);
      assert.strictEqual(failedVal.status, 401);
      assert.strictEqual((await failedVal.json()).error, "INVALID_API_KEY");
    });
  });

  describe("2. Idempotency & Conflict", () => {
    it("returns 200 with existing record for identical registration", async () => {
      const kid = `k-idem-${stamp}`;
      const k = makeSigningKey(kid);

      const res1 = await register(token.rawToken, {
        keyId: kid,
        domain: "api.lifecycle.dev",
        publicKey: k.jwk,
        instanceId: "inst-1",
      });
      assert.strictEqual(res1.status, 201);
      const body1 = await res1.json();

      const res2 = await register(token.rawToken, {
        keyId: kid,
        domain: "api.lifecycle.dev",
        publicKey: k.jwk,
        instanceId: "inst-1",
      });
      assert.strictEqual(res2.status, 200);
      const body2 = await res2.json();
      assert.strictEqual(body2.id, body1.id);
      assert.strictEqual(body2.keyId, kid);
    });

    it("returns 409 KEY_ID_CONFLICT for same keyId with different public key", async () => {
      const kid = `k-conf-${stamp}`;
      const k1 = makeSigningKey(kid);
      const k2 = makeSigningKey(kid);

      const res1 = await register(token.rawToken, {
        keyId: kid,
        domain: "api.lifecycle.dev",
        publicKey: k1.jwk,
      });
      assert.strictEqual(res1.status, 201);

      const res2 = await register(token.rawToken, {
        keyId: kid,
        domain: "api.lifecycle.dev",
        publicKey: k2.jwk,
      });
      assert.strictEqual(res2.status, 409);
      assert.strictEqual((await res2.json()).error, "KEY_ID_CONFLICT");
    });
  });

  describe("3. Instance-Slot Replacement & Grace Period", () => {
    it("moves previous active key for the same instanceId to ROTATING with 10-minute grace period", async () => {
      const kid1 = `k-inst1-${stamp}`;
      const kid2 = `k-inst2-${stamp}`;
      const k1 = makeSigningKey(kid1);
      const k2 = makeSigningKey(kid2);

      const res1 = await register(token.rawToken, {
        keyId: kid1,
        domain: "api.lifecycle.dev",
        publicKey: k1.jwk,
        instanceId: "worker-prod-1",
      });
      assert.strictEqual(res1.status, 201);

      // Register second key for the same instanceId
      const res2 = await register(token.rawToken, {
        keyId: kid2,
        domain: "api.lifecycle.dev",
        publicKey: k2.jwk,
        instanceId: "worker-prod-1",
      });
      assert.strictEqual(res2.status, 201);

      // Check statuses in database
      const row1 = await prisma.serviceSigningKey.findUnique({
        where: { serviceId_keyId: { serviceId: service.id, keyId: kid1 } },
      });
      const row2 = await prisma.serviceSigningKey.findUnique({
        where: { serviceId_keyId: { serviceId: service.id, keyId: kid2 } },
      });

      assert.strictEqual(row1?.status, "ROTATING");
      assert.ok(row1?.expiresAt);
      // Grace period expires ~10 minutes from registration
      const graceMs = row1!.expiresAt!.getTime() - Date.now();
      assert.ok(graceMs > 9 * 60 * 1000 && graceMs <= 10 * 60 * 1000 + 5000);

      assert.strictEqual(row2?.status, "ACTIVE");
      assert.strictEqual(row2?.instanceId, "worker-prod-1");
    });
  });

  describe("4. Key Cap (KEY_LIMIT_REACHED)", () => {
    it("enforces maximum 20 active/rotating keys per domain", async () => {
      const domain = "alt.lifecycle.dev";
      // Register 20 keys with distinct keyIds and instanceIds
      for (let i = 1; i <= 20; i++) {
        const k = makeSigningKey(`k-cap-${i}-${stamp}`);
        const res = await register(token.rawToken, {
          keyId: `k-cap-${i}-${stamp}`,
          domain,
          publicKey: k.jwk,
          instanceId: `inst-${i}`,
        });
        assert.strictEqual(res.status, 201);
      }

      // 21st registration should fail with 409 KEY_LIMIT_REACHED
      const k21 = makeSigningKey(`k-cap-21-${stamp}`);
      const res21 = await register(token.rawToken, {
        keyId: `k-cap-21-${stamp}`,
        domain,
        publicKey: k21.jwk,
        instanceId: `inst-21`,
      });
      assert.strictEqual(res21.status, 409);
      assert.strictEqual((await res21.json()).error, "KEY_LIMIT_REACHED");
    });
  });

  describe("5. Key Management: List & Revoke", () => {
    it("GET /api/v1/keys lists keys for the domain", async () => {
      const resMissingDomain = await listKeys(token.rawToken);
      assert.strictEqual(resMissingDomain.status, 400);

      const resDisallowedDomain = await listKeys(token.rawToken, "unauthorized.domain.com");
      assert.strictEqual(resDisallowedDomain.status, 403);

      const res = await listKeys(token.rawToken, "api.lifecycle.dev");
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.ok(Array.isArray(body.keys));
      assert.ok(body.keys.length > 0);

      const item = body.keys[0];
      assert.ok(item.id);
      assert.ok(item.keyId);
      assert.ok(item.domain);
      assert.ok(item.status);
      assert.ok(item.createdAt);
      assert.ok("instanceId" in item);
      assert.ok("expiresAt" in item);
      assert.ok("lastUsedAt" in item);
    });

    it("DELETE /api/v1/keys/{keyId} revokes key and ends associated OAuth sessions", async () => {
      const kid = `k-rev-${stamp}`;
      const k = makeSigningKey(kid);
      await register(token.rawToken, {
        keyId: kid,
        domain: "api.lifecycle.dev",
        publicKey: k.jwk,
      });

      // Grant session
      const grantRes = await grant(k, token.rawToken);
      assert.strictEqual(grantRes.status, 200);
      const { access_token, refresh_token } = await grantRes.json();

      // Access token validates initially
      assert.strictEqual((await validate(token.rawToken, access_token)).status, 200);

      // Revoke key
      const delRes = await revokeKey(token.rawToken, kid);
      assert.strictEqual(delRes.status, 200);

      // Verify key is marked REVOKED in database
      const row = await prisma.serviceSigningKey.findUnique({
        where: { serviceId_keyId: { serviceId: service.id, keyId: kid } },
      });
      assert.strictEqual(row?.status, "REVOKED");
      assert.ok(row?.revokedAt);

      // Access token validation fails now that key is revoked
      const valRes = await validate(token.rawToken, access_token);
      assert.strictEqual(valRes.status, 401);

      // Refresh fails and session is revoked
      const refRes = await refresh(refresh_token);
      assert.strictEqual(refRes.status, 400);
      assert.strictEqual((await refRes.json()).error, "invalid_grant");
    });
  });

  describe("6. Audit Logging", () => {
    it("records key registration, replacement, and revocation in audit logs", async () => {
      const kid1 = `k-aud1-${stamp}`;
      const kid2 = `k-aud2-${stamp}`;
      const k1 = makeSigningKey(kid1);
      const k2 = makeSigningKey(kid2);

      await register(token.rawToken, { keyId: kid1, domain: "api.lifecycle.dev", publicKey: k1.jwk, instanceId: "aud-slot" });
      await register(token.rawToken, { keyId: kid2, domain: "api.lifecycle.dev", publicKey: k2.jwk, instanceId: "aud-slot" });
      await revokeKey(token.rawToken, kid2);

      const logs = await prisma.auditLog.findMany({
        where: {
          targetType: "service",
          targetId: service.id,
          action: { in: ["SIGNING_KEY_REGISTERED", "SIGNING_KEY_REPLACED", "SIGNING_KEY_REVOKED"] },
        },
        orderBy: { createdAt: "desc" },
      });

      const actions = logs.map((l) => l.action);
      assert.ok(actions.includes("SIGNING_KEY_REGISTERED"));
      assert.ok(actions.includes("SIGNING_KEY_REPLACED"));
      assert.ok(actions.includes("SIGNING_KEY_REVOKED"));
    });
  });
});
