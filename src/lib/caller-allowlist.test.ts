import { describe, it, afterEach } from "node:test";
import assert from "node:assert";
import {
  parseAllowlistEntry,
  normalizeAllowlist,
  isCallerAllowed,
  resolveTrustedClientIp,
  claimedHostsFrom,
  setDnsOverridesForTests,
} from "./caller-allowlist";

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, vars);
  for (const [k, v] of Object.entries(vars)) if (v === undefined) delete process.env[k];
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const req = (headers: Record<string, string>) => new Request("http://localhost/x", { headers });

describe("caller allowlist: parsing", () => {
  it("classifies IPs, CIDR ranges, domains, and *", () => {
    assert.deepStrictEqual(parseAllowlistEntry("203.0.113.7"), { kind: "ip", address: "203.0.113.7", family: "ipv4" });
    assert.deepStrictEqual(parseAllowlistEntry("[2001:DB8::1]:443"), { kind: "ip", address: "2001:db8::1", family: "ipv6" });
    assert.deepStrictEqual(parseAllowlistEntry("::ffff:10.0.0.1"), { kind: "ip", address: "10.0.0.1", family: "ipv4" });
    assert.deepStrictEqual(parseAllowlistEntry("10.0.0.0/8"), { kind: "cidr", network: "10.0.0.0", prefix: 8, family: "ipv4" });
    assert.deepStrictEqual(parseAllowlistEntry("https://API.Example.com:8443/v1?q=1"), { kind: "domain", host: "api.example.com" });
    assert.deepStrictEqual(parseAllowlistEntry("*"), { kind: "any" });
    assert.deepStrictEqual(parseAllowlistEntry("https://*.Daywalker.dev"), { kind: "wildcard", suffix: "daywalker.dev" });
  });

  it("rejects entries that can't be verified against an IP", () => {
    for (const bad of ["*.com", "*.", "10.0.0.0/33", "2001:db8::/129", "exa mple.com", "-bad-.com", ""]) {
      assert.strictEqual(parseAllowlistEntry(bad).kind, "invalid", bad);
    }
  });

  it("normalizes, dedupes, and reports every problem", () => {
    assert.deepStrictEqual(normalizeAllowlist("https://a.com, a.com\n10.0.0.1 ,"), { ok: true, entries: ["a.com", "10.0.0.1"] });
    assert.deepStrictEqual(normalizeAllowlist(undefined), { ok: true, entries: [] });
    assert.deepStrictEqual(normalizeAllowlist(["*.A.com"]), { ok: true, entries: ["*.a.com"] });
    const bad = normalizeAllowlist(["*.com", "nope nope"]);
    assert.strictEqual(bad.ok, false);
    assert.match((bad as { message: string }).message, /\*\.com.*nope nope/);
  });
});

