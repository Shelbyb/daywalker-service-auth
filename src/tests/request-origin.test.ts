import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import {
  ipInRanges,
  cloudFrontRangesFrom,
  hostMatchesPattern,
  cleanHost,
  verifyEdgeSecret,
  signServiceRequest,
  verifyServiceSignature,
  verifyDomainBinding,
  verifyRequestOrigin,
  setDnsForTests,
  setRangesForTests,
  getCloudFrontRanges,
  type NonceStore,
} from "@/lib/request-origin";

const ENV_KEYS = ["EDGE_SECRET", "EDGE_SECRET_PREVIOUS", "EDGE_SECRET_HEADER", "SERVICE_SECRET", "SERVICE_SECRET_PREVIOUS", "TRUST_PROXY_HOPS", "CLIENT_IP_HEADER"];
const saved: Record<string, string | undefined> = {};
const EDGE = "e".repeat(40);
const EDGE_OLD = "f".repeat(40);
const SVC = "s".repeat(40);

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.EDGE_SECRET = EDGE;
  process.env.SERVICE_SECRET = SVC;
  process.env.TRUST_PROXY_HOPS = "1";
  delete process.env.EDGE_SECRET_PREVIOUS;
  delete process.env.EDGE_SECRET_HEADER;
  delete process.env.SERVICE_SECRET_PREVIOUS;
  delete process.env.CLIENT_IP_HEADER;
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  setDnsForTests(null);
  setRangesForTests(null);
});

const ranges = { ipv4: ["13.32.0.0/15", "99.84.0.0/16"], ipv6: ["2600:9000::/28"] };
const okNonce: NonceStore = async () => true;

describe("IP addresses", () => {
  it("matches IPv4 addresses inside and outside a range", () => {
    assert.strictEqual(ipInRanges("13.33.1.1", ranges), true);
    assert.strictEqual(ipInRanges("13.34.0.1", ranges), false);
  });
  it("matches IPv4-mapped IPv6 and IPv6 ranges", () => {
    assert.strictEqual(ipInRanges("::ffff:99.84.10.2", ranges), true);
    assert.strictEqual(ipInRanges("2600:9000:1::5", ranges), true);
    assert.strictEqual(ipInRanges("2601::5", ranges), false);
  });
  it("never matches malformed addresses", () => {
    assert.strictEqual(ipInRanges("not-an-ip", ranges), false);
    assert.strictEqual(ipInRanges("13.33.1", ranges), false);
  });
  it("keeps only CloudFront services from ip-ranges.json", () => {
    const doc = {
      prefixes: [
        { ip_prefix: "13.32.0.0/15", service: "CLOUDFRONT" },
        { ip_prefix: "54.0.0.0/8", service: "EC2" },
        { ip_prefix: "18.0.0.0/8", service: "CLOUDFRONT_ORIGIN_FACING" },
      ],
      ipv6_prefixes: [{ ipv6_prefix: "2600:9000::/28", service: "CLOUDFRONT" }],
    };
    const r = cloudFrontRangesFrom(doc);
    assert.deepStrictEqual(r.ipv4, ["13.32.0.0/15", "18.0.0.0/8"]);
    assert.deepStrictEqual(r.ipv6, ["2600:9000::/28"]);
  });
  it("caches the published ranges and refuses an empty document", async () => {
    let calls = 0;
    setRangesForTests(async () => {
      calls++;
      return { prefixes: [{ ip_prefix: "13.32.0.0/15", service: "CLOUDFRONT" }] };
    });
    await getCloudFrontRanges(1000);
    await getCloudFrontRanges(2000);
    assert.strictEqual(calls, 1);
    setRangesForTests(async () => ({ prefixes: [] }));
    await assert.rejects(getCloudFrontRanges(10_000_000_000));
  });
});

