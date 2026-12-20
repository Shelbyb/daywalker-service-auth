import crypto from "node:crypto";
import net from "node:net";
import dns from "node:dns/promises";
import { getClientIpConfig } from "@/lib/env";

/**
 * Verifies where a request says it came from. Each check is independent and reports its own result,
 * so a caller can require any combination:
 *
 *  - Edge secret: CloudFront adds a random header (EDGE_SECRET) and the ALB and app both require it.
 *  - Peer is CloudFront: the connecting address our load balancer recorded is in AWS's published
 *    CloudFront ranges (ip-ranges.json, services CLOUDFRONT and CLOUDFRONT_ORIGIN_FACING).
 *  - Host: the Host header matches an exact host or a single-label wildcard (*.daywalker.host).
 *  - Custom domain binding: the customer's domain is a CNAME to our CloudFront distribution.
 *  - Service signature: a caller on our side signs method, path, time, nonce and body with
 *    SERVICE_SECRET. Timestamps must be within 5 minutes and each nonce can be used once.
 *
 * The client IP is only read from the hop our own load balancer appended to X-Forwarded-For
 * (TRUST_PROXY_HOPS). Viewer-supplied headers are never trusted for identity.
 */

export const SERVICE_SIGNATURE_HEADER = "x-daywalker-service";
export const EDGE_SECRET_HEADER_DEFAULT = "x-daywalker-edge";
export const SERVICE_CLOCK_SKEW_SECONDS = 300;
export const IP_RANGES_URL = "https://ip-ranges.amazonaws.com/ip-ranges.json";
const RANGES_TTL_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// IP addresses
// ---------------------------------------------------------------------------

export function normalizeIp(ip: string): string {
  const lower = ip.trim().toLowerCase();
  const mapped = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  return mapped ? mapped[1] : lower;
}

export type IpRanges = { ipv4: string[]; ipv6: string[] };

/** Checks an IP address against CIDR ranges. Malformed addresses and ranges never match. */
export function ipInRanges(ip: string, ranges: IpRanges): boolean {
  const addr = normalizeIp(ip);
  const family = net.isIPv4(addr) ? "ipv4" : net.isIPv6(addr) ? "ipv6" : null;
  if (!family) return false;
  const list = new net.BlockList();
  for (const cidr of family === "ipv4" ? ranges.ipv4 : ranges.ipv6) {
    const [base, bits] = cidr.split("/");
    const prefix = Number.parseInt(bits ?? "", 10);
    if (!net.isIP(base) || !Number.isInteger(prefix)) continue;
    list.addSubnet(base, prefix, net.isIPv4(base) ? "ipv4" : "ipv6");
  }
  return list.check(addr, family);
}

type RangesFetcher = () => Promise<unknown>;
let rangesCache: { at: number; ranges: IpRanges } | null = null;
/** After a failed fetch, don't retry for a while, so an unreachable AWS endpoint doesn't add a timeout to every request. */
const RANGES_FAILURE_BACKOFF_MS = 5 * 60 * 1000;
let rangesFailedAt: number | null = null;
let rangesFetcher: RangesFetcher | null = null;

/** Parses AWS's ip-ranges.json into the CloudFront IPv4 and IPv6 ranges. */
export function cloudFrontRangesFrom(doc: unknown): IpRanges {
  const json = doc as {
    prefixes?: { ip_prefix?: string; service?: string }[];
    ipv6_prefixes?: { ipv6_prefix?: string; service?: string }[];
  };
  const services = new Set(["CLOUDFRONT", "CLOUDFRONT_ORIGIN_FACING"]);
  return {
    ipv4: (json.prefixes ?? []).filter((p) => services.has(p.service ?? "") && p.ip_prefix).map((p) => p.ip_prefix as string),
    ipv6: (json.ipv6_prefixes ?? []).filter((p) => services.has(p.service ?? "") && p.ipv6_prefix).map((p) => p.ipv6_prefix as string),
  };
}