describe("caller allowlist: matching", () => {
  afterEach(() => setDnsOverridesForTests(null));

  it("allows everyone when empty or '*'", async () => {
    assert.strictEqual((await isCallerAllowed(null, [])).allowed, true);
    assert.strictEqual((await isCallerAllowed(null, ["*"])).allowed, true);
  });

  it("matches exact IPs and CIDR ranges by family", async () => {
    const list = ["192.0.2.5", "198.51.100.0/24", "2001:db8::/32"];
    assert.deepStrictEqual(await isCallerAllowed("192.0.2.5", list), { allowed: true, matched: "192.0.2.5", via: "ip" });
    assert.deepStrictEqual(await isCallerAllowed("198.51.100.250", list), { allowed: true, matched: "198.51.100.0/24", via: "cidr" });
    assert.deepStrictEqual(await isCallerAllowed("2001:DB8:abcd::9", list), { allowed: true, matched: "2001:db8::/32", via: "cidr" });
    assert.strictEqual((await isCallerAllowed("198.51.101.1", list)).allowed, false);
    assert.strictEqual((await isCallerAllowed("2001:db9::1", list)).allowed, false);
  });

  it("matches a domain only when it resolves to the connecting IP", async () => {
    setDnsOverridesForTests({ "api.example.com": ["203.0.113.7", "2001:db8::7"] });
    assert.deepStrictEqual(await isCallerAllowed("203.0.113.7", ["api.example.com"]), {
      allowed: true,
      matched: "api.example.com",
      verifiedHost: "api.example.com",
      via: "dns",
    });
    assert.strictEqual((await isCallerAllowed("2001:db8::7", ["api.example.com"])).allowed, true);
    assert.strictEqual((await isCallerAllowed("203.0.113.8", ["api.example.com"])).allowed, false);
    assert.strictEqual((await isCallerAllowed("203.0.113.7", ["unresolvable.example.com"])).allowed, false);
  });

  it("fails closed without a verifiable IP", async () => {
    setDnsOverridesForTests({ "blah.daywalker.dev": ["203.0.113.7"] });
    assert.strictEqual((await isCallerAllowed(null, ["203.0.113.7"])).allowed, false);
    assert.strictEqual((await isCallerAllowed("not-an-ip", ["203.0.113.7"])).allowed, false);
    assert.strictEqual((await isCallerAllowed(null, ["*.daywalker.dev"], { claimedHosts: ["blah.daywalker.dev"] })).allowed, false);
  });

  it("accepts a claimed hostname only when DNS points it at the connecting IP", async () => {
    setDnsOverridesForTests({ "blah.daywalker.dev": ["203.0.113.7", "203.0.113.8"] });
    const list = ["*.daywalker.dev"];
    assert.deepStrictEqual(await isCallerAllowed("203.0.113.8", list, { claimedHosts: ["blah.daywalker.dev"] }), {
      allowed: true,
      matched: "*.daywalker.dev",
      verifiedHost: "blah.daywalker.dev",
      via: "dns",
    });
    // Same claim from a machine the hostname doesn't point to
    assert.strictEqual((await isCallerAllowed("198.51.100.1", list, { claimedHosts: ["blah.daywalker.dev"] })).allowed, false);
    // Wildcards need a verified hostname; they match subdomains, not the apex
    assert.strictEqual((await isCallerAllowed("203.0.113.7", list)).allowed, false);
    setDnsOverridesForTests({ "daywalker.dev": ["203.0.113.7"] });
    assert.strictEqual((await isCallerAllowed("203.0.113.7", list, { claimedHosts: ["daywalker.dev"] })).allowed, false);
    // Exact domain entries work through a verified claim too
    assert.strictEqual((await isCallerAllowed("203.0.113.7", ["daywalker.dev"], { claimedHosts: ["daywalker.dev"] })).allowed, true);
  });

  it("never matches IP entries against other addresses a claimed hostname resolves to", async () => {
    // An attacker publishes DNS for their own domain listing their IP and an allowlisted one
    setDnsOverridesForTests({ "evil.example": ["198.51.100.66", "203.0.113.7"] });
    const res = await isCallerAllowed("198.51.100.66", ["203.0.113.7", "203.0.113.0/30"], { claimedHosts: ["evil.example"] });
    assert.strictEqual(res.allowed, false);
  });

  it("extracts claimed hostnames from Origin, Referer, and X-Caller-Origin only", () => {
    const hosts = claimedHostsFrom(
      req({
        origin: "https://Blah.Daywalker.dev",
        referer: "https://blah.daywalker.dev/page?x=1",
        "x-caller-origin": "api.daywalker.dev",
        "x-forwarded-host": "auth.daywalker.dev",
      })
    );
    assert.deepStrictEqual(hosts, ["blah.daywalker.dev", "api.daywalker.dev"]);
    assert.deepStrictEqual(claimedHostsFrom(req({ origin: "null", referer: "http://203.0.113.7/" })), []);
  });
});

describe("caller allowlist: trusted client IP", () => {
  it("uses only the configured edge header when set", () => {
    withEnv({ CLIENT_IP_HEADER: "do-connecting-ip", TRUST_PROXY_HOPS: undefined }, () => {
      assert.strictEqual(resolveTrustedClientIp(req({ "do-connecting-ip": "203.0.113.7" })), "203.0.113.7");
      // Missing edge header: no fallback to caller-controlled headers
      assert.strictEqual(resolveTrustedClientIp(req({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.7" })), null);
      assert.strictEqual(resolveTrustedClientIp(req({ "do-connecting-ip": "garbage" })), null);
    });
  });

  it("otherwise takes the proxy-appended X-Forwarded-For hop, never X-Real-IP", () => {
    withEnv({ CLIENT_IP_HEADER: undefined, TRUST_PROXY_HOPS: "1" }, () => {
      assert.strictEqual(resolveTrustedClientIp(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" })), "203.0.113.7");
      assert.strictEqual(resolveTrustedClientIp(req({ "x-real-ip": "203.0.113.7" })), null);
    });
    withEnv({ CLIENT_IP_HEADER: undefined, TRUST_PROXY_HOPS: "0" }, () => {
      assert.strictEqual(resolveTrustedClientIp(req({ "x-forwarded-for": "203.0.113.7" })), null);
    });
  });
});
