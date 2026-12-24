import { describe, it } from "node:test";
import assert from "node:assert";
import { hashPassword, comparePassword, signToken, verifyToken } from "./auth";
import { generateApiToken, hashToken, verifyTokenHash, isValidTokenFormat } from "./token";
import { checkRateLimit } from "./rate-limit";

describe("Authentication & Token Cryptography", () => {
  it("should hash and verify passwords properly", async () => {
    const raw = "MySecurePassword2026!";
    const hash = await hashPassword(raw);
    assert.strictEqual(typeof hash, "string");
    assert.notStrictEqual(hash, raw);

    const isMatch = await comparePassword(raw, hash);
    assert.strictEqual(isMatch, true);

    const wrongMatch = await comparePassword("WrongPassword", hash);
    assert.strictEqual(wrongMatch, false);
  });

  it("should sign and verify JWT tokens with user payload", async () => {
    const userPayload = {
      id: "usr_12345",
      email: "test@company.com",
      name: "Test User",
      role: "ADMIN" as const,
    };

    const token = await signToken(userPayload);
    assert.strictEqual(typeof token, "string");
    assert.ok(token.length > 20);

    const verified = await verifyToken(token);
    assert.ok(verified !== null);
    assert.strictEqual(verified?.id, userPayload.id);
    assert.strictEqual(verified?.email, userPayload.email);
    assert.strictEqual(verified?.role, "ADMIN");
  });

  it("should generate cryptographically sound API tokens with a peppered HMAC hash", async () => {
    const { rawToken, tokenHash, keyPrefix } = await generateApiToken();

    assert.ok(rawToken.startsWith("srv_live_"));
    assert.strictEqual(isValidTokenFormat(rawToken), true);
    assert.strictEqual(isValidTokenFormat("invalid_token"), false);

    assert.strictEqual(tokenHash, await hashToken(rawToken));
    assert.strictEqual(await verifyTokenHash(rawToken, tokenHash), true);
    assert.strictEqual(await verifyTokenHash(rawToken + "x", tokenHash), false);
    assert.ok(keyPrefix.startsWith("srv_live_"));
  });

  it("should enforce sliding-window rate limits", async () => {
    const testIdentifier = `test-user-${Date.now()}`;
    const limit = 5;

    for (let i = 1; i <= limit; i++) {
      const result = await checkRateLimit(testIdentifier, limit, 10);
      assert.strictEqual(result.allowed, true);
      assert.strictEqual(result.remaining, limit - i);
    }

    // Next request exceeds limit
    const exceeded = await checkRateLimit(testIdentifier, limit, 10);
    assert.strictEqual(exceeded.allowed, false);
    assert.strictEqual(exceeded.remaining, 0);
  });
});
