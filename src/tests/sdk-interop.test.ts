import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { setSigningKeysForTests } from "@/lib/request-signature";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as connectRoute } from "@/app/api/v1/tokens/[id]/connect/route";
import { createDaywalker, generateSigningKey, publicHostname, resolveConfig } from "../../packages/sdk/src/index";
import { createTestSession } from "./helpers";

/** Hand the SDK's requests straight to the validate route, as if connecting from `ip`. */
function routeFetch(ip: string): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    assert.strictEqual(url.pathname, "/api/v1/tokens/validate");
    const headers = new Headers(init?.headers);
    headers.set("x-forwarded-for", ip);
    return validateRoute(new Request(url, { method: init?.method, headers, body: init?.body as string }));
  };
}

describe("SDK ↔ server interop", () => {
  let user: { user: any; token: string };
  let service: any;

  before(async () => {
    user = await createTestSession("USER");
    service = await dataStore.createService({ name: "SDK Interop", slug: `sdk-interop-${Date.now()}`, status: "ACTIVE" });
  });
  after(() => setSigningKeysForTests(null));

  async function token(allowedOrigins: string[]) {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    await dataStore.createToken({ name: "SDK", keyPrefix, tokenHash, userId: user.user.id, serviceId: service.id, allowedOrigins });
    return rawToken;
  }

  it("validates with signatures the server accepts, from any host IP", async () => {
    const key = generateSigningKey();
    const client = createDaywalker({
      env: {
        DAYWALKER_API_KEY: await token(["*.daywalker.dev"]),
        DAYWALKER_SERVICE_SLUG: service.slug,
        DAYWALKER_SIGNING_KEY: key.privateKey,
        // The domain comes from the public URL, never the container's bind address
        APP_URL: "https://newapp.daywalker.dev",
      },
      fetch: routeFetch("161.35.49.99"),
    });
    setSigningKeysForTests({ "newapp.daywalker.dev": client.keys() });

    const result = await client.validateToken();
    assert.strictEqual(result.valid, true, JSON.stringify(result.data));
    assert.strictEqual(result.signed, true);
    assert.strictEqual(result.data.rateLimitHourly?.limit, 1000);
  });

  it("is rejected when the domain doesn't publish the key", async () => {
    const client = createDaywalker({
      env: {
        DAYWALKER_API_KEY: await token(["*.daywalker.dev"]),
        DAYWALKER_SERVICE_SLUG: service.slug,
        DAYWALKER_SIGNING_KEY: generateSigningKey().privateKey,
        DAYWALKER_DOMAIN: "other.daywalker.dev",
      },
      fetch: routeFetch("161.35.49.99"),
      cacheTtlMs: 0,
    });
    setSigningKeysForTests({ "other.daywalker.dev": { keys: [generateSigningKey().publicJwk] } });
    const result = await client.validateToken();
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.status, 403);
    assert.match(result.data.message ?? "", /Invalid domain signature/);
  });

  it("reads the service slug from DAYWALKER_SERVICE_SLUG and reports missing config", async () => {
    const missing = resolveConfig({ env: {} });
    assert.deepStrictEqual(missing.problems.slice(0, 2), ["DAYWALKER_API_KEY is not set", "DAYWALKER_SERVICE_SLUG is not set"]);
    const res = await createDaywalker({ env: { DAYWALKER_API_KEY: "srv_live_x" } }).validateToken();
    assert.strictEqual(res.valid, false);
    assert.match(res.data.message ?? "", /DAYWALKER_SERVICE_SLUG/);
  });

  it("never treats internal addresses as the public domain", () => {
    for (const bad of ["http://0.0.0.0:3000", "localhost:3000", "http://127.0.0.1", "10.0.0.4", "[::1]", "myhost"]) {
      assert.strictEqual(publicHostname(bad), null, bad);
    }
    assert.strictEqual(publicHostname("https://Sonalyze.Daywalker.dev/path"), "sonalyze.daywalker.dev");
    const cfg = resolveConfig({ env: { NEXTAUTH_URL: "http://0.0.0.0:3000", NEXT_PUBLIC_APP_URL: "https://gigpulse.daywalker.dev" } });
    assert.strictEqual(cfg.domain, "gigpulse.daywalker.dev");
    assert.strictEqual(cfg.domainSource, "NEXT_PUBLIC_APP_URL");
  });

  it("publishes current and previous keys during a rotation", () => {
    const current = generateSigningKey();
    const previous = generateSigningKey();
    const client = createDaywalker({
      env: { DAYWALKER_SIGNING_KEY: current.privateKey, DAYWALKER_SIGNING_KEY_PREVIOUS: previous.privateKey },
    });
    assert.deepStrictEqual(
      client.keys().keys.map((k) => k.kid),
      [current.publicJwk.kid, previous.publicJwk.kid]
    );
    assert.ok(client.keys().keys.every((k) => !("d" in k)), "never publishes private key material");
  });

  describe("Connect a service (POST /tokens/:id/connect)", () => {
    async function ownToken(allowedOrigins: string[]) {
      const { tokenHash, keyPrefix } = generateApiToken();
      return dataStore.createToken({ name: "Conn", keyPrefix, tokenHash, userId: user.user.id, serviceId: service.id, allowedOrigins });
    }
    const call = (id: string, body: unknown, sessionToken = user.token) =>
      connectRoute(
        new Request(`http://localhost/api/v1/tokens/${id}/connect`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id }) }
      );

    it("verifies a domain's published keys and returns setup commands with the service slug", async () => {
      const t = await ownToken(["203.0.113.7"]);
      setSigningKeysForTests({ "app1.daywalker.dev": { keys: [generateSigningKey().publicJwk] } });
      const res = await call(t.id, { domain: "https://App1.daywalker.dev/", action: "verify" });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.keys.ok, true);
      assert.strictEqual(body.coveredBy, null);
      assert.strictEqual(body.setup.init, `npx daywalker init --domain app1.daywalker.dev --service ${service.slug}`);
    });

    it("adds the domain to allowed callers once its keys are live", async () => {
      const t = await ownToken(["203.0.113.7"]);
      setSigningKeysForTests({ "app2.daywalker.dev": { keys: [generateSigningKey().publicJwk] } });
      const res = await call(t.id, { domain: "app2.daywalker.dev", action: "connect" });
      assert.strictEqual(res.status, 200);
      assert.deepStrictEqual((await res.json()).allowlist, ["203.0.113.7", "app2.daywalker.dev"]);
      assert.deepStrictEqual((await dataStore.getTokenById(t.id))?.allowedOrigins, ["203.0.113.7", "app2.daywalker.dev"]);
    });

    it("doesn't duplicate a domain an existing wildcard already covers", async () => {
      const t = await ownToken(["*.daywalker.dev"]);
      setSigningKeysForTests({ "app3.daywalker.dev": { keys: [generateSigningKey().publicJwk] } });
      const body = await (await call(t.id, { domain: "app3.daywalker.dev", action: "connect" })).json();
      assert.strictEqual(body.added, false);
      assert.deepStrictEqual(body.allowlist, ["*.daywalker.dev"]);
    });

    it("refuses to connect before keys are published unless forced", async () => {
      const t = await ownToken([]);
      setSigningKeysForTests({});
      const early = await call(t.id, { domain: "app4.daywalker.dev", action: "connect" });
      assert.strictEqual(early.status, 409);
      assert.match((await early.json()).message, /isn't publishing a signing key yet/);
      const forced = await call(t.id, { domain: "app4.daywalker.dev", action: "connect", force: true });
      assert.strictEqual(forced.status, 200);
      assert.deepStrictEqual((await dataStore.getTokenById(t.id))?.allowedOrigins, ["app4.daywalker.dev"]);
    });

    it("only lets the owner (or an admin) connect, and rejects non-domains", async () => {
      const t = await ownToken([]);
      const other = await createTestSession("USER");
      assert.strictEqual((await call(t.id, { domain: "x.daywalker.dev" }, other.token)).status, 404);
      for (const domain of ["*.daywalker.dev", "203.0.113.7", "not a host", 42]) {
        assert.strictEqual((await call(t.id, { domain })).status, 400, String(domain));
      }
    });
  });
});
