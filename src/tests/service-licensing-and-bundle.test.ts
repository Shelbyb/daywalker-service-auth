import { describe, it, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { dataStore, type ServiceData, type UserData } from "@/lib/data-store";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as bundleRoute } from "@/app/api/v1/services/[slug]/bundle/route";
import { POST as tokenRoute } from "@/app/api/v1/oauth/token/route";
import { POST as adminRevokeRoute } from "@/app/api/v1/admin/revoke/route";
import { POST as adminRotateSecretRoute } from "@/app/api/v1/admin/services/[id]/rotate-secret/route";
import { setSigningKeysForTests } from "@/lib/signing-keys";
import { makeSigningKey, signedRequest } from "./signing";
import { makeDpopKey, dpopProofHeader } from "./dpop-helpers";
import { generateApiToken } from "@/lib/token";
import {
  deriveLicenseKey,
  deriveCandidateLicenseKeys,
  getOrGenerateServiceSecret,
  sealConfigBundle,
  unsealConfigBundle,
  rotateServiceSecret,
  LICENSE_WINDOW_MS,
} from "@/lib/service-license";
import { signToken } from "@/lib/auth";

describe("Service Licensing, Sealed Config Bundle, & Revocation Pipeline", () => {
  let user: UserData;
  let adminUser: UserData;
  let serviceA: ServiceData;
  let serviceB: ServiceData;
  let tokenA: { token: string; id: string };
  let signingKeyA: ReturnType<typeof makeSigningKey>;
  let signingKeyB: ReturnType<typeof makeSigningKey>;
  let dpopA: ReturnType<typeof makeDpopKey>;

  const DOMAIN_A = "api.service-a.com";
  const DOMAIN_B = "api.service-b.com";

  const createTestToken = async (opts: { serviceId: string; additionalServiceIds?: string[]; allowedOrigins?: string[]; userId?: string }) => {
    const gen = generateApiToken();
    const t = await dataStore.createToken({
      name: "Test Token",
      keyPrefix: gen.keyPrefix,
      tokenHash: gen.tokenHash,
      userId: opts.userId ?? user.id,
      serviceId: opts.serviceId,
      additionalServiceIds: opts.additionalServiceIds,
      allowedOrigins: opts.allowedOrigins ?? [DOMAIN_A, DOMAIN_B],
    });
    return { ...t, token: gen.rawToken, rawToken: gen.rawToken };
  };

  before(async () => {
    const stamp = Date.now();
    user = await dataStore.createUser({
      email: `license-user-${stamp}@example.com`,
      passwordHash: "hash",
      role: "USER" as any,
    });
    adminUser = await dataStore.createUser({
      email: `license-admin-${stamp}@example.com`,
      passwordHash: "hash",
      role: "ADMIN" as any,
    });

    serviceA = await dataStore.createService({
      name: `Licensing Service A ${stamp}`,
      slug: `license-srv-a-${stamp}`,
      rateLimitPerMinute: 100,
      rateLimitPerHour: 1000,
    });

    serviceB = await dataStore.createService({
      name: `Licensing Service B ${stamp}`,
      slug: `license-srv-b-${stamp}`,
      rateLimitPerMinute: 100,
      rateLimitPerHour: 1000,
    });

    await dataStore.grantEntitlement(user.id, serviceA.id);
    await dataStore.grantEntitlement(user.id, serviceB.id);

    tokenA = await createTestToken({
      serviceId: serviceA.id,
      additionalServiceIds: [serviceB.id],
      allowedOrigins: [DOMAIN_A, DOMAIN_B],
    });

    signingKeyA = makeSigningKey("key-a-1");
    signingKeyB = makeSigningKey("key-b-1");
    dpopA = makeDpopKey();

    setSigningKeysForTests({
      "key-a-1": { domain: DOMAIN_A, jwk: signingKeyA.jwk },
      "key-b-1": { domain: DOMAIN_B, jwk: signingKeyB.jwk },
    });
  });

  afterEach(() => {
    setSigningKeysForTests({
      "key-a-1": { domain: DOMAIN_A, jwk: signingKeyA.jwk },
      "key-b-1": { domain: DOMAIN_B, jwk: signingKeyB.jwk },
    });
  });

  let createdCounter = 0;
  const nextCreated = () => Math.floor(Date.now() / 1000) - 100 + (++createdCounter);

  it("1. Derives unique HKDF-SHA256 licenseKey per service, keyId, and hour window", async () => {
    const { secret: secretA } = await getOrGenerateServiceSecret(serviceA);
    const { secret: secretB } = await getOrGenerateServiceSecret(serviceB);

    assert.ok(secretA && secretA.length >= 32, "Service A has 32+ byte secret");
    assert.ok(secretB && secretB.length >= 32, "Service B has 32+ byte secret");
    assert.notEqual(secretA, secretB, "Different services have different secrets");

    const now = Date.now();
    const currentWin = Math.floor(now / LICENSE_WINDOW_MS);

    const derivedA1 = deriveLicenseKey({
      serviceSecret: secretA,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
      timestamp: now,
    });
    const derivedA2 = deriveLicenseKey({
      serviceSecret: secretA,
      serviceSlug: serviceA.slug,
      keyId: "key-a-2",
      timestamp: now,
    });
    const derivedB1 = deriveLicenseKey({
      serviceSecret: secretB,
      serviceSlug: serviceB.slug,
      keyId: "key-a-1",
      timestamp: now,
    });
    const derivedNextHour = deriveLicenseKey({
      serviceSecret: secretA,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
      timestamp: now + LICENSE_WINDOW_MS,
    });

    assert.equal(derivedA1.licenseKey.length, 64, "License key is 64 hex chars (32 bytes)");
    assert.notEqual(derivedA1.licenseKey, derivedA2.licenseKey, "Different keyId produces different licenseKey");
    assert.notEqual(derivedA1.licenseKey, derivedB1.licenseKey, "Different service produces different licenseKey");
    assert.notEqual(derivedA1.licenseKey, derivedNextHour.licenseKey, "Different hour window produces different licenseKey");
    assert.equal(derivedA1.windowIndex, currentWin);
    assert.equal(derivedNextHour.windowIndex, currentWin + 1);
  });

  it("2. Successful token validation returns derived licenseKey and expiresAt", async () => {
    const req = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: tokenA.token,
      body: JSON.stringify({ token: tokenA.token }),
      created: nextCreated(),
    });

    const res = await validateRoute(req);
    const data = await res.json();
    assert.equal(res.status, 200, `Expected 200 but got ${res.status}: ${JSON.stringify(data)}`);

    assert.equal(data.valid, true);
    assert.equal(data.serviceSlug, serviceA.slug);
    assert.ok(data.licenseKey, "licenseKey returned on success");
    assert.ok(data.licenseExpiresAt, "licenseExpiresAt returned on success");

    const { secret } = await getOrGenerateServiceSecret(serviceA);
    const expected = deriveLicenseKey({
      serviceSecret: secret,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
    });

    assert.equal(data.licenseKey, expected.licenseKey, "Returned licenseKey matches expected HKDF derivation");
  });

  it("3. Sealed config bundle endpoint encrypts and unseals with licenseKey", async () => {
    const { secret } = await getOrGenerateServiceSecret(serviceA);
    const derived = deriveLicenseKey({
      serviceSecret: secret,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
    });

    const bundleReq = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: tokenA.token,
      url: `https://auth.daywalker.dev/api/v1/services/${serviceA.slug}/bundle`,
      body: JSON.stringify({}),
      created: nextCreated(),
    });

    const res = await bundleRoute(bundleReq, { params: Promise.resolve({ slug: serviceA.slug }) });
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.serviceSlug, serviceA.slug);
    assert.ok(body.bundle && body.bundle.iv && body.bundle.tag && body.bundle.ciphertext);

    // Unseal bundle using the derived licenseKey
    const unsealed = unsealConfigBundle(derived.licenseKey, body.bundle);
    assert.equal(unsealed.serviceSlug, serviceA.slug);
    assert.ok(unsealed.dataKeySalt, "Unsealed bundle contains dataKeySalt");
    assert.ok(unsealed.features, "Unsealed bundle contains features");
    assert.ok(unsealed.issuedAt && unsealed.expiresAt, "Unsealed bundle contains timestamps");

    // Unsealing with a wrong key must throw
    assert.throws(() => {
      unsealConfigBundle("0000000000000000000000000000000000000000000000000000000000000000", body.bundle);
    });
  });

  it("4. Revoked service returns 403 SERVICE_REVOKED and omits licenseKey", async () => {
    const stamp = Date.now();
    const revokedSrv = await dataStore.createService({
      name: `Revoked Service ${stamp}`,
      slug: `revoked-srv-${stamp}`,
    });
    await dataStore.grantEntitlement(user.id, revokedSrv.id);
    const revokedToken = await createTestToken({
      serviceId: revokedSrv.id,
      allowedOrigins: [DOMAIN_A],
    });

    // Mark service as REVOKED
    await dataStore.updateServiceStatus(revokedSrv.id, "REVOKED", "Security policy violation");

    const req = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: revokedToken.token,
      body: JSON.stringify({ token: revokedToken.token }),
      created: nextCreated(),
    });

    const res = await validateRoute(req);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.valid, false);
    assert.equal(body.error, "SERVICE_REVOKED");
    assert.equal(body.licenseKey, undefined, "licenseKey MUST NOT be returned on revoked service");

    // Bundle request on revoked service
    const bundleReq = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: revokedToken.token,
      url: `https://auth.daywalker.dev/api/v1/services/${revokedSrv.slug}/bundle`,
      body: JSON.stringify({}),
      created: nextCreated(),
    });
    const bundleRes = await bundleRoute(bundleReq, { params: Promise.resolve({ slug: revokedSrv.slug }) });
    assert.equal(bundleRes.status, 403);
    const bundleData = await bundleRes.json();
    assert.equal(bundleData.error, "SERVICE_REVOKED");
  });

  it("5. Wrong domain / domain mismatch returns 403 DOMAIN_MISMATCH without licenseKey", async () => {
    // Call token restricted to other domain using key-a-1
    const tokenRestricted = await createTestToken({
      serviceId: serviceA.id,
      allowedOrigins: ["only-allowed.myapp.com"],
    });

    const req = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1", // domain: api.service-a.com
      bearer: tokenRestricted.token,
      body: JSON.stringify({ token: tokenRestricted.token }),
      created: nextCreated(),
    });

    const res = await validateRoute(req);
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.valid, false);
    assert.equal(body.error, "DOMAIN_MISMATCH");
    assert.equal(body.licenseKey, undefined, "licenseKey MUST NOT be returned on domain mismatch");
  });

  it("6. Replayed RFC 9421 signature is rejected and omits licenseKey", async () => {
    const replayCreated = nextCreated();
    const req1 = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: tokenA.token,
      body: JSON.stringify({ token: tokenA.token }),
      created: replayCreated,
    });

    const res1 = await validateRoute(req1);
    assert.equal(res1.status, 200);

    // Replay exact same request with same timestamp and signature
    const req2 = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: tokenA.token,
      body: JSON.stringify({ token: tokenA.token }),
      created: replayCreated,
    });
    const res2 = await validateRoute(req2);
    assert.equal(res2.status, 401);
    const body = await res2.json();
    assert.equal(body.valid, false);
    assert.equal(body.licenseKey, undefined, "licenseKey MUST NOT be returned on replayed request");
  });

  it("7. Key rotation overlap: previous window accepted within 5 minutes grace period", async () => {
    const { secret } = await getOrGenerateServiceSecret(serviceA);
    const testPayload = { secretConfig: "ultra-confidential-token-salt", featureFlags: ["geo", "analytics"] };

    // Previous window timestamp (e.g. 55 minutes past the start of the previous hour)
    const currentWindowStart = Math.floor(Date.now() / LICENSE_WINDOW_MS) * LICENSE_WINDOW_MS;
    const prevWindowTs = currentWindowStart - (10 * 60 * 1000); // 10 mins before current window
    const prevLicense = deriveLicenseKey({
      serviceSecret: secret,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
      timestamp: prevWindowTs,
    });

    // Bundle sealed in previous window
    const sealedInPrevWindow = sealConfigBundle(prevLicense.licenseKey, testPayload);

    // Simulated check at 3 minutes into current window (within 5-min overlap)
    const threeMinIntoWindowTs = currentWindowStart + (3 * 60 * 1000);
    const candidatesWithinGrace = deriveCandidateLicenseKeys({
      serviceSecret: secret,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
      timestamp: threeMinIntoWindowTs,
    });

    assert.equal(candidatesWithinGrace.length, 2, "Returns current and previous candidate license keys");
    const unsealedWithinGrace = unsealConfigBundle(
      candidatesWithinGrace.map((c) => c.licenseKey),
      sealedInPrevWindow
    );
    assert.equal(unsealedWithinGrace.secretConfig, "ultra-confidential-token-salt");

    // Simulated check at 10 minutes into current window (past 5-min overlap)
    const tenMinIntoWindowTs = currentWindowStart + (10 * 60 * 1000);
    const candidatesPastGrace = deriveCandidateLicenseKeys({
      serviceSecret: secret,
      serviceSlug: serviceA.slug,
      keyId: "key-a-1",
      timestamp: tenMinIntoWindowTs,
    });

    assert.equal(candidatesPastGrace.length, 1, "Only current window returned past grace period");
    assert.throws(() => {
      unsealConfigBundle(
        candidatesPastGrace.map((c) => c.licenseKey),
        sealedInPrevWindow
      );
    }, "Unsealing past grace period fails");
  });

  it("8. licenseKey is absent from every failure response across all error codes", async () => {
    // 8a. Missing token (400)
    const reqMissing = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: tokenA.token,
      body: JSON.stringify({}),
      created: nextCreated(),
    });
    const resMissing = await validateRoute(reqMissing);
    assert.equal(resMissing.status, 400);
    const bodyMissing = await resMissing.json();
    assert.equal(bodyMissing.licenseKey, undefined);

    // 8b. Invalid token format (401)
    const reqInvalid = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: "bad_format",
      body: JSON.stringify({ token: "bad_format" }),
      created: nextCreated(),
    });
    const resInvalid = await validateRoute(reqInvalid);
    assert.equal(resInvalid.status, 401);
    const bodyInvalid = await resInvalid.json();
    assert.equal(bodyInvalid.licenseKey, undefined);

    // 8c. Nonexistent token (401)
    const dummyToken = "srv_live_" + "0".repeat(60);
    const reqNonexistent = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: dummyToken,
      body: JSON.stringify({ token: dummyToken }),
      created: nextCreated(),
    });
    const resNonexistent = await validateRoute(reqNonexistent);
    assert.equal(resNonexistent.status, 401);
    const bodyNonexistent = await resNonexistent.json();
    assert.equal(bodyNonexistent.licenseKey, undefined);

    // 8d. Revoked token (401)
    const tokenToRevoke = await createTestToken({
      serviceId: serviceA.id,
      allowedOrigins: [DOMAIN_A],
    });
    await dataStore.updateToken(tokenToRevoke.id, { status: "REVOKED" as any });
    const reqRevoked = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: tokenToRevoke.token,
      body: JSON.stringify({ token: tokenToRevoke.token }),
      created: nextCreated(),
    });
    const resRevoked = await validateRoute(reqRevoked);
    assert.equal(resRevoked.status, 401);
    const bodyRevoked = await resRevoked.json();
    assert.equal(bodyRevoked.licenseKey, undefined);

    // 8e. Suspended service (403)
    const suspendedSrv = await dataStore.createService({
      name: "Suspended Srv",
      slug: `suspended-srv-${Date.now()}`,
    });
    await dataStore.grantEntitlement(user.id, suspendedSrv.id);
    const suspendedToken = await createTestToken({
      serviceId: suspendedSrv.id,
      allowedOrigins: [DOMAIN_A],
    });
    await dataStore.updateServiceStatus(suspendedSrv.id, "SUSPENDED");
    const reqSuspended = signedRequest(signingKeyA.privateKey, {
      kid: "key-a-1",
      bearer: suspendedToken.token,
      body: JSON.stringify({ token: suspendedToken.token }),
      created: nextCreated(),
    });
    const resSuspended = await validateRoute(reqSuspended);
    assert.equal(resSuspended.status, 403);
    const bodySuspended = await resSuspended.json();
    assert.equal(bodySuspended.error, "SERVICE_SUSPENDED");
    assert.equal(bodySuspended.licenseKey, undefined);
  });

  it("9. Admin endpoints: revoke (service, key, token, domain) & rotate-secret", async () => {
    const adminJwt = await signToken({
      id: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
      sessionVersion: 0,
    });

    // 9a. Rotate service secret
    const rotateReq = new Request(`https://auth.daywalker.dev/api/v1/admin/services/${serviceA.id}/rotate-secret`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminJwt}`,
      },
    });
    const rotateRes = await adminRotateSecretRoute(rotateReq, { params: Promise.resolve({ id: serviceA.id }) });
    assert.equal(rotateRes.status, 200);
    const rotateData = await rotateRes.json();
    assert.equal(rotateData.ok, true);
    assert.equal(rotateData.serviceSlug, serviceA.slug);

    // 9b. Revoke domain
    const revokeDomainReq = new Request("https://auth.daywalker.dev/api/v1/admin/revoke", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminJwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        type: "domain",
        target: "evil-compromised.com",
        reason: "Detected phishing infrastructure",
      }),
    });
    const revokeDomainRes = await adminRevokeRoute(revokeDomainReq);
    assert.equal(revokeDomainRes.status, 200);
    const isRevoked = await dataStore.isDomainRevoked("evil-compromised.com");
    assert.equal(isRevoked, true);

    // 9c. Revoke key
    const revokeKeyReq = new Request("https://auth.daywalker.dev/api/v1/admin/revoke", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminJwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        type: "key",
        target: "key-a-1",
        reason: "Private key leaked",
      }),
    });
    const revokeKeyRes = await adminRevokeRoute(revokeKeyReq);
    assert.equal(revokeKeyRes.status, 200);
    const revokeKeyData = await revokeKeyRes.json();
    assert.equal(revokeKeyData.ok, true);
    assert.equal(revokeKeyData.type, "key");
  });
});
