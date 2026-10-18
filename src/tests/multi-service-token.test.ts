import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { jwtVerify, createLocalJWKSet } from "jose";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { getLeaseJwks } from "@/lib/lease-keys";
import { setSigningKeysForTests } from "@/lib/signing-keys";
import { createTestSession } from "./helpers";
import { makeSigningKey, signedRequest } from "./signing";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as issueLeaseRoute } from "@/app/api/v1/leases/issue/route";
import { POST as createTokenRoute } from "@/app/api/v1/tokens/route";
import { PATCH as updateTokenRoute } from "@/app/api/v1/tokens/[id]/route";
import { POST as registerKeyRoute } from "@/app/api/v1/keys/register/route";
import prisma from "@/lib/prisma";

const LEASE_URL = "https://auth.daywalker.dev/api/v1/leases/issue";
const VALIDATE_URL = "https://auth.daywalker.dev/api/v1/tokens/validate";

let created = Math.floor(Date.now() / 1000) - 200;
/** Ed25519 signatures are deterministic: a distinct `created` keeps every signed call unique (no replay). */
const nextCreated = () => created++;

const issueLease = (key: ReturnType<typeof makeSigningKey>, bearer: string, body: Record<string, unknown> = {}) =>
  issueLeaseRoute(
    signedRequest(key.privateKey, { kid: "k1", body: JSON.stringify(body), bearer, url: LEASE_URL, created: nextCreated() })
  );

const validate = (rawToken: string, serviceSlug: string) =>
  validateRoute(
    new Request(VALIDATE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.9" },
      body: JSON.stringify({ token: rawToken, serviceSlug }),
    })
  );

async function verifyLease(jwt: string, audience?: string) {
  const jwks = createLocalJWKSet(await getLeaseJwks());
  return jwtVerify(jwt, jwks, { issuer: "https://auth.daywalker.dev", ...(audience ? { audience } : {}) });
}

