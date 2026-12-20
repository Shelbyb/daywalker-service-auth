import { describe, it, afterEach } from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import { SignJWT, importJWK, CompactEncrypt } from "jose";
import {
  issueLicenseToken,
  verifyLicenseToken,
  entitlementFor,
  publicJwks,
  validateKeySet,
  setSigningKeysForTests,
  setPayloadKeyForTests,
  openLicenseToken,
  maxOfflineSeconds,
  LICENSE_ISSUER,
  LICENSE_AUDIENCE,
  type LicenseSigningKey,
} from "@/lib/license-token";

function newKey(kid: string, status: "active" | "verify" = "active"): LicenseSigningKey {
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  return { kid, status, privateJwk: privateKey.export({ format: "jwk" }) as LicenseSigningKey["privateJwk"] };
}

const NOW = new Date("2027-01-10T12:00:00Z");
const sec = (d: Date) => Math.floor(d.getTime() / 1000);
const DAY = 86_400_000;

const apps = (exp1: Date, exp2: Date) => [
  { id: "app-1", name: "Editor", exp: sec(exp1), features: ["export", "sync"] },
  { id: "app-2", name: "Reports", exp: sec(exp2), features: ["pdf"] },
];

const PAYLOAD_KEY = new Uint8Array(crypto.randomBytes(32));
setPayloadKeyForTests(PAYLOAD_KEY);
afterEach(() => {
  setSigningKeysForTests(null);
  setPayloadKeyForTests(PAYLOAD_KEY);
});

describe("issuing and verifying", () => {
  it("round-trips a license and sets exp to the earliest application expiry", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken(
      { licenseId: "lic-1", type: "paid", buyerId: "buyer-1", apps: apps(new Date(NOW.getTime() + 30 * DAY), new Date(NOW.getTime() + 10 * DAY)), now: NOW },
      keys
    );
    const result = await verifyLicenseToken(token, { now: NOW, keys });
    assert.strictEqual(result.ok, true);
    if (!result.ok) return;
    assert.strictEqual(result.claims.sub, "lic-1");
    assert.strictEqual(result.claims.iss, LICENSE_ISSUER);
    assert.strictEqual(result.claims.aud, LICENSE_AUDIENCE);
    assert.strictEqual(result.claims.exp, sec(new Date(NOW.getTime() + 10 * DAY)));
    assert.strictEqual(result.claims.apps.length, 2);
    assert.strictEqual(result.claims.lic.type, "paid");
  });

  it("refuses to issue with no applications, or when everything has already ended", async () => {
    const keys = [newKey("k1")];
    await assert.rejects(issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: [], now: NOW }, keys));
    await assert.rejects(
      issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() - DAY), new Date(NOW.getTime() + DAY)), now: NOW }, keys)
    );
  });

  it("rejects a tampered payload", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + DAY), new Date(NOW.getTime() + DAY)), now: NOW }, keys);
    const inner = await openLicenseToken(token, PAYLOAD_KEY);
    const [h, , s] = inner.split(".");
    const forged = Buffer.from(JSON.stringify({ iss: LICENSE_ISSUER, aud: LICENSE_AUDIENCE, sub: "l", exp: sec(NOW) + 9999999, iat: sec(NOW), nbf: sec(NOW), apps: [], lic: { type: "paid", buyer: "b" } })).toString("base64url");
    // Re-encrypting the forged inner token still fails: the signature check runs on the inner token.
    const tampered = await new CompactEncrypt(new TextEncoder().encode(`${h}.${forged}.${s}`))
      .setProtectedHeader({ alg: "dir", enc: "A256GCM", kid: "payload-1", cty: "JWT" })
      .encrypt(PAYLOAD_KEY);
    const result = await verifyLicenseToken(tampered, { now: NOW, keys });
    assert.deepStrictEqual(result, { ok: false, reason: "bad-signature" });
  });

  it("rejects an expired token and a token used before it starts", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "trial", buyerId: "b", apps: apps(new Date(NOW.getTime() + DAY), new Date(NOW.getTime() + DAY)), now: NOW }, keys);
    assert.strictEqual((await verifyLicenseToken(token, { now: new Date(NOW.getTime() + 2 * DAY), keys })).ok, false);
    assert.deepStrictEqual(await verifyLicenseToken(token, { now: new Date(NOW.getTime() - 10 * 60_000), keys }), { ok: false, reason: "not-yet-valid" });
  });

  it("rejects a token signed with a key we don't hold, and any algorithm other than EdDSA", async () => {
    const keys = [newKey("k1")];
    const stranger = [newKey("k1")];
    const forged = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + DAY), new Date(NOW.getTime() + DAY)), now: NOW }, stranger);
    assert.deepStrictEqual(await verifyLicenseToken(forged, { now: NOW, keys }), { ok: false, reason: "bad-signature" });

    const hs = await new SignJWT({ apps: [] }).setProtectedHeader({ alg: "HS256", kid: "k1" }).setIssuer(LICENSE_ISSUER).setAudience(LICENSE_AUDIENCE).setExpirationTime(sec(NOW) + DAY).sign(new TextEncoder().encode("x".repeat(32)));
    assert.deepStrictEqual(await verifyLicenseToken(hs, { now: NOW, keys }), { ok: false, reason: "malformed" });
    const none = Buffer.from(JSON.stringify({ alg: "none", kid: "k1" })).toString("base64url") + ".e30.";
    assert.deepStrictEqual(await verifyLicenseToken(none, { now: NOW, keys }), { ok: false, reason: "malformed" });
  });

  it("rejects a token from another issuer or audience, even when signed with our key", async () => {
    const keys = [newKey("k1")];
    const key = await importJWK(keys[0].privateJwk, "EdDSA");
    const base = { apps: [] };
    const wrongIss = await new SignJWT(base).setProtectedHeader({ alg: "EdDSA", kid: "k1" }).setIssuer("https://evil.example").setAudience(LICENSE_AUDIENCE).setIssuedAt(sec(NOW)).setExpirationTime(sec(NOW) + DAY).sign(key);
    const wrongAud = await new SignJWT(base).setProtectedHeader({ alg: "EdDSA", kid: "k1" }).setIssuer(LICENSE_ISSUER).setAudience("other").setIssuedAt(sec(NOW)).setExpirationTime(sec(NOW) + DAY).sign(key);
    assert.strictEqual((await verifyLicenseToken(wrongIss, { now: NOW, keys })).ok, false);
    assert.strictEqual((await verifyLicenseToken(wrongAud, { now: NOW, keys })).ok, false);
  });

  it("returns unknown-key for a kid we don't have", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + DAY), new Date(NOW.getTime() + DAY)), now: NOW }, [newKey("other")]);
    assert.deepStrictEqual(await verifyLicenseToken(token, { now: NOW, keys }), { ok: false, reason: "unknown-key" });
  });
});