describe("host names", () => {
  it("matches an exact host, ignoring case, port and trailing dot", () => {
    assert.strictEqual(hostMatchesPattern("Auth.Daywalker.dev:443", "auth.daywalker.dev"), true);
    assert.strictEqual(hostMatchesPattern("auth.daywalker.dev.", "auth.daywalker.dev"), true);
    assert.strictEqual(hostMatchesPattern("evil.auth.daywalker.dev", "auth.daywalker.dev"), false);
  });
  it("matches exactly one label for a wildcard", () => {
    assert.strictEqual(hostMatchesPattern("shop-1.daywalker.host", "*.daywalker.host"), true);
    assert.strictEqual(hostMatchesPattern("daywalker.host", "*.daywalker.host"), false);
    assert.strictEqual(hostMatchesPattern("a.b.daywalker.host", "*.daywalker.host"), false);
    assert.strictEqual(hostMatchesPattern("daywalker.host.evil.com", "*.daywalker.host"), false);
    assert.strictEqual(hostMatchesPattern("xdaywalker.host", "*.daywalker.host"), false);
  });
  it("rejects bad patterns and bad hosts", () => {
    assert.strictEqual(hostMatchesPattern("anything.com", "*"), false);
    assert.strictEqual(hostMatchesPattern("a.example.com", "a.*.example.com"), false);
    assert.strictEqual(hostMatchesPattern("ax.example.com", "*x.example.com"), false);
    assert.strictEqual(cleanHost("[::1]:80"), null);
    assert.strictEqual(cleanHost("bad host"), null);
    assert.strictEqual(cleanHost("a..b"), null);
  });
});

describe("edge secret", () => {
  it("accepts the current value and the previous value during rotation", () => {
    assert.strictEqual(verifyEdgeSecret(new Request("https://x/", { headers: { "x-daywalker-edge": EDGE } })), true);
    process.env.EDGE_SECRET = EDGE;
    process.env.EDGE_SECRET_PREVIOUS = EDGE_OLD;
    assert.strictEqual(verifyEdgeSecret(new Request("https://x/", { headers: { "x-daywalker-edge": EDGE_OLD } })), true);
  });
  it("refuses a wrong, missing, or too-short secret", () => {
    assert.strictEqual(verifyEdgeSecret(new Request("https://x/", { headers: { "x-daywalker-edge": "wrong" } })), false);
    assert.strictEqual(verifyEdgeSecret(new Request("https://x/")), false);
    process.env.EDGE_SECRET = "short";
    assert.strictEqual(verifyEdgeSecret(new Request("https://x/", { headers: { "x-daywalker-edge": "short" } })), false);
  });
});

describe("service signature", () => {
  const url = "https://auth.daywalker.dev/api/v1/tokens/validate?x=1";
  const body = JSON.stringify({ token: "abc" });
  const make = (now: number, nonce?: string, u = url, b = body) =>
    new Request(u, {
      method: "POST",
      headers: { "x-daywalker-service": signServiceRequest(SVC, { method: "POST", url: u, body: b, now: now * 1000, nonce }) },
      body: b,
    });

  it("accepts a fresh, correctly signed request once", async () => {
    const now = 1_800_000_000;
    const req = make(now, "nonce-abcdef12");
    assert.deepStrictEqual(await verifyServiceSignature(req, body, { now: now * 1000, nonceStore: okNonce }), { ok: true });
  });
  it("refuses a replayed nonce", async () => {
    const now = 1_800_000_000;
    const seen = new Set<string>();
    const store: NonceStore = async (n) => !seen.has(n) && (seen.add(n), true);
    assert.strictEqual((await verifyServiceSignature(make(now, "nonce-replay01"), body, { now: now * 1000, nonceStore: store })).ok, true);
    const again = await verifyServiceSignature(make(now, "nonce-replay01"), body, { now: now * 1000, nonceStore: store });
    assert.deepStrictEqual(again, { ok: false, reason: "replay" });
  });
  it("refuses a changed path, changed body, expired time, or unknown secret", async () => {
    const now = 1_800_000_000;
    const tamperedPath = new Request("https://auth.daywalker.dev/api/v1/admin/x", {
      method: "POST",
      headers: { "x-daywalker-service": signServiceRequest(SVC, { method: "POST", url, body, now: now * 1000, nonce: "nonce-path0001" }) },
      body,
    });
    assert.strictEqual((await verifyServiceSignature(tamperedPath, body, { now: now * 1000, nonceStore: okNonce })).ok, false);
    assert.strictEqual((await verifyServiceSignature(make(now, "nonce-body0001"), '{"token":"x"}', { now: now * 1000, nonceStore: okNonce })).ok, false);
    assert.deepStrictEqual(await verifyServiceSignature(make(now, "nonce-old00001"), body, { now: (now + 3600) * 1000, nonceStore: okNonce }), { ok: false, reason: "expired" });
    process.env.SERVICE_SECRET = "z".repeat(40);
    assert.strictEqual((await verifyServiceSignature(make(now, "nonce-key00001"), body, { now: now * 1000, nonceStore: okNonce })).ok, false);
  });
  it("fails closed when the nonce store is unavailable", async () => {
    const now = 1_800_000_000;
    const down: NonceStore = async () => {
      throw new Error("valkey down");
    };
    assert.deepStrictEqual(await verifyServiceSignature(make(now, "nonce-down0001"), body, { now: now * 1000, nonceStore: down }), {
      ok: false,
      reason: "nonce-store-unavailable",
    });
  });
});

