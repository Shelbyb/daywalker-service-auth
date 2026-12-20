import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import { resolveClientIp } from "@/lib/auth";
import { resolveTrustedClientIp } from "@/lib/caller-allowlist";
import { idempotencyScope } from "@/lib/idempotency";

const saved = { header: process.env.CLIENT_IP_HEADER, hops: process.env.TRUST_PROXY_HOPS };
beforeEach(() => {
  delete process.env.CLIENT_IP_HEADER;
  delete process.env.TRUST_PROXY_HOPS;
});
afterEach(() => {
  if (saved.header === undefined) delete process.env.CLIENT_IP_HEADER; else process.env.CLIENT_IP_HEADER = saved.header;
  if (saved.hops === undefined) delete process.env.TRUST_PROXY_HOPS; else process.env.TRUST_PROXY_HOPS = saved.hops;
});

const req = (headers: Record<string, string>) => new Request("https://x.test/", { headers });

describe("client IP from X-Forwarded-For", () => {
  it("takes the entry our proxy appended, ignoring what the client prepended", () => {
    const r = req({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" });
    assert.strictEqual(resolveClientIp(r), "203.0.113.7");
    assert.strictEqual(resolveTrustedClientIp(r), "203.0.113.7");
  });

  it("uses the configured edge header when present", () => {
    process.env.CLIENT_IP_HEADER = "cf-connecting-ip";
    const r = req({ "cf-connecting-ip": "198.51.100.4", "x-forwarded-for": "6.6.6.6" });
    assert.strictEqual(resolveClientIp(r), "198.51.100.4");
    assert.strictEqual(resolveTrustedClientIp(r), "198.51.100.4");
  });

  it("returns null from the trusted resolver when nothing is trustworthy", () => {
    assert.strictEqual(resolveTrustedClientIp(req({ "x-forwarded-for": "not-an-ip" })), null);
    assert.strictEqual(resolveTrustedClientIp(req({})), null);
  });
});

describe("idempotency scope", () => {
  it("ignores a spoofed X-Forwarded-For prefix when the proxy entry is fixed", () => {
    const a = idempotencyScope(req({ "x-forwarded-for": "203.0.113.7" }));
    const b = idempotencyScope(req({ "x-forwarded-for": "9.9.9.9, 203.0.113.7" }));
    assert.strictEqual(a, b);
  });

  it("uses a hash of the credential when one is sent", () => {
    const s = idempotencyScope(req({ authorization: "Bearer abc" }));
    assert.match(s, /^[0-9a-f]{64}$/);
  });
});
