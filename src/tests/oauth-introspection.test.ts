import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { issueAccessToken } from "@/lib/access-tokens";
import { setSigningKeysForTests } from "@/lib/signing-keys";
import { createTestSession } from "./helpers";
import { makeSigningKey, signedRequest } from "./signing";
import { makeDpopKey, postProof, type DpopKey } from "./dpop-helpers";
import { POST as tokenRoute } from "@/app/api/v1/oauth/token/route";
import { POST as introspectRoute } from "@/app/api/v1/oauth/introspect/route";
import { POST as revokeRoute } from "@/app/api/v1/oauth/revoke/route";

const HOST = "https://auth.daywalker.dev";
const TOKEN_URL = `${HOST}/api/v1/oauth/token`;
const INTROSPECT_URL = `${HOST}/api/v1/oauth/introspect`;
const REVOKE_URL = `${HOST}/api/v1/oauth/revoke`;

let created = Math.floor(Date.now() / 1000) - 250;

describe("OAuth introspection (RFC 7662) and revocation (RFC 7009)", () => {
  let owner: { user: any };
  let apiKey: { rawToken: string; id: string };
  let other: { rawToken: string; id: string };
  let serviceSlug: string;
  const signKey = makeSigningKey("k1");
  const otherKey = makeSigningKey("k2");

  /** A fresh client-credentials session, bound to `key`. */
  const grant = async (key: DpopKey) => {
    const res = await tokenRoute(
      signedRequest(signKey.privateKey, {
        kid: "k1",
        body: JSON.stringify({ grant_type: "client_credentials" }),
        bearer: apiKey.rawToken,
        url: TOKEN_URL,
        created: created++,
        headers: { DPoP: await postProof(key, "/api/v1/oauth/token") },
      })
    );
    assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
    return res.json();
  };

  const refreshGrant = async (refreshToken: string, key: DpopKey) =>
    tokenRoute(
      new Request(TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.9",
          DPoP: await postProof(key, "/api/v1/oauth/token"),
        },
        body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken }),
      })
    );

  type Route = (request: Request) => Promise<Response>;

  /** Call an endpoint with a DPoP access token as the caller's proof. */
  const asDpop = async (
    route: Route,
    url: string,
    path: string,
    accessToken: string,
    key: DpopKey,
    body: Record<string, unknown>
  ) =>
    route(
      new Request(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.9",
          Authorization: `DPoP ${accessToken}`,
          DPoP: await postProof(key, path, accessToken),
        },
        body: JSON.stringify(body),
      })
    );

  /** Call an endpoint with an RFC 9421 signed request instead. */
  const asSigned = (
    route: Route,
    url: string,
    body: Record<string, unknown>,
    who: { key: ReturnType<typeof makeSigningKey>; kid: string; bearer: string } = { key: signKey, kid: "k1", bearer: apiKey.rawToken }
  ) =>
    route(
      signedRequest(who.key.privateKey, {
        kid: who.kid,
        body: JSON.stringify(body),
        bearer: who.bearer,
        url,
        created: created++,
      })
    );

  before(async () => {
    owner = await createTestSession("USER");
    const service = await dataStore.createService({
      name: "introspect",
      slug: `introspect-${Date.now()}`,
      rateLimitPerMinute: 600,
      rateLimitPerHour: 6000,
    });
    serviceSlug = service.slug;
    await dataStore.grantEntitlement(owner.user.id, service.id);

    const gen = await generateApiToken();
    const t = await dataStore.createToken({
      name: "t",
      keyPrefix: gen.keyPrefix,
      tokenHash: gen.tokenHash,
      userId: owner.user.id,
      serviceId: service.id,
      allowedOrigins: [],
    });
    apiKey = { rawToken: gen.rawToken, id: t.id };

    const gen2 = await generateApiToken();
    const t2 = await dataStore.createToken({
      name: "t2",
      keyPrefix: gen2.keyPrefix,
      tokenHash: gen2.tokenHash,
      userId: owner.user.id,
      serviceId: service.id,
      allowedOrigins: [],
    });
    other = { rawToken: gen2.rawToken, id: t2.id };

    setSigningKeysForTests({
      k1: { domain: "api.myapp.com", jwk: signKey.jwk },
      k2: { domain: "other.example.com", jwk: otherKey.jwk },
    });
  });
  after(() => setSigningKeysForTests(null));

  it("reports a live access token as active, with its claims", async () => {
    const key = await makeDpopKey();
    const { access_token } = await grant(key);

    const res = await asDpop(introspectRoute, INTROSPECT_URL, "/api/v1/oauth/introspect", access_token, key, { token: access_token });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get("cache-control"), "no-store");

    const body = await res.json();
    assert.strictEqual(body.active, true);
    assert.strictEqual(body.token_type, "DPoP");
    assert.strictEqual(body.iss, HOST);
    assert.strictEqual(body.scope, serviceSlug);
    assert.deepStrictEqual(body.services, [serviceSlug]);
    assert.deepStrictEqual(body.cnf, { jkt: key.jkt });
    assert.strictEqual(typeof body.exp, "number");
    assert.strictEqual(typeof body.jti, "string");
  });

  it("accepts either proof: a signed request returns the same answer as a DPoP token", async () => {
    const key = await makeDpopKey();
    const { access_token } = await grant(key);

    const viaDpop = await (
      await asDpop(introspectRoute, INTROSPECT_URL, "/api/v1/oauth/introspect", access_token, key, { token: access_token })
    ).json();
    const viaSignature = await (await asSigned(introspectRoute, INTROSPECT_URL, { token: access_token })).json();
    assert.deepStrictEqual(viaSignature, viaDpop);
  });

  it("introspects a refresh token while the family is current", async () => {
    const key = await makeDpopKey();
    const { refresh_token } = await grant(key);

    const body = await (
      await asSigned(introspectRoute, INTROSPECT_URL, { token: refresh_token, token_type_hint: "refresh_token" })
    ).json();
    assert.strictEqual(body.active, true);
    assert.strictEqual(body.aud?.[0], `${HOST}/api/v1/oauth/token`);
  });

  it("treats a rotated-out refresh token as inactive", async () => {
    const key = await makeDpopKey();
    const first = await grant(key);
    const rotated = await (await refreshGrant(first.refresh_token, key)).json();
    assert.ok(rotated.refresh_token);

    const old = await (await asSigned(introspectRoute, INTROSPECT_URL, { token: first.refresh_token })).json();
    assert.deepStrictEqual(old, { active: false });
    const current = await (await asSigned(introspectRoute, INTROSPECT_URL, { token: rotated.refresh_token })).json();
    assert.strictEqual(current.active, true);
  });

  it("returns the bare {active:false} for garbage and for an expired token, leaking nothing", async () => {
    const garbage = await asSigned(introspectRoute, INTROSPECT_URL, { token: "not.a.token" });
    assert.strictEqual(garbage.status, 200);
    assert.deepStrictEqual(await garbage.json(), { active: false });

    const expired = await issueAccessToken({
      sub: apiKey.id,
      sid: "no-such-session",
      user: { id: owner.user.id, name: null, email: "a@b.c" },
      keyId: "k1",
      domain: "api.myapp.com",
      services: [{ slug: serviceSlug, limits: { perMinute: 1, perHour: 1 }, features: {} }],
      ttlSeconds: -600,
    });
    const res = await asSigned(introspectRoute, INTROSPECT_URL, { token: expired.jwt });
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(Object.keys(await res.json()), ["active"]);
  });

  it("refuses an unauthenticated caller without ever answering active", async () => {
    const res = await introspectRoute(
      new Request(INTROSPECT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "whatever" }),
      })
    );
    assert.strictEqual(res.status, 401);
    const body = await res.json();
    assert.strictEqual(body.error, "invalid_client");
    assert.ok(!("active" in body));
  });

  it("rejects a request without a token", async () => {
    const res = await asSigned(introspectRoute, INTROSPECT_URL, {});
    assert.strictEqual(res.status, 400);
    assert.strictEqual((await res.json()).error, "invalid_request");
  });

  it("revokes a session, after which the token is inactive and cannot be refreshed", async () => {
    const key = await makeDpopKey();
    const { refresh_token, access_token } = await grant(key);

    const revoked = await asSigned(revokeRoute, REVOKE_URL, { token: refresh_token, token_type_hint: "refresh_token" });
    assert.strictEqual(revoked.status, 200);
    assert.strictEqual(await revoked.text(), "");

    assert.deepStrictEqual(await (await asSigned(introspectRoute, INTROSPECT_URL, { token: refresh_token })).json(), { active: false });
    // The access token still verifies cryptographically; introspection is what makes revocation visible.
    assert.deepStrictEqual(await (await asSigned(introspectRoute, INTROSPECT_URL, { token: access_token })).json(), { active: false });

    const refreshed = await refreshGrant(refresh_token, key);
    assert.strictEqual(refreshed.status, 400);
    assert.strictEqual((await refreshed.json()).error, "invalid_grant");
  });

  it("answers 200 with an empty body for an unknown token and for a repeat revocation", async () => {
    const key = await makeDpopKey();
    const { refresh_token } = await grant(key);

    const unknown = await asSigned(revokeRoute, REVOKE_URL, { token: "nope.nope.nope" });
    assert.strictEqual(unknown.status, 200);
    assert.strictEqual(await unknown.text(), "");

    const first = await asSigned(revokeRoute, REVOKE_URL, { token: refresh_token });
    const again = await asSigned(revokeRoute, REVOKE_URL, { token: refresh_token });
    assert.strictEqual(first.status, 200);
    assert.strictEqual(again.status, 200);
  });

  it("will not let one client revoke another client's session", async () => {
    const key = await makeDpopKey();
    const { refresh_token } = await grant(key);

    const res = await asSigned(revokeRoute, REVOKE_URL, { token: refresh_token }, { key: otherKey, kid: "k2", bearer: other.rawToken });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(await res.text(), "");

    const still = await (await asSigned(introspectRoute, INTROSPECT_URL, { token: refresh_token })).json();
    assert.strictEqual(still.active, true, "a foreign caller must not be able to revoke this session");
  });
});
