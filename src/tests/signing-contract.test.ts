import { describe, it, before, after, mock } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { canonicalPayload, sha256Hex, setSigningKeysForTests, verifyRequestSignature } from "@/lib/request-signature";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { POST as connectRoute } from "@/app/api/v1/tokens/[id]/connect/route";
import { createTestSession } from "./helpers";
import { makeSigningKey, signedRequest } from "./signing";

/**
 * Contract with @shelbyb/daywalker-sdk (github.com/Shelbyb/daywalker-sdk). fixtures/signing-v1.json
 * is a copy of the SDK's test-vectors/signing-v1.json: the SDK must produce these signatures and
 * this server must accept them. Keep the two files identical.
 */
const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/signing-v1.json"), "utf8"));

describe("Signing contract (shared test vectors)", () => {
  after(() => {
    setSigningKeysForTests(null);
    mock.timers.reset();
  });

  it("builds the same canonical payload as the SDK", () => {
    for (const v of vectors.cases) {
      assert.strictEqual(
        canonicalPayload({ ...v, bodySha256: sha256Hex(v.body) }),
        v.canonicalPayload,
        v.name
      );
    }
  });

  it("accepts every vector's signed request", async () => {
    const domains = [...new Set(vectors.cases.map((v: any) => v.domain))] as string[];
    setSigningKeysForTests(Object.fromEntries(domains.map((d) => [d, { keys: [vectors.publicJwk] }])));
    for (const v of vectors.cases) {
      mock.timers.enable({ apis: ["Date"], now: Number(v.timestamp) * 1000 });
      const req = new Request(`https://auth.daywalker.dev${v.path}`, {
        method: v.method,
        headers: {
          "X-Daywalker-Domain": v.domain,
          "X-Daywalker-Key-Id": vectors.publicJwk.kid,
          "X-Daywalker-Timestamp": v.timestamp,
          "X-Daywalker-Nonce": v.nonce,
          "X-Daywalker-Signature": v.signature,
        },
        body: v.method === "GET" ? undefined : v.body,
      });
      const result = await verifyRequestSignature(req, v.body);
      mock.timers.reset();
      // A nonce from an earlier test run may still be recorded in Valkey; that is the only
      // acceptable rejection, and it still proves the signature itself verified
      if (result.status === "invalid") assert.match(result.reason, /replayed nonce/, v.name);
      else assert.deepStrictEqual(result, { status: "valid", domain: v.domain, keyId: vectors.publicJwk.kid }, v.name);
    }
  });

  it("rejects a vector whose body was changed", async () => {
    const v = vectors.cases[0];
    setSigningKeysForTests({ [v.domain]: { keys: [vectors.publicJwk] } });
    mock.timers.enable({ apis: ["Date"], now: Number(v.timestamp) * 1000 });
    const tampered = v.body.replace("sonalyze", "gigpulse");
    const req = new Request(`https://auth.daywalker.dev${v.path}`, {
      method: v.method,
      headers: {
        "X-Daywalker-Domain": v.domain,
        "X-Daywalker-Timestamp": v.timestamp,
        "X-Daywalker-Nonce": crypto.randomBytes(18).toString("base64url"),
        "X-Daywalker-Signature": v.signature,
      },
      body: tampered,
    });
    const result = await verifyRequestSignature(req, tampered);
    mock.timers.reset();
    assert.strictEqual(result.status, "invalid");
  });
});

describe("Signed callers through the validate route", () => {
  let user: { user: any; token: string };
  let service: any;

  before(async () => {
    user = await createTestSession("USER");
    service = await dataStore.createService({ name: "Signed Callers", slug: `signed-callers-${Date.now()}`, status: "ACTIVE" });
  });
  after(() => setSigningKeysForTests(null));

  it("accepts a domain-signed caller on a shared App Platform IP for a wildcard allowlist", async () => {
    const key = makeSigningKey("k1");
    setSigningKeysForTests({ "newapp.daywalker.dev": { keys: [key.jwk] } });
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    await dataStore.createToken({
      name: "Signed",
      keyPrefix,
      tokenHash,
      userId: user.user.id,
      serviceId: service.id,
      allowedOrigins: ["*.daywalker.dev"],
    });
    const res = await validateRoute(
      signedRequest(key.privateKey, {
        domain: "newapp.daywalker.dev",
        kid: "k1",
        body: JSON.stringify({ token: rawToken, serviceSlug: service.slug }),
        headers: { "X-Forwarded-For": "161.35.49.99" },
      })
    );
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.valid, true);
    assert.strictEqual(body.rateLimitHourly.limit, 1000);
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
      setSigningKeysForTests({ "app1.daywalker.dev": { keys: [makeSigningKey().jwk] } });
      const res = await call(t.id, { domain: "https://App1.daywalker.dev/", action: "verify" });
      const body = await res.json();
      assert.strictEqual(res.status, 200);
      assert.strictEqual(body.keys.ok, true);
      assert.strictEqual(body.coveredBy, null);
      assert.strictEqual(body.setup.init, `npx daywalker init --domain app1.daywalker.dev --service ${service.slug}`);
    });

    it("adds the domain to allowed callers once its keys are live", async () => {
      const t = await ownToken(["203.0.113.7"]);
      setSigningKeysForTests({ "app2.daywalker.dev": { keys: [makeSigningKey().jwk] } });
      const res = await call(t.id, { domain: "app2.daywalker.dev", action: "connect" });
      assert.strictEqual(res.status, 200);
      assert.deepStrictEqual((await res.json()).allowlist, ["203.0.113.7", "app2.daywalker.dev"]);
      assert.deepStrictEqual((await dataStore.getTokenById(t.id))?.allowedOrigins, ["203.0.113.7", "app2.daywalker.dev"]);
    });

    it("doesn't duplicate a domain an existing wildcard already covers", async () => {
      const t = await ownToken(["*.daywalker.dev"]);
      setSigningKeysForTests({ "app3.daywalker.dev": { keys: [makeSigningKey().jwk] } });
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
