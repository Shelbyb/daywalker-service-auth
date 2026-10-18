import net from "node:net";
import { Resolver } from "node:dns/promises";
import { getClientIpConfig } from "./env";

/**
 * API token allowlists, verified only against things a caller can't fake.
 *
 * Request headers like Origin, Referer, X-Forwarded-Host, or X-Caller-Origin are set by
 * the caller, so any non-browser client can send whatever it likes. The one thing it
 * can't choose is the network address its connection comes from, which our edge
 * (DigitalOcean's `do-connecting-ip`, via CLIENT_IP_HEADER) reports and overwrites.
 *
 * Domain and wildcard entries need a *verified* hostname. A hostname in a header is only a
 * claim, so it counts only with proof, either:
 *  1. a valid RFC 9421 signature (see http-signature.ts): the request
 *     is signed with a key registered for that domain via POST /api/v1/keys/register.
 *     Works wherever the caller is hosted.
 *  2. DNS: the claimed hostname (Origin, Referer, or X-Caller-Origin) has A/AAAA records that
 *     include the connecting IP. Works when the caller's outbound IP is what its DNS points at.
 *
 * Entries:
 *  - IP address   (203.0.113.7, 2001:db8::1)        connecting IP is that address
 *  - CIDR range   (203.0.113.0/24, 2001:db8::/32)   connecting IP is inside the range
 *  - Domain       (api.example.com)                 verified caller hostname is that domain, or
 *                                                   the domain resolves to the connecting IP
 *  - Wildcard     (*.example.com)                   verified caller hostname is a subdomain
 *  - "*"                                            any caller
 *
 * IP and CIDR entries are only ever compared with the connecting IP, never with the other
 * addresses a claimed hostname resolves to: anyone can publish DNS for their own domain that
 * lists someone else's (allowlisted) IP alongside their own.
 */

export type AllowlistEntry =
  | { kind: "any" }
  | { kind: "ip"; address: string; family: "ipv4" | "ipv6" }
  | { kind: "cidr"; network: string; prefix: number; family: "ipv4" | "ipv6" }
  | { kind: "domain"; host: string }
  | { kind: "wildcard"; suffix: string };

type ParseResult = AllowlistEntry | { kind: "invalid"; reason: string };

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const CIDR_PATTERN = /^([0-9a-f:.]+)\/(\d{1,3})$/i;
const MAX_DOMAIN_LOOKUPS = 20;

export function isValidDomain(host: string): boolean {
  return DOMAIN_PATTERN.test(host) && !net.isIP(host);
}

/** IPv4-mapped IPv6 ("::ffff:203.0.113.7") compares as plain IPv4. */
function normalizeIp(ip: string): string {
  const lower = ip.trim().toLowerCase();
  const mapped = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  return mapped ? mapped[1] : lower;
}

function familyOf(ip: string): "ipv4" | "ipv6" | null {
  const v = net.isIP(ip);
  return v === 4 ? "ipv4" : v === 6 ? "ipv6" : null;
}

