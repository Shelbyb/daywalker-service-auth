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
 * So every allowlist entry is checked against that connecting IP:
 *  - IP address   (203.0.113.7, 2001:db8::1)        exact match
 *  - CIDR range   (203.0.113.0/24, 2001:db8::/32)   connecting IP inside the range
 *  - Domain       (api.example.com)                 domain's A/AAAA records include the connecting IP
 *  - "*"                                            any caller
 *
 * Wildcard domains (*.example.com) can't be resolved to a set of IPs, so they're rejected
 * when saving and never match.
 */

export type AllowlistEntry =
  | { kind: "any" }
  | { kind: "ip"; address: string; family: "ipv4" | "ipv6" }
  | { kind: "cidr"; network: string; prefix: number; family: "ipv4" | "ipv6" }
  | { kind: "domain"; host: string };

type ParseResult = AllowlistEntry | { kind: "invalid"; reason: string };

const DOMAIN_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const CIDR_PATTERN = /^([0-9a-f:.]+)\/(\d{1,3})$/i;
const MAX_DOMAIN_LOOKUPS = 20;

/** IPv4-mapped IPv6 ("::ffff:203.0.113.7") compares as plain IPv4. */
export function normalizeIp(ip: string): string {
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
    return {
      kind: "invalid",
      reason: `"${input}": wildcard domains can't be verified. List each domain, or use an IP range.`,
    };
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
      message: `Allowed callers must be IP addresses, CIDR ranges, or domains. ${problems.join("; ")}`,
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
}

/**
 * Is the caller at `clientIp` allowed by this allowlist? An empty list allows everyone.
 * Entries that don't parse (e.g. legacy wildcard domains) never match.
 */
export async function isCallerAllowed(clientIp: string | null, allowlist: string[] | null | undefined): Promise<CallerCheck> {
  const parsed = (allowlist ?? []).map(parseAllowlistEntry).filter((e): e is AllowlistEntry => e.kind !== "invalid");
  if (!allowlist || allowlist.filter((e) => String(e).trim()).length === 0) return { allowed: true };
  if (parsed.some((e) => e.kind === "any")) return { allowed: true, matched: "*" };

  const ip = clientIp ? normalizeIp(clientIp) : null;
  const family = ip ? familyOf(ip) : null;
  if (!ip || !family) return { allowed: false };

  for (const entry of parsed) {
    if (entry.kind === "ip" && entry.address === ip) return { allowed: true, matched: entry.address };
    if (entry.kind === "cidr" && entry.family === family) {
      const range = new net.BlockList();
      range.addSubnet(entry.network, entry.prefix, entry.family);
      if (range.check(ip, family)) return { allowed: true, matched: formatEntry(entry) };
    }
  }

  const domains = parsed.filter((e): e is Extract<AllowlistEntry, { kind: "domain" }> => e.kind === "domain");
  const results = await Promise.all(
    domains
      .slice(0, MAX_DOMAIN_LOOKUPS)
      .map(async (d) => ({ host: d.host, ips: await resolveHost(d.host).catch((): string[] => []) }))
  );
  const hit = results.find((r) => r.ips.includes(ip));
  return hit ? { allowed: true, matched: hit.host } : { allowed: false };
}
