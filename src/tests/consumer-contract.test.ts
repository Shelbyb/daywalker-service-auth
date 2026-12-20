import { describe, it } from "node:test";
import assert from "node:assert";
import { deriveLicenseKey, LICENSE_WINDOW_MS } from "@/lib/service-license";
import { GET as jwksRoute } from "@/app/.well-known/jwks.json/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";

/**
 * Phase 0 contract freeze. Current consumers (npm SDK, microservices, backends) depend on
 * these exact shapes, status codes and derivations. Changing any of them is a breaking change
 * and must fail here first.
 */

const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";

const validate = (body: unknown) =>
  validateRoute(
    new Request(VALIDATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.20" },
      body: JSON.stringify(body),
    })
  );

describe("Consumer contract: license key derivation", () => {
  // Reference vector computed independently from the documented algorithm:
  // HKDF-SHA256(secret, salt = slug + keyId + windowIndex, info = "daywalker-license-v1", 32 bytes)
  it("matches the documented HKDF-SHA256 vector", () => {
    const { licenseKey, windowIndex } = deriveLicenseKey({
      serviceSecret: "golden-service-secret",
      serviceSlug: "gigpulse",
      keyId: "kid_1",
      windowIndex: 480000,
    });
    assert.strictEqual(windowIndex, 480000);
    assert.strictEqual(licenseKey, "8c112449fbd540ec0136f216f49e1e4b57202bd5645b87e96a08403a05033afb");
  });

  it("derives the window index from the timestamp and expires at the window end", () => {
    const ts = 480000 * LICENSE_WINDOW_MS + 1234;
    const lic = deriveLicenseKey({ serviceSecret: "s", serviceSlug: "a", keyId: "k", timestamp: ts });
    assert.strictEqual(lic.windowIndex, 480000);
    assert.strictEqual(lic.expiresAt, new Date(480001 * LICENSE_WINDOW_MS).toISOString());
  });
});

describe("Consumer contract: validate error envelope", () => {
  it("rejects a missing token with 400 INVALID_REQUEST and the documented envelope", async () => {
    const res = await validate({});
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.valid, false);
    assert.strictEqual(body.error, "INVALID_REQUEST");
    assert.strictEqual(typeof body.message, "string");
    assert.strictEqual(body.licenseKey, undefined, "licenseKey must never appear on failure");
  });

  it("rejects a malformed token with 401 INVALID_TOKEN", async () => {
    const res = await validate({ token: "not-a-real-token" });
    assert.strictEqual(res.status, 401);
    const body = await res.json();
    assert.strictEqual(body.valid, false);
    assert.strictEqual(body.error, "INVALID_TOKEN");
  });
});

describe("Consumer contract: JWKS", () => {
  it("publishes a JSON Web Key Set with at least one OKP/Ed25519 signing key", async () => {
    const res = await jwksRoute();
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.keys) && body.keys.length >= 1, "keys must be a non-empty array");
    for (const key of body.keys) {
      assert.strictEqual(typeof key.kid, "string");
      assert.strictEqual(key.kty, "OKP");
      assert.strictEqual(key.crv, "Ed25519");
      assert.strictEqual(typeof key.x, "string");
      assert.strictEqual(key.d, undefined, "private key material must never be published");
    }
  });
});