describe("custom domain binding", () => {
  it("passes when the customer domain is a CNAME to our distribution", async () => {
    setDnsForTests({ resolveCname: async () => ["d111abc.cloudfront.net."] });
    const r = await verifyDomainBinding("shop.example.com", "d111abc.cloudfront.net");
    assert.deepStrictEqual(r, { ok: true, target: "d111abc.cloudfront.net" });
  });
  it("fails for another target, no record, or a lookup error", async () => {
    setDnsForTests({ resolveCname: async () => ["attacker.example.net"] });
    assert.strictEqual((await verifyDomainBinding("shop.example.com", "d111abc.cloudfront.net")).ok, false);
    setDnsForTests({ resolveCname: async () => [] });
    assert.strictEqual((await verifyDomainBinding("shop.example.com", "d111abc.cloudfront.net")).ok, false);
    setDnsForTests({
      resolveCname: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    assert.strictEqual((await verifyDomainBinding("shop.example.com", "d111abc.cloudfront.net")).ok, false);
  });
});

describe("combined origin check", () => {
  it("passes only when every requested check passes, and reports each one", async () => {
    setRangesForTests(async () => ({ prefixes: [{ ip_prefix: "13.32.0.0/15", service: "CLOUDFRONT" }] }));
    const req = new Request("https://auth.daywalker.dev/api/v1/health", {
      headers: { host: "auth.daywalker.dev", "x-daywalker-edge": EDGE, "x-forwarded-for": "6.6.6.6, 13.33.7.7" },
    });
    const report = await verifyRequestOrigin(req, {
      hosts: ["auth.daywalker.dev"],
      requireEdgeSecret: true,
      requireCloudFrontPeer: true,
    });
    assert.deepStrictEqual(report, {
      ok: true,
      checks: { edgeSecret: "pass", cloudFrontPeer: "pass", host: "pass", domainBinding: "skipped", serviceSignature: "skipped" },
      failures: [],
    });
  });

  it("fails when the peer is not CloudFront, even if the header and host look right", async () => {
    setRangesForTests(async () => ({ prefixes: [{ ip_prefix: "13.32.0.0/15", service: "CLOUDFRONT" }] }));
    const req = new Request("https://auth.daywalker.dev/", {
      headers: { host: "auth.daywalker.dev", "x-daywalker-edge": EDGE, "x-forwarded-for": "13.33.7.7, 203.0.113.9" },
    });
    const report = await verifyRequestOrigin(req, { hosts: ["auth.daywalker.dev"], requireEdgeSecret: true, requireCloudFrontPeer: true });
    assert.strictEqual(report.ok, false);
    assert.strictEqual(report.checks.cloudFrontPeer, "fail");
  });

  it("ignores the client's own X-Forwarded-For prefix when choosing the peer", async () => {
    setRangesForTests(async () => ({ prefixes: [{ ip_prefix: "13.32.0.0/15", service: "CLOUDFRONT" }] }));
    const req = new Request("https://x/", { headers: { "x-forwarded-for": "13.33.7.7, 203.0.113.9" } });
    const report = await verifyRequestOrigin(req, { requireCloudFrontPeer: true });
    assert.strictEqual(report.checks.cloudFrontPeer, "fail");
  });

  it("rejects a spoofed host for a wildcard tenant", async () => {
    const req = new Request("https://x/", { headers: { host: "evil.com" } });
    const report = await verifyRequestOrigin(req, { hosts: ["*.daywalker.host"] });
    assert.strictEqual(report.checks.host, "fail");
    assert.strictEqual(report.ok, false);
  });
});

describe("ranges fetch back-off", () => {
  it("does not retry an unreachable AWS endpoint for several minutes", async () => {
    let calls = 0;
    setRangesForTests(async () => {
      calls++;
      throw new Error("offline");
    });
    await assert.rejects(getCloudFrontRanges(1_000_000));
    await assert.rejects(getCloudFrontRanges(1_000_000 + 60_000));
    assert.strictEqual(calls, 1);
    await assert.rejects(getCloudFrontRanges(1_000_000 + 6 * 60_000));
    assert.strictEqual(calls, 2, "after the back-off window, AWS is tried again");
  });
});