/** CloudFront's published ranges, cached for a day. Throws if AWS can't be reached and nothing is cached. */
export async function getCloudFrontRanges(now: number = Date.now()): Promise<IpRanges> {
  if (rangesCache && now - rangesCache.at < RANGES_TTL_MS) return rangesCache.ranges;
  if (rangesFailedAt !== null && now - rangesFailedAt < RANGES_FAILURE_BACKOFF_MS) {
    throw new Error("ip-ranges unavailable (backing off)");
  }
  try {
    const doc = rangesFetcher
      ? await rangesFetcher()
      : await fetch(IP_RANGES_URL, { signal: AbortSignal.timeout(5000) }).then((r) => {
          if (!r.ok) throw new Error(`ip-ranges fetch failed: ${r.status}`);
          return r.json();
        });
    const ranges = cloudFrontRangesFrom(doc);
    if (ranges.ipv4.length === 0) throw new Error("ip-ranges contained no CloudFront ranges");
    rangesCache = { at: now, ranges };
    rangesFailedAt = null;
    return ranges;
  } catch (err) {
    rangesFailedAt = now;
    throw err;
  }
}

export function setRangesForTests(fetcher: RangesFetcher | null): void {
  rangesFetcher = fetcher;
  rangesCache = null;
  rangesFailedAt = null;
}

