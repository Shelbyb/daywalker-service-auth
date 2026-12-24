import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { decodeJwt } from "jose";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { dpopAccessTokenHash } from "@/lib/dpop";
import { issueAccessToken } from "@/lib/access-tokens";
import { getAppUrl } from "@/lib/env";
import { setSigningKeysForTests } from "@/lib/signing-keys";
import { createTestSession } from "./helpers";
import { makeSigningKey, signedRequest } from "./signing";
import { makeDpopKey, dpopProof as proof, type DpopKey } from "./dpop-helpers";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as tokenRoute } from "@/app/api/v1/oauth/token/route";

const TOKEN_URL = "https://auth.daywalker.dev/api/v1/oauth/token";
const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";
const TOKEN_HTU = `${getAppUrl()}/api/v1/oauth/token`;
const VALIDATE_HTU = `${getAppUrl()}/api/v1/tokens/validate`;

let created = Math.floor(Date.now() / 1000) - 250;


describe("DPoP (RFC 9449) sender-constrained tokens", () => {
  let owner: { user: any };
  let apiKey: { rawToken: string; id: string };
  const signKey = makeSigningKey("k1");

  const grant = (dpop?: string) =>
    tokenRoute(
      signedRequest(signKey.privateKey, {
        kid: "k1",
        body: JSON.stringify({ grant_type: "client_credentials" }),
        bearer: apiKey.rawToken,
        url: TOKEN_URL,
        created: created++,
        headers: dpop ? { DPoP: dpop } : {},
      })
    );
  const refresh = (refreshToken: string, dpop?: string) =>
    tokenRoute(
      new Request(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9", ...(dpop ? { DPoP: dpop } : {}) },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
      })
    );
  const validate = (authorization: string, dpop?: string) =>
    validateRoute(
      new Request(VALIDATE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9", Authorization: authorization, ...(dpop ? { DPoP: dpop } : {}) },
        body: JSON.stringify({ token: apiKey.rawToken }),
      })
    );

  before(async () => {
    owner = await createTestSession("USER");
    const service = await dataStore.createService({ name: "dpop", slug: `dpop-${Date.now()}`, rateLimitPerMinute: 600, rateLimitPerHour: 6000 });
    await dataStore.grantEntitlement(owner.user.id, service.id);
    const gen = await generateApiToken();
    const t = await dataStore.createToken({ name: "t", keyPrefix: gen.keyPrefix, tokenHash: gen.tokenHash, userId: owner.user.id, serviceId: service.id, allowedOrigins: [] });
    apiKey = { rawToken: gen.rawToken, id: t.id };
    setSigningKeysForTests({ k1: { domain: "api.myapp.com", jwk: signKey.jwk } });
  });
  after(() => setSigningKeysForTests(null));

  const bound = async (key: DpopKey) => {
    const res = await grant(await proof(key, { htm: "POST", htu: TOKEN_HTU }));
    assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
    return res.json();
  };

  it("binds tokens to the proof key (cnf.jkt) and reports token_type DPoP", async () => {
    const key = await makeDpopKey();
    const body = await bound(key);
    assert.strictEqual(body.token_type, "DPoP");
    assert.deepStrictEqual(decodeJwt(body.access_token).cnf, { jkt: key.jkt });
    assert.deepStrictEqual(decodeJwt(body.refresh_token).cnf, { jkt: key.jkt });
  });

  it("refuses a token request without a DPoP proof", async () => {
    const res = await grant();
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.error, "invalid_dpop_proof");
    assert.strictEqual(body.code, "DPOP_REQUIRED");
  });

  it("refuses a refresh without a proof and a legacy unbound refresh token or access token", async () => {
    const key = await makeDpopKey();
    const legacy = await issueAccessToken({
      sub: apiKey.id,
      sid: "legacy-session",
      user: { id: owner.user.id, name: null, email: "a@b.c" },
      keyId: "k1",
      domain: "api.myapp.com",
      services: [{ slug: "dpop", limits: { perMinute: 1, perHour: 1 }, features: { exclusiveTier: false } }],
      ttlSeconds: 300,
    });
    const bearer = await validate(`Bearer ${legacy.jwt}`);
    assert.strictEqual(bearer.status, 401);
    assert.strictEqual((await bearer.json()).error, "DPOP_REQUIRED");
    const scheme = await validate(`DPoP ${legacy.jwt}`, await proof(key, { htm: "POST", htu: VALIDATE_HTU, ath: dpopAccessTokenHash(legacy.jwt) }));
    assert.strictEqual((await scheme.json()).error, "DPOP_REQUIRED");

    const refreshToken = (await bound(key)).refresh_token;
    const none = await refresh(refreshToken);
    assert.strictEqual((await none.json()).code, "DPOP_REQUIRED");
  });

  it("accepts a bound access token only with the DPoP scheme and a matching proof", async () => {
    const key = await makeDpopKey("ES256");
    const { access_token } = await bound(key);
    const ok = await validate(`DPoP ${access_token}`, await proof(key, { htm: "POST", htu: VALIDATE_HTU, ath: dpopAccessTokenHash(access_token) }));
    assert.strictEqual(ok.status, 200, JSON.stringify(await ok.clone().json()));

    const stolenAsBearer = await validate(`Bearer ${access_token}`);
    assert.strictEqual((await stolenAsBearer.json()).error, "DPOP_REQUIRED");
    const noProof = await validate(`DPoP ${access_token}`);
    assert.strictEqual((await noProof.json()).error, "DPOP_REQUIRED");

    const attacker = await makeDpopKey();
    const wrongKey = await validate(`DPoP ${access_token}`, await proof(attacker, { htm: "POST", htu: VALIDATE_HTU, ath: dpopAccessTokenHash(access_token) }));
    assert.strictEqual(wrongKey.status, 401);
    assert.strictEqual((await wrongKey.json()).error, "INVALID_DPOP_PROOF");
  });

  it("rejects proofs with a wrong method, URL, ath, age, typ or an embedded private key", async () => {
    const key = await makeDpopKey();
    const { access_token } = await bound(key);
    const ath = dpopAccessTokenHash(access_token);
    const now = Math.floor(Date.now() / 1000);
    const cases: Array<[string, Promise<string>]> = [
      ["method", proof(key, { htm: "GET", htu: VALIDATE_HTU, ath })],
      ["url", proof(key, { htm: "POST", htu: `${getAppUrl()}/api/v1/other`, ath })],
      ["ath", proof(key, { htm: "POST", htu: VALIDATE_HTU, ath: dpopAccessTokenHash("other") })],
      ["missing ath", proof(key, { htm: "POST", htu: VALIDATE_HTU })],
      ["stale", proof(key, { htm: "POST", htu: VALIDATE_HTU, ath, iat: now - 600 })],
      ["typ", proof(key, { htm: "POST", htu: VALIDATE_HTU, ath }, { typ: "JWT" })],
      ["private jwk", proof(key, { htm: "POST", htu: VALIDATE_HTU, ath }, { jwk: { ...key.jwk, d: "AAAA" } })],
    ];
    for (const [name, p] of cases) {
      const res = await validate(`DPoP ${access_token}`, await p);
      assert.strictEqual(res.status, 401, name);
      assert.strictEqual((await res.json()).error, "INVALID_DPOP_PROOF", name);
    }
  });

  it("refuses a replayed proof", async () => {
    const key = await makeDpopKey();
    const { access_token } = await bound(key);
    const p = await proof(key, { htm: "POST", htu: VALIDATE_HTU, ath: dpopAccessTokenHash(access_token) });
    assert.strictEqual((await validate(`DPoP ${access_token}`, p)).status, 200);
    const again = await validate(`DPoP ${access_token}`, p);
    assert.strictEqual((await again.json()).error, "DPOP_REPLAY");
  });

  it("rejects an invalid proof at the token endpoint", async () => {
    const key = await makeDpopKey();
    const res = await grant(await proof(key, { htm: "GET", htu: TOKEN_HTU }));
    assert.strictEqual(res.status, 400);
    assert.strictEqual((await res.json()).error, "invalid_dpop_proof");
  });

  it("a bound refresh token is useless without the key, and rotates bound to the same key", async () => {
    const key = await makeDpopKey();
    const first = await bound(key);

    const noProof = await refresh(first.refresh_token);
    assert.strictEqual(noProof.status, 400);
    assert.strictEqual((await noProof.json()).code, "DPOP_REQUIRED");
    const attacker = await makeDpopKey();
    const wrong = await refresh(first.refresh_token, await proof(attacker, { htm: "POST", htu: TOKEN_HTU }));
    assert.strictEqual(wrong.status, 400);

    // Those failures did not burn the refresh token
    const res = await refresh(first.refresh_token, await proof(key, { htm: "POST", htu: TOKEN_HTU }));
    assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
    const next = await res.json();
    assert.strictEqual(next.token_type, "DPoP");
    assert.deepStrictEqual(decodeJwt(next.access_token).cnf, { jkt: key.jkt });
  });

});