/** Strip a scheme, path, and port so "https://api.example.com:443/x" means "api.example.com". */
function hostFromInput(input: string): string {
  let s = input.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  s = s.split(/[/?#]/)[0];
  if (s.startsWith("[")) return s.slice(1, s.indexOf("]") === -1 ? undefined : s.indexOf("]"));
  if (net.isIP(s)) return s; // bare IPv6 contains colons; don't treat them as a port
  return s.replace(/:\d+$/, "").replace(/\.$/, "");
}

export function parseAllowlistEntry(raw: string): ParseResult {
  const input = String(raw ?? "").trim();
  if (!input) return { kind: "invalid", reason: "empty entry" };
  if (input === "*") return { kind: "any" };

  const cidr = input.match(CIDR_PATTERN);
  if (cidr) {
    const network = normalizeIp(cidr[1]);
    const family = familyOf(network);
    const prefix = Number(cidr[2]);
    if (!family || prefix > (family === "ipv4" ? 32 : 128)) {
      return { kind: "invalid", reason: `"${input}" is not a valid CIDR range` };
    }
    return { kind: "cidr", network, prefix, family };
  }

  const host = hostFromInput(input);
  if (net.isIP(host)) {
    // Normalize first so "::ffff:10.0.0.1" is stored and matched as IPv4
    const address = normalizeIp(host);
    return { kind: "ip", address, family: familyOf(address)! };
  }

  if (host.startsWith("*.")) {
    const suffix = host.slice(2);
    // Require a registrable-looking suffix ("*.com" would match half the internet)
    if (!DOMAIN_PATTERN.test(suffix) || !suffix.includes(".")) {
      return { kind: "invalid", reason: `"${input}" is not a valid wildcard domain` };
    }
    return { kind: "wildcard", suffix };
  }
  if (!DOMAIN_PATTERN.test(host)) return { kind: "invalid", reason: `"${input}" is not an IP, CIDR range, or domain` };
  return { kind: "domain", host };
}

/** Canonical stored form of an entry. */
function formatEntry(entry: AllowlistEntry): string {
  switch (entry.kind) {
    case "any":
      return "*";
    case "ip":
      return entry.address;
    case "cidr":
      return `${entry.network}/${entry.prefix}`;
    case "domain":
      return entry.host;
    case "wildcard":
      return `*.${entry.suffix}`;
  }
}

/**
 * Validate and normalize allowlist input (array, or a comma/newline separated string)
 * before saving it on a token.
 */
export function normalizeAllowlist(
  input: unknown
): { ok: true; entries: string[] } | { ok: false; message: string } {
  const rawList = Array.isArray(input)
    ? input.map((o) => String(o))
    : typeof input === "string"
      ? input.split(/[\n,]+/)
      : [];
  const trimmed = rawList.map((o) => o.trim()).filter(Boolean);
  if (trimmed.length > 100) return { ok: false, message: "An allowlist can have at most 100 entries" };

  const entries: string[] = [];
  const problems: string[] = [];
  for (const raw of trimmed) {
    const parsed = parseAllowlistEntry(raw);
    if (parsed.kind === "invalid") problems.push(parsed.reason);
    else {
      const formatted = formatEntry(parsed);
      if (!entries.includes(formatted)) entries.push(formatted);
    }
  }
  if (problems.length > 0) {
    return {
      ok: false,
      message: `Allowed callers must be IP addresses, CIDR ranges, domains, or wildcard domains. ${problems.join("; ")}`,
    };
  }
  return { ok: true, entries };
}

/**
 * The caller's connecting IP as reported by our trusted edge, or null when it can't be
 * determined safely. Unlike resolveClientIp (used for rate limits and logs), this never
 * falls back to headers a caller controls, such as X-Real-IP.
 */
export function resolveTrustedClientIp(request: Request): string | null {
  const { header, trustedHops } = getClientIpConfig();
  if (header) {
    const value = request.headers.get(header)?.trim();
    return value && net.isIP(value) ? normalizeIp(value) : null;
  }
  if (trustedHops > 0) {
    // Our proxy appends the address it saw; only the last `trustedHops` entries are trustworthy
    const hops = (request.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
    const candidate = hops[hops.length - trustedHops];
    return candidate && net.isIP(candidate) ? normalizeIp(candidate) : null;
  }
  return null;
}

/**
 * Hostnames the caller says it is, from Origin, Referer, or X-Caller-Origin (for servers,
 * which don't send Origin). These are only hints: isCallerAllowed believes one only after
 * DNS shows it resolves to the connecting IP. X-Forwarded-Host is deliberately excluded,
 * since proxies set it to *our* hostname.
 */
export function claimedHostsFrom(request: Request): string[] {
  const hosts: string[] = [];
  for (const name of ["origin", "referer", "x-caller-origin"]) {
    const value = request.headers.get(name);
    if (!value || value === "null") continue;
    const host = hostFromInput(value);
    if (host && !net.isIP(host) && DOMAIN_PATTERN.test(host) && !hosts.includes(host)) hosts.push(host);
  }
  return hosts;
}

// ---------------------------------------------------------------------------
// DNS lookups for domain entries
// ---------------------------------------------------------------------------

const resolver = new Resolver({ timeout: 1500, tries: 2 });
const POSITIVE_TTL_MS = 60_000;
const NEGATIVE_TTL_MS = 15_000;
const CACHE_MAX = 1000;
const dnsCache = new Map<string, { ips: string[]; expiresAt: number }>();

let dnsOverrides: Map<string, string[]> | null = null;
/** Test hook: answer DNS lookups from a fixed table instead of the network. */
export function setDnsOverridesForTests(table: Record<string, string[]> | null): void {
  dnsOverrides = table ? new Map(Object.entries(table)) : null;
  dnsCache.clear();
}

async function resolveHost(host: string): Promise<string[]> {
  if (dnsOverrides) return (dnsOverrides.get(host) ?? []).map(normalizeIp);
  if (host === "localhost") return ["127.0.0.1", "::1"];

  const cached = dnsCache.get(host);
  if (cached && cached.expiresAt > Date.now()) return cached.ips;

  const [v4, v6] = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
  const ips = [
    ...(v4.status === "fulfilled" ? v4.value : []),
    ...(v6.status === "fulfilled" ? v6.value : []),
  ].map(normalizeIp);

  if (dnsCache.size >= CACHE_MAX) dnsCache.clear();
  dnsCache.set(host, { ips, expiresAt: Date.now() + (ips.length ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS) });
  return ips;
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

export interface CallerCheck {
  allowed: boolean;
  /** The entry that matched, when allowed by a specific entry. */
  matched?: string;
  /** Hostname proven to belong to the caller (by signature or DNS). */
  verifiedHost?: string;
  /** What proved the match. */
  via?: "any" | "ip" | "cidr" | "signature" | "dns";
}

export interface CallerProof {
  /** Hostnames the caller claims in headers (see claimedHostsFrom); verified by DNS here. */
  claimedHosts?: string[];
  /** Domain whose published key validly signed this request (see verifyRequestSignature). */
  signedDomain?: string | null;
}

const MAX_CLAIMED_HOSTS = 3;

function hostMatches(host: string, entry: AllowlistEntry): boolean {
  if (entry.kind === "domain") return host === entry.host;
  if (entry.kind === "wildcard") return host.endsWith(`.${entry.suffix}`);
  return false;
}

/**
 * Is the caller allowed by this allowlist? An empty list allows everyone.
 *
 *  - IP / CIDR entries: compared with `clientIp`, the connecting IP from our edge.
 *  - Domain / wildcard entries: matched against a hostname proven to be the caller's, by a
 *    domain signature (`proof.signedDomain`) or by DNS resolving a claimed hostname (or the
 *    entry itself) to `clientIp`.
 *
 * Entries that don't parse never match.
 */
export async function isCallerAllowed(
  clientIp: string | null,
  allowlist: string[] | null | undefined,
  proof: CallerProof = {}
): Promise<CallerCheck> {
  const parsed = (allowlist ?? []).map(parseAllowlistEntry).filter((e): e is AllowlistEntry => e.kind !== "invalid");
  if (!allowlist || allowlist.filter((e) => String(e).trim()).length === 0) return { allowed: true, via: "any" };
  if (parsed.some((e) => e.kind === "any")) return { allowed: true, matched: "*", via: "any" };

  const ip = clientIp ? normalizeIp(clientIp) : null;
  const family = ip ? familyOf(ip) : null;

  // 1. IP and CIDR entries: the connecting IP itself
  if (ip && family) {
    for (const entry of parsed) {
      if (entry.kind === "ip" && entry.address === ip) return { allowed: true, matched: entry.address, via: "ip" };
      if (entry.kind === "cidr" && entry.family === family) {
        const range = new net.BlockList();
        range.addSubnet(entry.network, entry.prefix, entry.family);
        if (range.check(ip, family)) return { allowed: true, matched: formatEntry(entry), via: "cidr" };
      }
    }
  }

  const nameEntries = parsed.filter((e) => e.kind === "domain" || e.kind === "wildcard");
  if (nameEntries.length === 0) return { allowed: false };

  // 2. A domain proven by signature: independent of where the caller is hosted
  const signed = proof.signedDomain?.trim().toLowerCase();
  if (signed) {
    const entry = nameEntries.find((e) => hostMatches(signed, e));
    if (entry) return { allowed: true, matched: formatEntry(entry), verifiedHost: signed, via: "signature" };
  }

  // DNS-based proofs need the connecting IP
  if (!ip || !family) return { allowed: false };

  // 3. A claimed hostname whose DNS points at the connecting IP
  const candidates = (proof.claimedHosts ?? [])
    .map((h) => h.trim().toLowerCase())
    .filter((h, i, all) => h && all.indexOf(h) === i && nameEntries.some((e) => hostMatches(h, e)))
    .slice(0, MAX_CLAIMED_HOSTS);
  for (const host of candidates) {
    const ips = await resolveHost(host).catch((): string[] => []);
    if (ips.includes(ip)) {
      const entry = nameEntries.find((e) => hostMatches(host, e))!;
      return { allowed: true, matched: formatEntry(entry), verifiedHost: host, via: "dns" };
    }
  }

  // 4. No claim: an allowlisted domain that itself resolves to the connecting IP
  const domains = parsed.filter((e): e is Extract<AllowlistEntry, { kind: "domain" }> => e.kind === "domain");
  const results = await Promise.all(
    domains
      .slice(0, MAX_DOMAIN_LOOKUPS)
      .map(async (d) => ({ host: d.host, ips: await resolveHost(d.host).catch((): string[] => []) }))
  );
  const hit = results.find((r) => r.ips.includes(ip));
  return hit ? { allowed: true, matched: hit.host, verifiedHost: hit.host, via: "dns" } : { allowed: false };
}

/**
 * One-call allowlist check for an incoming request: resolves the trusted IP and claimed
 * hostnames from its headers, applies isCallerAllowed, and on denial returns the message
 * to show the caller.
 */
export async function verifyCaller(
  request: Request,
  allowlist: string[],
  signedDomain: string | null
): Promise<{ allowed: true } | { allowed: false; message: string }> {
  const trustedIp = resolveTrustedClientIp(request);
  const claimedHosts = claimedHostsFrom(request);
  const { allowed } = await isCallerAllowed(trustedIp, allowlist, { claimedHosts, signedDomain });
  if (allowed) return { allowed: true };

  if (signedDomain) {
    return { allowed: false, message: `Signed domain '${signedDomain}' is not on this API token's allowlist` };
  }
  if (claimedHosts.length > 0) {
    return {
      allowed: false,
      message:
        `Caller '${claimedHosts[0]}' (IP '${trustedIp ?? "unknown"}') is not allowed for this API token. ` +
        "A hostname only counts if the request is signed for that domain (RFC 9421 Signature headers) or its DNS points to the calling IP.",
    };
  }
  if (!trustedIp) {
    return { allowed: false, message: "Caller IP could not be verified, so this API token's allowlist can't be satisfied" };
  }
  const needsDomain = allowlist.some((e) => {
    const kind = parseAllowlistEntry(e).kind;
    return kind === "domain" || kind === "wildcard";
  });
  return {
    allowed: false,
    message:
      `Caller IP '${trustedIp}' is not allowed for this API token` +
      (needsDomain
        ? ". The allowlist has domain entries, but the request didn't identify its domain: " +
          "sign it with RFC 9421 Signature headers (see /docs), or send Origin / X-Caller-Origin from a host whose DNS points at this IP."
        : ""),
  };
}
