import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { CompactSign, exportJWK, importJWK } from "jose";
import { verify, type EntitlementClaims, type PublicJwks } from "./index";

const ISS = "https://license.example.com";
const AUD = "prd_test1";
const NOW = new Date("2027-01-10T12:00:00Z");
const sec = (d: Date) => Math.floor(d.getTime() / 1000);

const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
const privJwk = privateKey.export({ format: "jwk" }) as Record<string, unknown>;
const jwks: PublicJwks = { keys: [{ ...(publicKey.export({ format: "jwk" }) as object), kid: "k1", alg: "EdDSA", use: "sig" } as never] };

function claims(over: Partial<EntitlementClaims> = {}): EntitlementClaims {
  return {
    iss: ISS, aud: AUD, sub: "cus_1", lic: "lic_1", plan: "pro", features: ["export"], epoch: 1,
    iat: sec(NOW), nbf: sec(NOW), exp: sec(NOW) + 900, jti: "ent_1", ...over,
  } as EntitlementClaims;
}

async function sign(payload: object, header: Record<string, string> = {}, kid = "k1") {
  const key = await importJWK(privJwk as never, "EdDSA");
  return new CompactSign(new TextEncoder().encode(JSON.stringify(payload)))
    .setProtectedHeader({ alg: "EdDSA", typ: "ent+jwt", kid, ...header })
    .sign(key);
}

const opts = { jwks, issuer: ISS, audience: AUD, now: NOW };

test("accepts a valid web token", async () => {
  const r = await verify(await sign(claims()), opts);
  assert.equal(r.ok, true);
});

test("rejects a tampered payload", async () => {
  const token = await sign(claims());
  const [h, , s] = token.split(".");
  const forged = Buffer.from(JSON.stringify(claims({ features: ["everything"] }))).toString("base64url");
  assert.deepEqual(await verify(`${h}.${forged}.${s}`, opts), { ok: false, reason: "bad_signature" });
});

test("rejects the wrong audience", async () => {
  assert.deepEqual(await verify(await sign(claims({ aud: "prd_other" })), opts), { ok: false, reason: "wrong_audience" });
});

test("rejects any alg other than EdDSA", async () => {
  const hs = Buffer.from(JSON.stringify({ alg: "HS256", typ: "ent+jwt", kid: "k1" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims())).toString("base64url");
  assert.deepEqual(await verify(`${hs}.${body}.abc`, opts), { ok: false, reason: "wrong_alg" });
  const none = Buffer.from(JSON.stringify({ alg: "none", typ: "ent+jwt", kid: "k1" })).toString("base64url");
  assert.deepEqual(await verify(`${none}.${body}.`, opts), { ok: false, reason: "wrong_alg" });
});

test("rejects the wrong typ and unknown kid", async () => {
  assert.deepEqual(await verify(await sign(claims(), { typ: "JWT" }), opts), { ok: false, reason: "wrong_typ" });
  assert.deepEqual(await verify(await sign(claims(), {}, "zz"), opts), { ok: false, reason: "unknown_key" });
});

test("honours the 60 second skew and rejects expired tokens", async () => {
  const justExpired = claims({ exp: sec(NOW) - 30 });
  assert.equal((await verify(await sign(justExpired), opts)).ok, true);
  const expired = claims({ exp: sec(NOW) - 120 });
  assert.deepEqual(await verify(await sign(expired), opts), { ok: false, reason: "expired" });
});

test("rejects a token whose nbf is in the future", async () => {
  const future = claims({ nbf: sec(NOW) + 600 });
  assert.deepEqual(await verify(await sign(future), opts), { ok: false, reason: "not_yet_valid" });
});

test("enforces the device claim when asked", async () => {
  assert.deepEqual(await verify(await sign(claims()), { ...opts, requireDevice: true }), { ok: false, reason: "missing_claim" });
  assert.deepEqual(await verify(await sign(claims({ dev: "dev_1" })), { ...opts, requireDevice: false }), { ok: false, reason: "malformed" });
});