/** The address our load balancer recorded for the connection (last X-Forwarded-For hop). */
export function peerAddressFromLoadBalancer(request: Request): string | null {
  const { trustedHops } = getClientIpConfig();
  if (trustedHops < 1) return null;
  const hops = (request.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const candidate = hops[hops.length - trustedHops];
  return candidate && net.isIP(candidate) ? normalizeIp(candidate) : null;
}

// ---------------------------------------------------------------------------
// Host names
// ---------------------------------------------------------------------------

/** Lower-case host without port or trailing dot, or null if it isn't a plausible host name. */
export function cleanHost(value: string | null | undefined): string | null {
  if (!value) return null;
  let host = value.trim().toLowerCase();
  if (host.startsWith("[")) return null; // IPv6 literals are not host names here
  host = host.replace(/:\d+$/, "").replace(/\.$/, "");
  if (!/^[a-z0-9.-]{1,253}$/.test(host) || host.includes("..")) return null;
  return host;
}

/** Lower-case pattern, which may start with a single "*." label. Null if malformed. */
function cleanPattern(value: string): string | null {
  const p = value.trim().toLowerCase().replace(/\.$/, "");
  if (!/^(\*\.)?[a-z0-9.-]{1,253}$/.test(p) || p.includes("..")) return null;
  return p;
}

/**
 * Matches a host against a pattern:
 *  - "auth.daywalker.dev" matches only that host.
 *  - "*.daywalker.host" matches exactly one label in front of it ("a.daywalker.host"), not the apex and
 *    not deeper names ("a.b.daywalker.host").
 *  - A wildcard must be the whole first label. "*" alone, "a.*.example" and "*x.example" are rejected.
 */
export function hostMatchesPattern(host: string, pattern: string): boolean {
  const h = cleanHost(host);
  const p = cleanPattern(pattern);
  if (!h || !p) return false;
  if (!p.includes("*")) return h === p;
  if (!p.startsWith("*.") || p.indexOf("*", 1) !== -1) return false;
  const suffix = p.slice(1); // ".daywalker.host"
  if (!h.endsWith(suffix)) return false;
  const label = h.slice(0, h.length - suffix.length);
  return label.length > 0 && !label.includes(".");
}

export type DnsLookups = {
  resolveCname: (name: string) => Promise<string[]>;
};

const defaultDns: DnsLookups = {
  resolveCname: (name) => dns.resolveCname(name),
};

let dnsOverride: DnsLookups | null = null;
export function setDnsForTests(lookups: DnsLookups | null): void {
  dnsOverride = lookups;
}

/**
 * A custom domain must point (CNAME) at the CloudFront distribution we created for it. Resolving it
 * shows that the owner has pointed the name at us. Ownership is checked separately by the TXT record.
 */
export async function verifyDomainBinding(
  host: string,
  cloudFrontDomain: string
): Promise<{ ok: boolean; target: string | null }> {
  const h = cleanHost(host);
  const expected = cleanHost(cloudFrontDomain);
  if (!h || !expected) return { ok: false, target: null };
  const lookups = dnsOverride ?? defaultDns;
  try {
    const [target] = await lookups.resolveCname(h);
    const cleaned = target ? cleanHost(target) : null;
    return { ok: cleaned === expected, target: cleaned };
  } catch {
    return { ok: false, target: null };
  }
}

// ---------------------------------------------------------------------------
// Edge secret (CloudFront to ALB to app)
// ---------------------------------------------------------------------------

function secretsFrom(envName: string): string[] {
  return [process.env[envName], process.env[`${envName}_PREVIOUS`]]
    .map((v) => v?.trim() ?? "")
    .filter((v) => v.length >= 32);
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Checks the edge secret. Accepts the current and previous value, so rotation needs no downtime. */
export function verifyEdgeSecret(request: Request): boolean {
  const name = (process.env.EDGE_SECRET_HEADER ?? EDGE_SECRET_HEADER_DEFAULT).trim().toLowerCase();
  const given = request.headers.get(name);
  const secrets = secretsFrom("EDGE_SECRET");
  if (!given || secrets.length === 0) return false;
  return secrets.some((s) => sameSecret(given, s));
}

// ---------------------------------------------------------------------------
// Service-to-service signature
// ---------------------------------------------------------------------------

export function serviceSignatureBase(input: {
  method: string;
  pathAndQuery: string;
  timestamp: number;
  nonce: string;
  bodySha256: string;
}): string {
  return ["v1", input.method.toUpperCase(), input.pathAndQuery, String(input.timestamp), input.nonce, input.bodySha256].join("\n");
}

/** Builds the header value a calling service sends. */
export function signServiceRequest(
  secret: string,
  input: { method: string; url: string; body: string | Buffer; now?: number; nonce?: string }
): string {
  const url = new URL(input.url);
  const timestamp = Math.floor((input.now ?? Date.now()) / 1000);
  const nonce = input.nonce ?? crypto.randomUUID();
  const bodySha256 = crypto.createHash("sha256").update(input.body).digest("hex");
  const base = serviceSignatureBase({ method: input.method, pathAndQuery: url.pathname + url.search, timestamp, nonce, bodySha256 });
  const sig = crypto.createHmac("sha256", secret).update(base).digest("hex");
  return `v1 t=${timestamp} n=${nonce} s=${sig}`;
}

export type NonceStore = (nonce: string, ttlSeconds: number) => Promise<boolean>;

/** Default nonce store: Valkey SET NX. Returns false when the nonce was already used. */
export const valkeyNonceStore: NonceStore = async (nonce, ttlSeconds) => {
  // Loaded on first use so importing this module doesn't open a Valkey connection.
  const { default: valkey } = await import("@/lib/valkey");
  const result = await valkey.set(`svcnonce:${nonce}`, "1", "EX", ttlSeconds, "NX");
  return result === "OK";
};

export type ServiceCheck = { ok: true } | { ok: false; reason: string };

/**
 * Verifies a signed service request. Fails closed: if the nonce store is unreachable the request is
 * refused, because a replay could otherwise be accepted.
 */
export async function verifyServiceSignature(
  request: Request,
  rawBody: string | Buffer,
  options: { now?: number; nonceStore?: NonceStore } = {}
): Promise<ServiceCheck> {
  const header = request.headers.get(SERVICE_SIGNATURE_HEADER);
  if (!header) return { ok: false, reason: "missing" };
  const match = header.match(/^v1 t=(\d{1,12}) n=([A-Za-z0-9-]{8,64}) s=([0-9a-f]{64})$/);
  if (!match) return { ok: false, reason: "malformed" };
  const secrets = secretsFrom("SERVICE_SECRET");
  if (secrets.length === 0) return { ok: false, reason: "not-configured" };

  const timestamp = Number(match[1]);
  const nonce = match[2];
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (Math.abs(now - timestamp) > SERVICE_CLOCK_SKEW_SECONDS) return { ok: false, reason: "expired" };

  const url = new URL(request.url);
  const bodySha256 = crypto.createHash("sha256").update(rawBody).digest("hex");
  const base = serviceSignatureBase({ method: request.method, pathAndQuery: url.pathname + url.search, timestamp, nonce, bodySha256 });
  const valid = secrets.some((secret) => {
    const expected = crypto.createHmac("sha256", secret).update(base).digest("hex");
    return sameSecret(match[3], expected);
  });
  if (!valid) return { ok: false, reason: "bad-signature" };

  try {
    const fresh = await (options.nonceStore ?? valkeyNonceStore)(nonce, 2 * SERVICE_CLOCK_SKEW_SECONDS);
    if (!fresh) return { ok: false, reason: "replay" };
  } catch {
    return { ok: false, reason: "nonce-store-unavailable" };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Combined check
// ---------------------------------------------------------------------------

export type OriginExpectation = {
  /** Host patterns the request must match, e.g. ["auth.daywalker.dev", "*.daywalker.host"]. */
  hosts?: string[];
  requireEdgeSecret?: boolean;
  requireCloudFrontPeer?: boolean;
  /** For a customer domain: the CloudFront name it must CNAME to. */
  customDomainCname?: { host: string; cloudFrontDomain: string };
  /** Required for service-to-service calls. Pass the raw body the caller signed. */
  serviceSignature?: { rawBody: string | Buffer };
};

export type OriginReport = {
  ok: boolean;
  checks: Record<string, "pass" | "fail" | "skipped">;
  failures: string[];
};

/** Runs every requested check and reports each one. Nothing passes unless all requested checks pass. */
export async function verifyRequestOrigin(request: Request, expect: OriginExpectation): Promise<OriginReport> {
  const checks: OriginReport["checks"] = {};
  const failures: string[] = [];
  const record = (name: string, pass: boolean | null, why: string) => {
    if (pass === null) checks[name] = "skipped";
    else {
      checks[name] = pass ? "pass" : "fail";
      if (!pass) failures.push(why);
    }
  };

  record("edgeSecret", expect.requireEdgeSecret ? verifyEdgeSecret(request) : null, "edge secret missing or wrong");

  if (expect.requireCloudFrontPeer) {
    const peer = peerAddressFromLoadBalancer(request);
    let pass = false;
    if (peer) {
      try {
        pass = ipInRanges(peer, await getCloudFrontRanges());
      } catch {
        pass = false;
      }
    }
    record("cloudFrontPeer", pass, "connection did not come from a CloudFront address");
  } else {
    record("cloudFrontPeer", null, "");
  }

  if (expect.hosts && expect.hosts.length > 0) {
    const host = cleanHost(request.headers.get("host") ?? new URL(request.url).host);
    const pass = host !== null && expect.hosts.some((p) => hostMatchesPattern(host, p));
    record("host", pass, "host does not match an allowed pattern");
  } else {
    record("host", null, "");
  }

  if (expect.customDomainCname) {
    const { host, cloudFrontDomain } = expect.customDomainCname;
    const result = await verifyDomainBinding(host, cloudFrontDomain);
    record("domainBinding", result.ok, "custom domain is not a CNAME to our distribution");
  } else {
    record("domainBinding", null, "");
  }

  if (expect.serviceSignature) {
    const result = await verifyServiceSignature(request, expect.serviceSignature.rawBody);
    record("serviceSignature", result.ok, result.ok ? "" : `service signature ${result.reason}`);
  } else {
    record("serviceSignature", null, "");
  }

  return { ok: failures.length === 0, checks, failures };
}
