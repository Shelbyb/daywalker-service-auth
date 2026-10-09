import { describe, it, before } from "node:test";
import assert from "node:assert";
import { dataStore } from "@/lib/data-store";
import { generateApiToken } from "@/lib/token";
import { createTestSession } from "./helpers";
import { PATCH as updateTokenRoute, GET as getTokenRoute } from "@/app/api/v1/tokens/[id]/route";
import { POST as validateRoute } from "@/app/api/v1/tokens/validate/route";
import { setDnsOverridesForTests } from "@/lib/caller-allowlist";
import { setSigningKeysForTests } from "@/lib/signing-keys";
import { makeSigningKey, signedRequest } from "./signing";

/** Validate as if connecting from `ip` (our proxy reports it as the last X-Forwarded-For hop). */
function validateFrom(
  ip: string | null,
  rawToken: string,
  serviceSlug: string,
  extra: { headers?: Record<string, string>; body?: Record<string, unknown> } = {}
) {
  return validateRoute(
    new Request("http://localhost:3000/api/v1/tokens/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(ip ? { "X-Forwarded-For": ip } : {}), ...extra.headers },
      body: JSON.stringify({ token: rawToken, serviceSlug, ...extra.body }),
    })
  );
}

describe("Token Whitelist & Attribute Editing (/tokens)", () => {
  let userSession: { user: any; token: string };
  let otherUserSession: { user: any; token: string };
  let adminSession: { user: any; token: string };
  let testService: any;

  before(async () => {
    userSession = await createTestSession("USER");
    otherUserSession = await createTestSession("USER");
    adminSession = await createTestSession("ADMIN");

    testService = await dataStore.createService({
      name: "Token Whitelist Test Service",
      slug: `whitelist-svc-${Date.now()}`,
      rateLimitPerMinute: 60,
      rateLimitPerHour: 1000,
    });
  });

  it("should update token allowed origins via dataStore.updateToken", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "Initial Token Name",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://original.com"],
    });

    assert.deepStrictEqual(token.allowedOrigins, ["https://original.com"]);

    const updated = await dataStore.updateToken(token.id, {
      name: "Updated Token Name",
      allowedOrigins: ["https://newapp.com", "192.168.1.100", "*.example.com"],
    });

    assert.ok(updated);
    assert.strictEqual(updated?.name, "Updated Token Name");
    assert.deepStrictEqual(updated?.allowedOrigins, [
      "https://newapp.com",
      "192.168.1.100",
      "*.example.com",
    ]);

    // Verify persisted lookup
    const lookup = await dataStore.getTokenById(token.id);
    assert.strictEqual(lookup?.name, "Updated Token Name");
    assert.deepStrictEqual(lookup?.allowedOrigins, [
      "https://newapp.com",
      "192.168.1.100",
      "*.example.com",
    ]);
  });

  it("should allow a user to update their own token whitelist via PATCH /api/v1/tokens/[id]", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "User Whitelist Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://initial-origin.com"],
    });

    const patchReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userSession.token}`,
      },
      body: JSON.stringify({
        name: "Renamed User Token",
        allowedOrigins: ["https://dashboard.company.com/app", "10.0.0.1", "10.1.0.0/16", "2001:DB8::/32"],
      }),
    });

    const patchRes = await updateTokenRoute(patchReq, {
      params: Promise.resolve({ id: token.id }),
    });

    assert.strictEqual(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.strictEqual(patchBody.success, true);
    assert.strictEqual(patchBody.token.name, "Renamed User Token");
    // Stored in canonical form: domains lose scheme/path, IPv6 is lowercased
    assert.deepStrictEqual(patchBody.token.allowedOrigins, [
      "dashboard.company.com",
      "10.0.0.1",
      "10.1.0.0/16",
      "2001:db8::/32",
    ]);

    // Entries that can't be verified against a connecting IP are refused
    for (const bad of ["*.com", "not a host!", "10.0.0.0/33"]) {
      const res = await updateTokenRoute(
        new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${userSession.token}` },
          body: JSON.stringify({ allowedOrigins: [bad] }),
        }),
        { params: Promise.resolve({ id: token.id }) }
      );
      assert.strictEqual(res.status, 400, bad);
    }
  });

  it("should enforce the updated allowlist against the connecting IP", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "Enforcement Test Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["203.0.113.10"],
    });

    // 1. Exact IP: the listed address works, a neighbour doesn't
    assert.strictEqual((await validateFrom("203.0.113.10", rawToken, testService.slug)).status, 200);
    assert.strictEqual((await validateFrom("203.0.113.11", rawToken, testService.slug)).status, 403);

    // 2. Switch to a CIDR range
    const patchRes = await updateTokenRoute(
      new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userSession.token}` },
        body: JSON.stringify({ allowedOrigins: ["198.51.100.0/24"] }),
      }),
      { params: Promise.resolve({ id: token.id }) }
    );
    assert.strictEqual(patchRes.status, 200);

    // 3. Inside the range succeeds (IPv4-mapped IPv6 counts as IPv4); the old IP no longer does
    assert.strictEqual((await validateFrom("198.51.100.77", rawToken, testService.slug)).status, 200);
    assert.strictEqual((await validateFrom("::ffff:198.51.100.8", rawToken, testService.slug)).status, 200);
    assert.strictEqual((await validateFrom("203.0.113.10", rawToken, testService.slug)).status, 403);

    // 4. Clearing the allowlist allows any caller
    const clearRes = await updateTokenRoute(
      new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userSession.token}` },
        body: JSON.stringify({ allowedOrigins: [] }),
      }),
      { params: Promise.resolve({ id: token.id }) }
    );
    assert.strictEqual(clearRes.status, 200);
    assert.strictEqual((await validateFrom("192.0.2.200", rawToken, testService.slug)).status, 200);
  });

  it("should prevent unauthorized users from updating tokens they do not own", async () => {
    const { tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "Owner Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
    });

    const unauthorizedReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${otherUserSession.token}`,
      },
      body: JSON.stringify({
        name: "Malicious Rename",
        allowedOrigins: ["https://evil.com"],
      }),
    });

    const unauthorizedRes = await updateTokenRoute(unauthorizedReq, {
      params: Promise.resolve({ id: token.id }),
    });

    assert.strictEqual(unauthorizedRes.status, 403);
  });

  it("should allow administrators to update any user's token", async () => {
    const { tokenHash, keyPrefix } = generateApiToken();
    const token = await dataStore.createToken({
      name: "User Token For Admin Edit",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["https://original.user.com"],
    });

    const adminReq = new Request(`http://localhost:3000/api/v1/tokens/${token.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminSession.token}`,
      },
      body: JSON.stringify({
        name: "Admin Updated Token",
        allowedOrigins: ["https://admin-allowed.com"],
      }),
    });

    const adminRes = await updateTokenRoute(adminReq, {
      params: Promise.resolve({ id: token.id }),
    });

    assert.strictEqual(adminRes.status, 200);
    const body = await adminRes.json();
    assert.strictEqual(body.token.name, "Admin Updated Token");
    assert.deepStrictEqual(body.token.allowedOrigins, ["admin-allowed.com"]);
  });

  it("only trusts a claimed hostname when DNS ties it to the connecting IP", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    await dataStore.createToken({
      name: "Server-to-Server Backend Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["work.daywalker.dev", "gigpulse.daywalker.dev"],
    });
    setDnsOverridesForTests({
      "work.daywalker.dev": ["68.183.100.87"],
      "gigpulse.daywalker.dev": ["2604:a880:400:d1::1"],
    });

    try {
      const attacker = "45.33.32.156";

      // 1. Claiming an allowed domain through any header or body key gets nowhere
      const forgedHeaders: Record<string, string>[] = [
        { Origin: "https://work.daywalker.dev" },
        { Referer: "https://work.daywalker.dev/page" },
        { "X-Caller-Origin": "https://work.daywalker.dev" },
        { "X-Origin": "work.daywalker.dev" },
        { "X-Forwarded-Host": "work.daywalker.dev" },
        { "X-Real-IP": "68.183.100.87" },
      ];
      for (const headers of forgedHeaders) {
        const res = await validateFrom(attacker, rawToken, testService.slug, { headers });
        assert.strictEqual(res.status, 403, JSON.stringify(headers));
      }
      for (const key of ["origin", "callerOrigin", "domain", "host", "ip"]) {
        const res = await validateFrom(attacker, rawToken, testService.slug, { body: { [key]: "work.daywalker.dev" } });
        assert.strictEqual(res.status, 403, `body "${key}"`);
      }

      // 2. Spoofing an earlier X-Forwarded-For hop doesn't help: only the hop our proxy added counts
      const spoofedHop = await validateFrom(`68.183.100.87, ${attacker}`, rawToken, testService.slug);
      assert.strictEqual(spoofedHop.status, 403);

      // 3. Connecting from an IP the domain resolves to succeeds (IPv4 and IPv6)
      assert.strictEqual((await validateFrom("68.183.100.87", rawToken, testService.slug)).status, 200);
      assert.strictEqual((await validateFrom("2604:A880:400:D1::1", rawToken, testService.slug)).status, 200);

      // 4. Rejections name the IP that was checked
      const rejected = await validateFrom(attacker, rawToken, testService.slug);
      const body = await rejected.json();
      assert.strictEqual(body.valid, false);
      assert.ok(body.message.includes(attacker));

      // 5. A server naming itself is accepted once DNS confirms the name points at its IP
      const named = await validateFrom("68.183.100.87", rawToken, testService.slug, {
        headers: { "X-Caller-Origin": "work.daywalker.dev" },
      });
      assert.strictEqual(named.status, 200);

      // 6. No verifiable connecting IP at all: an allowlisted token is refused
      const noIp = await validateFrom(null, rawToken, testService.slug, { headers: { Origin: "https://work.daywalker.dev" } });
      assert.strictEqual(noIp.status, 403);
    } finally {
      setDnsOverridesForTests(null);
    }
  });

  it("verifies blah.daywalker.dev by DNS against a wildcard allowlist", async () => {
    const { rawToken, tokenHash, keyPrefix } = generateApiToken();
    await dataStore.createToken({
      name: "Wildcard Token",
      keyPrefix,
      tokenHash,
      userId: userSession.user.id,
      serviceId: testService.id,
      allowedOrigins: ["*.daywalker.dev"],
    });
    setDnsOverridesForTests({ "blah.daywalker.dev": ["159.203.10.20"] });
    try {
      const fromBlah = { headers: { Origin: "https://blah.daywalker.dev" } };
      // Request really comes from blah.daywalker.dev's IP
      assert.strictEqual((await validateFrom("159.203.10.20", rawToken, testService.slug, fromBlah)).status, 200);
      // Same Origin header sent from somewhere else
      const forged = await validateFrom("45.33.32.156", rawToken, testService.slug, fromBlah);
      assert.strictEqual(forged.status, 403);
      assert.match((await forged.json()).message, /blah\.daywalker\.dev.*45\.33\.32\.156/);
      // A host outside the wildcard, even with correct DNS
      setDnsOverridesForTests({ "blah.daywalker.com": ["159.203.10.20"] });
      const outside = await validateFrom("159.203.10.20", rawToken, testService.slug, {
        headers: { Origin: "https://blah.daywalker.com" },
      });
      assert.strictEqual(outside.status, 403);
    } finally {
      setDnsOverridesForTests(null);
    }
  });

  it("accepts a domain-signed request from a caller hosted anywhere (sonalyze on App Platform)", async () => {
    const sonalyze = makeSigningKey("key-sonalyze");
    const attacker = makeSigningKey("key-evil");
    setSigningKeysForTests({
      "key-sonalyze": { domain: "sonalyze.daywalker.dev", jwk: sonalyze.jwk },
      "key-evil": { domain: "evil.example", jwk: attacker.jwk },
    });
    // DNS points at the CDN, not at App Platform's egress IP, so DNS alone can't verify it
    setDnsOverridesForTests({ "sonalyze.daywalker.dev": ["172.66.0.96", "162.159.140.98"] });

    const make = async (allowedOrigins: string[]) => {
      const { rawToken, tokenHash, keyPrefix } = generateApiToken();
      await dataStore.createToken({
        name: "Signed Caller Token",
        keyPrefix,
        tokenHash,
        userId: userSession.user.id,
        serviceId: testService.id,
        allowedOrigins,
      });
      return rawToken;
    };
    const body = (rawToken: string) => JSON.stringify({ token: rawToken, serviceSlug: testService.slug });
    const fromAppPlatform = { "X-Forwarded-For": "161.35.49.99" };

    try {
      const exact = await make(["sonalyze.daywalker.dev"]);
      const wildcard = await make(["*.daywalker.dev"]);

      // Unsigned: rejected (the DNS check can't match the egress IP)
      const unsigned = await validateFrom("161.35.49.99", exact, testService.slug, {
        headers: { Origin: "https://sonalyze.daywalker.dev" },
      });
      assert.strictEqual(unsigned.status, 403);

      // No hostname at all (gigpulse): the rejection explains what's missing
      const anonymous = await validateFrom("142.93.14.5", wildcard, testService.slug);
      assert.strictEqual(anonymous.status, 403);
      assert.match((await anonymous.json()).message, /didn't identify its domain: sign it with RFC 9421 Signature headers/);

      // Signed with sonalyze's published key: accepted for the exact and wildcard entries
      for (const rawToken of [exact, wildcard]) {
        const res = await validateRoute(
          signedRequest(sonalyze.privateKey, { kid: "key-sonalyze", bearer: rawToken, body: body(rawToken), headers: fromAppPlatform })
        );
        assert.strictEqual(res.status, 200);
        assert.strictEqual((await res.json()).valid, true);
      }

      // Validly signed, but for a domain that isn't allowlisted
      const otherDomain = await validateRoute(
        signedRequest(attacker.privateKey, { kid: "key-evil", bearer: exact, body: body(exact), headers: fromAppPlatform })
      );
      assert.strictEqual(otherDomain.status, 403);
      assert.match((await otherDomain.json()).message, /'evil\.example' is not on this API token's allowlist/);

      // Claiming sonalyze but signing with a different key, or swapping the signed body
      const forged = await validateRoute(
        signedRequest(attacker.privateKey, { kid: "key-sonalyze", bearer: exact, body: body(exact), headers: fromAppPlatform })
      );
      assert.strictEqual(forged.status, 401);
      assert.strictEqual((await forged.json()).error, "INVALID_SIGNATURE");
      const swapped = await validateRoute(
        signedRequest(sonalyze.privateKey, {
          kid: "key-sonalyze",
          bearer: wildcard,
          body: body(wildcard),
          tamper: { body: body(exact) },
          headers: fromAppPlatform,
        })
      );
      assert.strictEqual(swapped.status, 401);
      assert.strictEqual((await swapped.json()).error, "INVALID_SIGNATURE");

      // A Content-Digest that doesn't match the body is rejected before the signature
      const badDigest = await validateRoute(
        signedRequest(sonalyze.privateKey, {
          kid: "key-sonalyze",
          bearer: exact,
          body: body(exact),
          headers: { ...fromAppPlatform, "Content-Digest": "sha-256=:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=:" },
        })
      );
      assert.strictEqual(badDigest.status, 400);
      assert.strictEqual((await badDigest.json()).error, "DIGEST_MISMATCH");

      // Tokens without an allowlist still accept everyone, signed or not
      const open = await make([]);
      const openRes = await validateRoute(
        signedRequest(attacker.privateKey, { kid: "key-evil", bearer: open, body: body(open), headers: fromAppPlatform })
      );
      assert.strictEqual(openRes.status, 200);
    } finally {
      setSigningKeysForTests(null);
      setDnsOverridesForTests(null);
    }
  });
});
