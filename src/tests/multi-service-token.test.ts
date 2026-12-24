import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { jwtVerify, createLocalJWKSet, SignJWT } from "jose";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { getJwks, issueAccessToken } from "@/lib/access-tokens";
import { setSigningKeysForTests } from "@/lib/signing-keys";
import { createTestSession } from "./helpers";
import { makeSigningKey, signedRequest } from "./signing";
import { makeDpopKey, postProof } from "./dpop-helpers";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as tokenRoute } from "@/app/api/v1/oauth/token/route";
import { POST as createTokenRoute } from "@/app/api/v1/tokens/route";
import { PATCH as updateTokenRoute } from "@/app/api/v1/tokens/[id]/route";
import { POST as registerKeyRoute } from "@/app/api/v1/keys/register/route";
import prisma from "@/lib/prisma";

const TOKEN_URL = "https://auth.daywalker.dev/api/v1/oauth/token";
const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";

let created = Math.floor(Date.now() / 1000) - 200;
/** Ed25519 signatures are deterministic: a distinct `created` keeps every signed call unique (no replay). */
const nextCreated = () => created++;

/** DPoP is mandatory: this test client holds one key and proves possession on every call. */
const dpopKey = makeDpopKey();
const dpopFor = async (path: string, accessToken?: string) => postProof(await dpopKey, path, accessToken);

/** client_credentials grant: the client signs the request with its registered key. */
const clientCredentials = async (key: ReturnType<typeof makeSigningKey>, bearer: string, body: Record<string, unknown> = {}) =>
  tokenRoute(
    signedRequest(key.privateKey, {
      kid: "k1",
      body: JSON.stringify({ grant_type: "client_credentials", ...body }),
      bearer,
      url: TOKEN_URL,
      created: nextCreated(),
      headers: { DPoP: await dpopFor("/api/v1/oauth/token") },
    })
  );

const refresh = async (refreshToken: string, extra: Record<string, unknown> = {}) =>
  tokenRoute(
    new Request(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9", DPoP: await dpopFor("/api/v1/oauth/token") },
      body: JSON.stringify({ grant_type: "refresh_token", refresh_token: refreshToken, ...extra }),
    })
  );

const validate = async (rawToken: string, accessToken?: string) =>
  validateRoute(
    new Request(VALIDATE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.9",
        ...(accessToken
          ? { Authorization: `DPoP ${accessToken}`, DPoP: await dpopFor("/api/v1/tokens/validate", accessToken) }
          : {}),
      },
      body: JSON.stringify({ token: rawToken }),
    })
  );

async function verifyAccess(jwt: string, audience?: string) {
  const jwks = createLocalJWKSet(await getJwks());
  return jwtVerify(jwt, jwks, { issuer: "https://auth.daywalker.dev", typ: "at+jwt", ...(audience ? { audience } : {}) });
}