describe("One token, several services", () => {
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
    const gen = generateApiToken();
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

  it("validates the token for each service it covers and lists them all", async () => {
    for (const svc of [gigpulse, devpulse]) {
      const res = await validate(multi.rawToken, svc.slug);
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.valid, true);
      assert.strictEqual(body.serviceSlug, svc.slug);
      assert.deepStrictEqual([...body.services].sort(), [devpulse.slug, gigpulse.slug].sort());
    }
  });

  it("refuses a service the token doesn't cover", async () => {
    const res = await validate(multi.rawToken, sonalyze.slug);
    assert.strictEqual(res.status, 403);
    assert.strictEqual((await res.json()).error, "INVALID_TOKEN");
  });

  it("keeps single-service tokens working and reports just their slug", async () => {
    const res = await validate(single.rawToken, sonalyze.slug);
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual((await res.json()).services, [sonalyze.slug]);
  });

  it("stops accepting an additional service once the owner's entitlement is revoked", async () => {
    const token = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
    assert.strictEqual((await validate(token.rawToken, devpulse.slug)).status, 200);

    await dataStore.revokeEntitlement(owner.user.id, devpulse.id);
    try {
      const res = await validate(token.rawToken, devpulse.slug);
      assert.strictEqual(res.status, 403);
      assert.strictEqual((await validate(token.rawToken, gigpulse.slug)).status, 200);
    } finally {
      await dataStore.grantEntitlement(owner.user.id, devpulse.id);
    }
  });

  describe("JWT lease", () => {
    it("lists every service slug and is audience-bound to each of them", async () => {
      const res = await issueLease(key, multi.rawToken);
      assert.strictEqual(res.status, 201);
      const body = await res.json();
      assert.deepStrictEqual(body.services, [gigpulse.slug, devpulse.slug]);

      const { payload } = await verifyLease(body.lease, devpulse.slug);
      assert.deepStrictEqual(payload.services, [gigpulse.slug, devpulse.slug]);
      assert.deepStrictEqual(payload.aud, [gigpulse.slug, devpulse.slug]);
      assert.strictEqual(payload.sub, multi.id);
      assert.strictEqual(payload.service, gigpulse.slug);
      assert.strictEqual(payload.domain, "api.myapp.com");
      assert.deepStrictEqual(Object.keys(payload.service_limits as object).sort(), [devpulse.slug, gigpulse.slug].sort());
      assert.deepStrictEqual((payload.service_limits as any)[devpulse.slug], { perMinute: 60, perHour: 1000 });

      await assert.rejects(verifyLease(body.lease, sonalyze.slug), /aud/);
    });

    it("can be narrowed to a subset of the token's services", async () => {
      const res = await issueLease(key, multi.rawToken, { services: [devpulse.slug.toUpperCase()] });
      assert.strictEqual(res.status, 201);
      const { payload } = await verifyLease((await res.json()).lease);
      assert.deepStrictEqual(payload.services, [devpulse.slug]);
      assert.deepStrictEqual(payload.aud, [devpulse.slug]);
      assert.strictEqual(payload.service, devpulse.slug);
    });

    it("refuses (instead of silently narrowing) a service the key doesn't cover", async () => {
      const res = await issueLease(key, multi.rawToken, { services: [gigpulse.slug, sonalyze.slug] });
      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.strictEqual(body.error, "SERVICE_NOT_GRANTED");
      assert.match(body.message, new RegExp(sonalyze.slug));
      assert.deepStrictEqual(body.services, [gigpulse.slug, devpulse.slug]);
    });

    it("rejects a malformed services list", async () => {
      for (const services of [[], "gigpulse", [1], [""]]) {
        const res = await issueLease(key, multi.rawToken, { services });
        assert.strictEqual(res.status, 400, JSON.stringify(services));
      }
    });

    it("leaves out services that are inactive or no longer entitled", async () => {
      const token = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      await dataStore.revokeEntitlement(owner.user.id, devpulse.id);
      try {
        const res = await issueLease(key, token.rawToken);
        assert.deepStrictEqual((await res.json()).services, [gigpulse.slug]);
      } finally {
        await dataStore.grantEntitlement(owner.user.id, devpulse.id);
      }

      const inactive = await dataStore.createService({ name: "off", slug: `off-${stamp}`, rateLimitPerMinute: 10, rateLimitPerHour: 100 });
      await dataStore.grantEntitlement(owner.user.id, inactive.id);
      const t2 = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [inactive.id] });
      await dataStore.updateService(inactive.id, { isActive: false });
      const res2 = await issueLease(key, t2.rawToken);
      assert.deepStrictEqual((await res2.json()).services, [gigpulse.slug]);
    });

    it("still issues single-service leases, now with a one-entry list", async () => {
      const res = await issueLease(key, single.rawToken);
      assert.strictEqual(res.status, 201);
      const { payload } = await verifyLease((await res.json()).lease, sonalyze.slug);
      assert.deepStrictEqual(payload.services, [sonalyze.slug]);
      assert.strictEqual(payload.service, sonalyze.slug);
    });

    it("requires a signed request", async () => {
      const res = await issueLeaseRoute(
        new Request(LEASE_URL, { method: "POST", headers: { Authorization: `Bearer ${multi.rawToken}` }, body: "{}" })
      );
      assert.strictEqual(res.status, 401);
    });
  });

  describe("signed validation with an allowlist", () => {
    it("accepts a signing key that covers the service being validated", async () => {
      // A user's token for devpulse, only callable from api.myapp.com
      const userToken = await newToken({ serviceId: devpulse.id, allowedOrigins: ["api.myapp.com"] });
      const body = JSON.stringify({ token: userToken.rawToken, serviceSlug: devpulse.slug });
      const res = await validateRoute(
        signedRequest(key.privateKey, { kid: "k1", body, bearer: multi.rawToken, created: nextCreated() })
      );
      assert.strictEqual(res.status, 200, JSON.stringify(await res.clone().json()));
    });

    it("rejects a signing key that doesn't cover the service being validated", async () => {
      const userToken = await newToken({ serviceId: devpulse.id, allowedOrigins: ["api.myapp.com"] });
      const body = JSON.stringify({ token: userToken.rawToken, serviceSlug: devpulse.slug });
      const res = await validateRoute(
        signedRequest(key.privateKey, { kid: "k1", body, bearer: single.rawToken, created: nextCreated() })
      );
      assert.strictEqual(res.status, 401);
      assert.strictEqual((await res.json()).error, "INVALID_SIGNATURE");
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
    const keyBody = (keyId: string, domain: string, extra: Record<string, unknown> = {}) => ({
      keyId,
      domain,
      publicKey: { kty: "OKP", crv: "Ed25519", x: makeSigningKey().jwk.x },
      ...extra,
    });

    it("accepts a key for any service the API key covers, and for older SDKs that name none", async () => {
      const t = await newToken({ serviceId: gigpulse.id, additionalServiceIds: [devpulse.id] });
      assert.strictEqual((await register(t.rawToken, keyBody(`ka-${stamp}`, "gigpulse.daywalker.dev", { serviceSlug: gigpulse.slug }))).status, 201);
      assert.strictEqual((await register(t.rawToken, keyBody(`kb-${stamp}`, "devpulse.daywalker.dev", { serviceSlug: devpulse.slug.toUpperCase() }))).status, 201);
      assert.strictEqual((await register(t.rawToken, keyBody(`kc-${stamp}`, "legacy.daywalker.dev"))).status, 201);
      assert.strictEqual(
        (await register(t.rawToken, keyBody(`kh-${stamp}`, "both.daywalker.dev", { serviceSlug: `${gigpulse.slug}, ${devpulse.slug}` }))).status,
        201
      );
    });

    it("fails early for a service the API key doesn't cover", async () => {
      const t = await newToken({ serviceId: gigpulse.id });
      const res = await register(t.rawToken, keyBody(`kd-${stamp}`, "x.daywalker.dev", { serviceSlug: devpulse.slug }));
      assert.strictEqual(res.status, 403);
      const body = await res.json();
      assert.strictEqual(body.error, "service_not_covered");
      assert.match(body.message, new RegExp(gigpulse.slug));

      const mixed = await register(t.rawToken, keyBody(`ki-${stamp}`, "x.daywalker.dev", { serviceSlug: `${gigpulse.slug},${devpulse.slug}` }));
      assert.strictEqual(mixed.status, 403);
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