describe("rotation", () => {
  it("keeps verifying tokens from the old key after a new key becomes active", async () => {
    const oldKey = newKey("k1", "active");
    const oldToken = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + 5 * DAY), new Date(NOW.getTime() + 5 * DAY)), now: NOW }, [oldKey]);

    const rotated = [{ ...oldKey, status: "verify" as const }, newKey("k2", "active")];
    assert.strictEqual((await verifyLicenseToken(oldToken, { now: NOW, keys: rotated })).ok, true);

    const newToken = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + 5 * DAY), new Date(NOW.getTime() + 5 * DAY)), now: NOW }, rotated);
    const innerHeader = (await openLicenseToken(newToken, PAYLOAD_KEY)).split(".")[0];
    assert.ok(JSON.parse(Buffer.from(innerHeader, "base64url").toString()).kid === "k2");
  });

  it("publishes public keys only, for every key still in use", () => {
    const keys = [newKey("k1", "verify"), newKey("k2", "active")];
    const jwks = publicJwks(keys);
    assert.deepStrictEqual(jwks.keys.map((k) => k.kid).sort(), ["k1", "k2"]);
    for (const k of jwks.keys) {
      assert.strictEqual(k.kty, "OKP");
      assert.strictEqual(k.crv, "Ed25519");
      assert.strictEqual((k as { d?: string }).d, undefined, "no private part");
      assert.strictEqual(k.alg, "EdDSA");
    }
  });

  it("requires exactly one active key with a unique id", () => {
    assert.throws(() => validateKeySet([newKey("a"), newKey("b")]), /exactly one key/);
    assert.throws(() => validateKeySet([newKey("a", "verify")]), /exactly one key/);
    const dup = newKey("a");
    assert.throws(() => validateKeySet([dup, { ...dup, status: "verify" }]), /duplicate kid/);
  });
});

describe("entitlements", () => {
  it("gives the entitlement for an application only while it is in date", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + 30 * DAY), new Date(NOW.getTime() + 10 * DAY)), now: NOW }, keys);
    const result = await verifyLicenseToken(token, { now: NOW, keys });
    if (!result.ok) throw new Error("expected valid");
    assert.strictEqual(entitlementFor(result.claims, "app-1", NOW)?.features[0], "export");
    assert.strictEqual(entitlementFor(result.claims, "app-2", new Date(NOW.getTime() + 11 * DAY)), null);
    assert.strictEqual(entitlementFor(result.claims, "missing", NOW), null);
  });
});

describe("encryption and offline window", () => {
  it("refuses an unencrypted three-part token", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + DAY), new Date(NOW.getTime() + DAY)), now: NOW }, keys);
    const inner = await openLicenseToken(token, PAYLOAD_KEY);
    assert.deepStrictEqual(await verifyLicenseToken(inner, { now: NOW, keys }), { ok: false, reason: "malformed" });
  });

  it("a token encrypted with another key is malformed", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + DAY), new Date(NOW.getTime() + DAY)), now: NOW }, keys);
    const other = new Uint8Array(crypto.randomBytes(32));
    assert.deepStrictEqual(await verifyLicenseToken(token, { now: NOW, keys, payloadKey: other }), { ok: false, reason: "malformed" });
  });

  it("caps the token's life at the offline window, even when entitlements run longer", async () => {
    const keys = [newKey("k1")];
    const token = await issueLicenseToken({ licenseId: "l", type: "paid", buyerId: "b", apps: apps(new Date(NOW.getTime() + 365 * DAY), new Date(NOW.getTime() + 365 * DAY)), now: NOW }, keys);
    const inner = await openLicenseToken(token, PAYLOAD_KEY);
    const payload = JSON.parse(Buffer.from(inner.split(".")[1], "base64url").toString());
    assert.strictEqual(payload.exp, sec(NOW) + maxOfflineSeconds());
    assert.ok(payload.apps[0].exp > payload.exp);
  });
});