describe("Client credentials: one token, several services", () => {
  const stamp = Date.now();
  let owner: { user: any; token: string };
  let admin: { user: any; token: string };
  let gigpulse: any;
  let devpulse: any;
  let sonalyze: any;
  let multi: { rawToken: string; id: string };
  let single: { rawToken: string; id: string };
  const key = makeSigningKey("k1");

  const newToken = async (opts: { serviceId: string; additionalServiceIds?: string[]; allowedOrigins?: string[]; userId?: string }) => {
    const gen = await generateApiToken();
    const t = await dataStore.createToken({
      name: "t",
      keyPrefix: gen.keyPrefix,
      tokenHash: gen.tokenHash,
      userId: opts.userId ?? owner.user.id,
      serviceId: opts.serviceId,
      additionalServiceIds: opts.additionalServiceIds,
      allowedOrigins: opts.allowedOrigins ?? [],
    });
    return { rawToken: gen.rawToken, id: t.id };
  };

  const grant = async (bearer: string, body: Record<string, unknown> = {}) => {
    const res = await clientCredentials(key, bearer, body);
    assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
    return res.json();
  };

  before(async () => {
    owner = await createTestSession("USER");
    admin = await createTestSession("ADMIN");
    const mk = (slug: string) => dataStore.createService({ name: slug, slug: `${slug}-${stamp}`, rateLimitPerMinute: 60, rateLimitPerHour: 1000 });
    gigpulse = await mk("gigpulse");
    devpulse = await mk("devpulse");
    sonalyze = await mk("sonalyze");
    await dataStore.grantEntitlement(owner.user.id, gigpulse.id);
    await dataStore.grantEntitlement(owner.user.id, devpulse.id);

    multi = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id, gigpulse.id, devpulse.id] });
    single = await newToken({ serviceId: sonalyze.id });
    setSigningKeysForTests({ k1: { domain: "api.myapp.com", jwk: key.jwk } });
  });

  after(() => setSigningKeysForTests(null));

  it("stores additional services once and never repeats the primary", async () => {
    const token = await dataStore.getTokenById(multi.id);
    assert.deepStrictEqual(token?.additionalServices?.map((a) => a.serviceId), [devpulse.id]);
    assert.strictEqual(token?.additionalServices?.[0].service?.slug, devpulse.slug);
  });

  describe("validate (no service slug in the request)", () => {
    it("serves the token's primary service when the caller is anonymous, and lists them all", async () => {
      const res = await validate(multi.rawToken);
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.valid, true);
      assert.strictEqual(body.serviceSlug, gigpulse.slug);
      assert.deepStrictEqual([...body.services].sort(), [devpulse.slug, gigpulse.slug].sort());
    });

    it("ignores a serviceSlug sent by an old client", async () => {
      const res = await validateRoute(
        new Request(VALIDATE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: multi.rawToken, serviceSlug: sonalyze.slug }),
        })
      );
      assert.strictEqual(res.status, 200);
      assert.strictEqual((await res.json()).serviceSlug, gigpulse.slug);
    });

    it("requires only the token", async () => {
      const res = await validateRoute(
        new Request(VALIDATE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
      );
      assert.strictEqual(res.status, 400);
      assert.strictEqual((await res.json()).error, "INVALID_REQUEST");
    });

    it("serves the service the caller's access token is for", async () => {
      const { access_token } = await grant(multi.rawToken, { scope: devpulse.slug });
      const res = await validate(multi.rawToken, access_token);
      assert.strictEqual(res.status, 200);
      assert.strictEqual((await res.json()).serviceSlug, devpulse.slug);
    });

    it("refuses a caller whose credentials share no service with the token", async () => {
      const { access_token } = await grant(single.rawToken);
      const res = await validate(multi.rawToken, access_token);
      assert.strictEqual(res.status, 403);
      assert.strictEqual((await res.json()).error, "SERVICE_NOT_GRANTED");
    });

    it("keeps single-service tokens working and reports just their slug", async () => {
      const res = await validate(single.rawToken);
      assert.strictEqual(res.status, 200);
      assert.deepStrictEqual((await res.json()).services, [sonalyze.slug]);
    });

    it("stops accepting an additional service once the owner's entitlement is revoked", async () => {
      const token = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      const { access_token } = await grant(token.rawToken, { scope: devpulse.slug });
      assert.strictEqual((await validate(token.rawToken, access_token)).status, 200);

      await dataStore.revokeEntitlement(owner.user.id, devpulse.id);
      try {
        assert.strictEqual((await validate(token.rawToken, access_token)).status, 403);
        const anonymous = await (await validate(token.rawToken)).json();
        assert.deepStrictEqual(anonymous.services, [gigpulse.slug]);
      } finally {
        await dataStore.grantEntitlement(owner.user.id, devpulse.id);
      }
    });

    it("accepts the domain an access token proves against an allowlist", async () => {
      const userToken = await newToken({ serviceId: devpulse.id, allowedOrigins: ["api.myapp.com"] });
      const { access_token } = await grant(multi.rawToken);
      const res = await validate(userToken.rawToken, access_token);
      assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
      assert.strictEqual((await validate(userToken.rawToken)).status, 403);
    });

    it("rejects expired, garbage and refresh tokens used as access tokens", async () => {
      const expired = await issueAccessToken({
        sub: multi.id,
        sid: "fam",
        user: { id: owner.user.id, name: "x", email: "x@example.com" },
        keyId: "k1",
        domain: "api.myapp.com",
        services: [{ slug: gigpulse.slug, limits: { perMinute: 1, perHour: 1 }, features: {} }],
        ttlSeconds: -30,
      });
      const r1 = await validate(multi.rawToken, expired.jwt);
      assert.strictEqual(r1.status, 401);
      assert.strictEqual((await r1.json()).error, "ACCESS_TOKEN_EXPIRED");

      const r2 = await validate(multi.rawToken, "not.a.jwt");
      assert.strictEqual(r2.status, 401);
      assert.strictEqual((await r2.json()).error, "INVALID_ACCESS_TOKEN");

      const { refresh_token } = await grant(multi.rawToken);
      assert.strictEqual((await (await validate(multi.rawToken, refresh_token)).json()).error, "INVALID_ACCESS_TOKEN");
    });

    it("stops honouring an access token once its API key is revoked", async () => {
      const app = await newToken({ serviceId: gigpulse.id });
      const { access_token } = await grant(app.rawToken);
      await dataStore.revokeToken(app.id, owner.user.id);
      const res = await validate(multi.rawToken, access_token);
      assert.strictEqual(res.status, 401);
      assert.strictEqual((await res.json()).error, "INVALID_API_KEY");
    });

    it("still accepts a request signed per call, and checks the signing key covers a service", async () => {
      const userToken = await newToken({ serviceId: devpulse.id, allowedOrigins: ["api.myapp.com"] });
      const body = JSON.stringify({ token: userToken.rawToken });
      const ok = await validateRoute(signedRequest(key.privateKey, { kid: "k1", body, bearer: multi.rawToken, created: nextCreated() }));
      assert.strictEqual(ok.status, 200, JSON.stringify(await ok.clone().json()));

      const bad = await validateRoute(signedRequest(key.privateKey, { kid: "k1", body, bearer: single.rawToken, created: nextCreated() }));
      assert.strictEqual(bad.status, 403);
      assert.strictEqual((await bad.json()).error, "SERVICE_NOT_GRANTED");
    });
  });

  describe("token endpoint: client_credentials", () => {
    it("returns an access token listing every service slug, audience-bound to each", async () => {
      const body = await grant(multi.rawToken);
      assert.strictEqual(body.token_type, "DPoP");
      assert.strictEqual(body.expires_in, 900);
      assert.deepStrictEqual(body.services, [gigpulse.slug, devpulse.slug]);
      assert.strictEqual(body.scope, `${gigpulse.slug} ${devpulse.slug}`);
      assert.ok(body.refresh_token);

      const { payload } = await verifyAccess(body.access_token, devpulse.slug);
      assert.deepStrictEqual(payload.services, [gigpulse.slug, devpulse.slug]);
      assert.deepStrictEqual(payload.aud, [gigpulse.slug, devpulse.slug]);
      assert.strictEqual(payload.sub, multi.id);
      assert.strictEqual(payload.service, gigpulse.slug);
      assert.strictEqual(payload.domain, "api.myapp.com");
      assert.deepStrictEqual(Object.keys(payload.service_limits as object).sort(), [devpulse.slug, gigpulse.slug].sort());
      assert.deepStrictEqual((payload.service_limits as any)[devpulse.slug], { perMinute: 60, perHour: 1000 });

      await assert.rejects(verifyAccess(body.access_token, sonalyze.slug), /aud/);
    });

    it("can be narrowed with scope, and lifetime set with expires_in (clamped)", async () => {
      const body = await grant(multi.rawToken, { scope: devpulse.slug.toUpperCase(), expires_in: 5 });
      assert.deepStrictEqual(body.services, [devpulse.slug]);
      assert.strictEqual(body.expires_in, 300);
      const { payload } = await verifyAccess(body.access_token);
      assert.deepStrictEqual(payload.aud, [devpulse.slug]);
      assert.strictEqual(payload.service, devpulse.slug);
    });

    it("accepts a form-encoded body", async () => {
      const form = "grant_type=client_credentials&scope=" + devpulse.slug;
      const res = await tokenRoute(
        signedRequest(key.privateKey, {
          kid: "k1",
          body: form,
          bearer: multi.rawToken,
          url: TOKEN_URL,
          created: nextCreated(),
          headers: { "Content-Type": "application/x-www-form-urlencoded", DPoP: await dpopFor("/api/v1/oauth/token") },
        })
      );
      assert.strictEqual(res.status, 200);
      assert.deepStrictEqual((await res.json()).services, [devpulse.slug]);
    });

    it("refuses (instead of silently narrowing) a service the key doesn't cover", async () => {
      const res = await clientCredentials(key, multi.rawToken, { scope: `${gigpulse.slug} ${sonalyze.slug}` });
      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.strictEqual(body.error, "invalid_scope");
      assert.strictEqual(body.code, "SERVICE_NOT_GRANTED");
      assert.match(body.message, new RegExp(sonalyze.slug));
      assert.deepStrictEqual(body.services, [gigpulse.slug, devpulse.slug]);
    });

    it("rejects a malformed scope, expires_in and grant_type", async () => {
      for (const scope of [[], [1], "  "]) {
        const res = await clientCredentials(key, multi.rawToken, { scope });
        assert.strictEqual(res.status, 400, JSON.stringify(scope));
      }
      assert.strictEqual((await clientCredentials(key, multi.rawToken, { expires_in: "soon" })).status, 400);
      const bad = await clientCredentials(key, multi.rawToken, { grant_type: "password" });
      assert.strictEqual(bad.status, 400);
      assert.strictEqual((await bad.json()).error, "unsupported_grant_type");
    });

    it("leaves out services that are inactive or no longer entitled", async () => {
      const token = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      await dataStore.revokeEntitlement(owner.user.id, devpulse.id);
      try {
        assert.deepStrictEqual((await grant(token.rawToken)).services, [gigpulse.slug]);
      } finally {
        await dataStore.grantEntitlement(owner.user.id, devpulse.id);
      }

      const inactive = await dataStore.createService({ name: "off", slug: `off-${stamp}`, rateLimitPerMinute: 10, rateLimitPerHour: 100 });
      await dataStore.grantEntitlement(owner.user.id, inactive.id);
      const t2 = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [inactive.id] });
      await dataStore.updateService(inactive.id, { isActive: false });
      assert.deepStrictEqual((await grant(t2.rawToken)).services, [gigpulse.slug]);
    });

    it("still works for a single-service key, with a one-entry list", async () => {
      const body = await grant(single.rawToken);
      const { payload } = await verifyAccess(body.access_token, sonalyze.slug);
      assert.deepStrictEqual(payload.services, [sonalyze.slug]);
      assert.strictEqual(payload.service, sonalyze.slug);
    });

    it("requires a signed request", async () => {
      const res = await tokenRoute(
        new Request(TOKEN_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${multi.rawToken}`, DPoP: await dpopFor("/api/v1/oauth/token") },
          body: JSON.stringify({ grant_type: "client_credentials" }),
        })
      );
      assert.strictEqual(res.status, 401);
      assert.strictEqual((await res.json()).error, "invalid_client");
    });

    it("applies the client's own allowlist", async () => {
      const locked = await newToken({ serviceId: gigpulse.id, allowedOrigins: ["other.example.com"] });
      const res = await clientCredentials(key, locked.rawToken);
      assert.strictEqual(res.status, 403);
      assert.strictEqual((await res.json()).code, "DOMAIN_MISMATCH");

      const allowed = await newToken({ serviceId: gigpulse.id, allowedOrigins: ["api.myapp.com"] });
      assert.strictEqual((await clientCredentials(key, allowed.rawToken)).status, 200);
    });
  });

  describe("JWT hardening", () => {
    it("carries the user's UUID, name and email, a jti, nbf and a 15 minute lifetime", async () => {
      const body = await grant(multi.rawToken);
      const { payload, protectedHeader } = await verifyAccess(body.access_token);
      const dbUser = await prisma.user.findUnique({ where: { id: owner.user.id } });
      assert.match(dbUser!.uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      assert.deepStrictEqual(payload.user, { id: dbUser!.uuid, name: dbUser!.name, email: dbUser!.email });
      assert.strictEqual(payload.client_id, multi.id);
      assert.ok(payload.jti && payload.sid && payload.nbf && payload.iat);
      assert.strictEqual(payload.exp! - payload.iat!, 900);
      assert.strictEqual(protectedHeader.alg, "EdDSA");
      assert.strictEqual(protectedHeader.typ, "at+jwt");
    });

    it("gives every token a distinct jti", async () => {
      const a = await verifyAccess((await grant(multi.rawToken)).access_token);
      const b = await verifyAccess((await grant(multi.rawToken)).access_token);
      assert.notStrictEqual(a.payload.jti, b.payload.jti);
    });

    it("never lets the access lifetime exceed 15 minutes", async () => {
      const body = await grant(multi.rawToken, { expires_in: 86400 });
      assert.strictEqual(body.expires_in, 900);
    });

    it("rejects alg=none and HMAC-signed forgeries", async () => {
      const { access_token } = await grant(multi.rawToken);
      const [h, p] = access_token.split(".");
      const header = JSON.parse(Buffer.from(h, "base64url").toString());
      const none = `${Buffer.from(JSON.stringify({ ...header, alg: "none" })).toString("base64url")}.${p}.`;
      const r1 = await validate(multi.rawToken, none);
      assert.strictEqual(r1.status, 401);
      assert.strictEqual((await r1.json()).error, "INVALID_ACCESS_TOKEN");

      // Algorithm confusion: HS256 "signed" with the public key as the secret
      const jwks = await getJwks();
      const secret = Buffer.from(JSON.stringify(jwks.keys[0]));
      const hs = await new SignJWT(JSON.parse(Buffer.from(p, "base64url").toString()))
        .setProtectedHeader({ alg: "HS256", typ: "at+jwt", kid: header.kid })
        .sign(secret);
      const r2 = await validate(multi.rawToken, hs);
      assert.strictEqual(r2.status, 401);
      assert.strictEqual((await r2.json()).error, "INVALID_ACCESS_TOKEN");
    });

    it("rejects a token signed for another issuer or a tampered payload", async () => {
      const { access_token } = await grant(multi.rawToken);
      const [h, p, sig] = access_token.split(".");
      const claims = JSON.parse(Buffer.from(p, "base64url").toString());
      const forged = `${h}.${Buffer.from(JSON.stringify({ ...claims, services: ["sonalyze"] })).toString("base64url")}.${sig}`;
      assert.strictEqual((await (await validate(multi.rawToken, forged)).json()).error, "INVALID_ACCESS_TOKEN");
    });

    it("stops honouring access tokens of a session whose refresh token was replayed", async () => {
      const first = await grant(multi.rawToken);
      assert.strictEqual((await validate(multi.rawToken, first.access_token)).status, 200);
      await refresh(first.refresh_token);
      assert.strictEqual((await refresh(first.refresh_token)).status, 400);
      const res = await validate(multi.rawToken, first.access_token);
      assert.strictEqual(res.status, 401);
      assert.strictEqual((await res.json()).error, "SESSION_REVOKED");
    });

    it("stores the family in the database and marks it revoked on reuse", async () => {
      const first = await grant(multi.rawToken);
      const sid = (await verifyAccess(first.access_token)).payload.sid as string;
      let row = await prisma.refreshTokenFamily.findUnique({ where: { id: sid } });
      assert.strictEqual(row?.rotations, 0);
      assert.strictEqual(row?.revokedAt, null);
      await refresh(first.refresh_token);
      row = await prisma.refreshTokenFamily.findUnique({ where: { id: sid } });
      assert.strictEqual(row?.rotations, 1);
      await refresh(first.refresh_token);
      row = await prisma.refreshTokenFamily.findUnique({ where: { id: sid } });
      assert.ok(row?.revokedAt);
      assert.strictEqual(row?.revokedReason, "refresh_token_reuse");
    });
  });

  describe("token endpoint: refresh_token", () => {
    it("trades a refresh token for a new access token and a rotated refresh token", async () => {
      const first = await grant(multi.rawToken);
      const res = await refresh(first.refresh_token);
      assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
      const next = await res.json();
      assert.deepStrictEqual(next.services, [gigpulse.slug, devpulse.slug]);
      assert.notStrictEqual(next.refresh_token, first.refresh_token);
      assert.strictEqual((await verifyAccess(next.access_token, devpulse.slug)).payload.domain, "api.myapp.com");
      assert.strictEqual((await validate(multi.rawToken, next.access_token)).status, 200);
      // the session keeps its original end time
      assert.ok(Math.abs(next.refresh_expires_in - first.refresh_expires_in) <= 2);
    });

    it("keeps working across several rotations", async () => {
      let current = (await grant(multi.rawToken)).refresh_token;
      for (let i = 0; i < 3; i++) {
        const res = await refresh(current);
        assert.strictEqual(res.status, 200);
        current = (await res.json()).refresh_token;
      }
    });

    it("revokes the whole session when a used refresh token is replayed", async () => {
      const first = await grant(multi.rawToken);
      const second = await (await refresh(first.refresh_token)).json();
      const replay = await refresh(first.refresh_token);
      assert.strictEqual(replay.status, 400);
      assert.strictEqual((await replay.json()).error, "invalid_grant");
      // the newer token from the same session is dead too
      assert.strictEqual((await refresh(second.refresh_token)).status, 400);
    });

    it("can narrow the scope but never widen it", async () => {
      const narrow = await grant(multi.rawToken, { scope: devpulse.slug });
      const widen = await refresh(narrow.refresh_token, { scope: `${devpulse.slug} ${gigpulse.slug}` });
      assert.strictEqual(widen.status, 403);
      assert.strictEqual((await widen.json()).error, "invalid_scope");

      const both = await grant(multi.rawToken);
      const sub = await refresh(both.refresh_token, { scope: gigpulse.slug });
      assert.deepStrictEqual((await sub.json()).services, [gigpulse.slug]);
    });

    it("rejects access tokens, garbage and missing refresh tokens", async () => {
      const { access_token } = await grant(multi.rawToken);
      for (const bad of [access_token, "garbage", undefined]) {
        const res = await refresh(bad as string);
        assert.strictEqual(res.status, 400);
        assert.strictEqual((await res.json()).error, "invalid_grant");
      }
    });

    it("ends the session when the API key is revoked", async () => {
      const app = await newToken({ serviceId: gigpulse.id });
      const { refresh_token } = await grant(app.rawToken);
      await dataStore.revokeToken(app.id, owner.user.id);
      const res = await refresh(refresh_token);
      assert.strictEqual(res.status, 400);
      assert.strictEqual((await res.json()).error, "invalid_grant");
    });

    it("ends the session when the signing key is removed", async () => {
      const { refresh_token } = await grant(multi.rawToken);
      setSigningKeysForTests({});
      try {
        assert.strictEqual((await refresh(refresh_token)).status, 400);
      } finally {
        setSigningKeysForTests({ k1: { domain: "api.myapp.com", jwk: key.jwk } });
      }
    });

    it("re-checks the client's allowlist on refresh", async () => {
      const app = await newToken({ serviceId: gigpulse.id, allowedOrigins: ["api.myapp.com"] });
      const { refresh_token } = await grant(app.rawToken);
      await dataStore.updateToken(app.id, { allowedOrigins: ["other.example.com"] }, owner.user.id);
      const res = await refresh(refresh_token);
      assert.strictEqual(res.status, 403);
      assert.strictEqual((await res.json()).code, "DOMAIN_MISMATCH");
    });
  });

  describe("token API", () => {
    // A fresh user, so the per-service token quota used up above doesn't interfere
    let apiOwner: { user: any; token: string };
    before(async () => {
      apiOwner = await createTestSession("USER");
      await dataStore.grantEntitlement(apiOwner.user.id, gigpulse.id);
      await dataStore.grantEntitlement(apiOwner.user.id, devpulse.id);
    });

    const post = (session: { token: string }, body: Record<string, unknown>) =>
      createTokenRoute(
        new Request("http://localhost:3000/api/v1/tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
          body: JSON.stringify(body),
        })
      );
    const patch = (session: { token: string }, id: string, body: Record<string, unknown>) =>
      updateTokenRoute(
        new Request(`http://localhost:3000/api/v1/tokens/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id }) }
      );

    it("creates a token covering several entitled services", async () => {
      const res = await post(apiOwner, { name: "multi", serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      assert.strictEqual(res.status, 201);
      const body = await res.json();
      assert.deepStrictEqual(body.token.additionalServices.map((a: any) => a.serviceId), [devpulse.id]);
    });

    it("refuses an additional service the user isn't entitled to", async () => {
      const res = await post(apiOwner, { name: "nope", serviceId: gigpulse.id, additionalServiceIds: [sonalyze.id] });
      assert.strictEqual(res.status, 403);
    });

    it("refuses an unknown service and malformed lists", async () => {
      assert.strictEqual((await post(apiOwner, { name: "x", serviceId: gigpulse.id, additionalServiceIds: ["missing"] })).status, 404);
      assert.strictEqual((await post(apiOwner, { name: "x", serviceId: gigpulse.id, additionalServiceIds: "devpulse" })).status, 400);
    });

    it("lets an admin cover any service, and replaces the list on PATCH", async () => {
      const res = await post(admin, { name: "admin multi", serviceId: gigpulse.id, additionalServiceIds: [devpulse.id, sonalyze.id] });
      assert.strictEqual(res.status, 201);
      const created = (await res.json()).token;
      assert.strictEqual(created.additionalServices.length, 2);

      const updated = await patch(admin, created.id, { additionalServiceIds: [sonalyze.id] });
      assert.strictEqual(updated.status, 200);
      assert.deepStrictEqual((await updated.json()).token.additionalServices.map((a: any) => a.serviceId), [sonalyze.id]);

      const cleared = await patch(admin, created.id, { additionalServiceIds: [] });
      assert.deepStrictEqual((await cleared.json()).token.additionalServices, []);
    });

    it("keeps the additional services when a PATCH doesn't mention them", async () => {
      const t = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id], userId: apiOwner.user.id });
      const res = await patch(apiOwner, t.id, { name: "renamed" });
      assert.strictEqual(res.status, 200);
      assert.strictEqual((await res.json()).token.additionalServices.length, 1);
    });
  });

  describe("key registration", () => {
    const register = (bearer: string, body: Record<string, unknown>) =>
      registerKeyRoute(
        new Request("https://auth.daywalker.dev/api/v1/keys/register", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
          body: JSON.stringify(body),
        })
      );
    const keyBody = (keyId: string, domain: string) => ({
      keyId,
      domain,
      publicKey: { kty: "OKP", crv: "Ed25519", x: makeSigningKey().jwk.x },
    });

    it("registers a key without naming a service: the key's grant comes from the API key", async () => {
      const t = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      assert.strictEqual((await register(t.rawToken, keyBody(`ka-${stamp}`, "gigpulse.daywalker.dev"))).status, 201);
      assert.strictEqual((await register(t.rawToken, keyBody(`kb-${stamp}`, "devpulse.daywalker.dev"))).status, 201);
    });

    it("keeps one domain's key active when another domain registers its own", async () => {
      const t = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      assert.strictEqual((await register(t.rawToken, keyBody(`ke-${stamp}`, "one.daywalker.dev"))).status, 201);
      assert.strictEqual((await register(t.rawToken, keyBody(`kf-${stamp}`, "two.daywalker.dev"))).status, 201);
      // rotating the key for one domain still demotes that domain's old key
      assert.strictEqual((await register(t.rawToken, keyBody(`kg-${stamp}`, "one.daywalker.dev"))).status, 201);

      const rows = await prisma.serviceSigningKey.findMany({
        where: { serviceId: gigpulse.id, keyId: { in: [`ke-${stamp}`, `kf-${stamp}`, `kg-${stamp}`] } },
      });
      const status = Object.fromEntries(rows.map((r) => [r.keyId, r.status]));
      assert.deepStrictEqual(status, { [`ke-${stamp}`]: "ROTATING", [`kf-${stamp}`]: "ACTIVE", [`kg-${stamp}`]: "ACTIVE" });
    });
  });
});
