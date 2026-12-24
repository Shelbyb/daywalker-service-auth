import crypto from "node:crypto";
import prisma from "@/lib/prisma";

/**
 * Hosted sign-in and storefront pages live at a generated address, <slug>.daywalker.host, or at a
 * custom domain the application owner points at the platform (a premium feature, see Tier.customDomains).
 */

export const HOSTED_BASE_DOMAIN = "daywalker.host";

/** Generated service addresses: <service-slug>-<adjective>-<noun>.playground.daywalker.host */
export const SERVICE_HOSTED_BASE_DOMAIN = `playground.${HOSTED_BASE_DOMAIN}`;

const SERVICE_WORDS_ADJECTIVES = [
  "blue", "bright", "brave", "calm", "clever", "cosmic", "crisp", "daring", "eager", "gentle",
  "golden", "happy", "jolly", "keen", "lively", "lucky", "mellow", "mighty", "nimble", "proud",
  "quiet", "rapid", "rustic", "silver", "sunny", "swift", "tidy", "vivid", "warm", "wild",
];

const SERVICE_WORDS_NOUNS = [
  "birds", "boats", "bridges", "clouds", "comets", "dunes", "falcons", "forests", "gardens", "hares",
  "harbors", "islands", "lanterns", "meadows", "otters", "owls", "peaks", "pines", "rivers", "rockets",
  "sails", "springs", "stars", "stones", "trails", "tulips", "valleys", "waves", "wolves", "orchards",
];

/** Two random words, e.g. "blue-birds". Collisions are handled by the caller, which retries. */
export function randomServiceWords(): string {
  const pick = (list: string[]) => list[crypto.randomInt(list.length)];
  return `${pick(SERVICE_WORDS_ADJECTIVES)}-${pick(SERVICE_WORDS_NOUNS)}`;
}

/**
 * Hostname label for a service: its slug plus two random words, kept within the 63-character label limit.
 * Example: "sonalyze" -> "sonalyze-blue-birds".
 */
export function generateServiceHostSlug(serviceSlug: string): string {
  const base = (serviceSlug.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "service").slice(0, 40).replace(/-+$/g, "");
  const candidate = `${base || "service"}-${randomServiceWords()}`;
  return isValidSlug(candidate) ? candidate : `service-${crypto.randomBytes(4).toString("hex")}`;
}

/** A service address label that no other service holds. Retries on the rare collision of random words. */
export async function uniqueServiceHostSlug(serviceSlug: string): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = generateServiceHostSlug(serviceSlug);
    const taken = await prisma.service.findUnique({ where: { hostedSlug: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new Error("Could not generate a unique service address");
}

export function serviceHostedUrl(slug: string): string {
  return `https://${slug}.${SERVICE_HOSTED_BASE_DOMAIN}`;
}

/** Labels that can't be handed out, so they keep their meaning for the platform's own hostnames. */
const RESERVED_SLUGS = new Set(["www", "api", "app", "admin", "auth", "mail", "static", "cdn", "status", "docs", "playground"]);

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;
// Hostname: dot-separated labels, no leading/trailing hyphen, at least two labels
const HOSTNAME_PATTERN = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

export function isValidSlug(slug: unknown): slug is string {
  return typeof slug === "string" && SLUG_PATTERN.test(slug) && !RESERVED_SLUGS.has(slug);
}

/** "Acme Shop!" -> "acme-shop", trimmed to a valid label, or null when nothing usable is left. */
export function slugFromName(name: string): string | null {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return base.length >= 2 ? base : null;
}

/** A slug from the name plus a short random suffix, so two applications can share a name. */
export function generateSlug(name: string): string {
  const base = slugFromName(name) ?? "store";
  let candidate = `${base}-${crypto.randomBytes(3).toString("hex")}`;
  if (!isValidSlug(candidate)) candidate = `store-${crypto.randomBytes(4).toString("hex")}`;
  return candidate;
}

export function hostedUrl(slug: string): string {
  return `https://${slug}.${HOSTED_BASE_DOMAIN}`;
}

/** Lowercase, port removed, so "Shop.Example.com:443" and "shop.example.com" match the same row. */
export function normalizeHost(host: string | null | undefined): string | null {
  if (!host) return null;
  const withoutPort = host.trim().toLowerCase().replace(/:\d+$/, "");
  return withoutPort.endsWith(".") ? withoutPort.slice(0, -1) : withoutPort;
}

export type HostedTarget =
  | { kind: "slug"; slug: string }
  | { kind: "service"; slug: string }
  | { kind: "custom"; host: string };

/** Which hosted-page address a Host header names, or null for the platform's own host and anything else. */
export function parseHostedHost(host: string | null | undefined): HostedTarget | null {
  const normalized = normalizeHost(host);
  if (!normalized) return null;
  const serviceSuffix = `.${SERVICE_HOSTED_BASE_DOMAIN}`;
  if (normalized.endsWith(serviceSuffix)) {
    const label = normalized.slice(0, -serviceSuffix.length);
    if (label.includes(".")) return null;
    return isValidSlug(label) ? { kind: "service", slug: label } : null;
  }
  const suffix = `.${HOSTED_BASE_DOMAIN}`;
  if (normalized.endsWith(suffix)) {
    const label = normalized.slice(0, -suffix.length);
    // Exactly one label under the base domain; deeper names aren't hosted addresses
    if (label.includes(".")) return null;
    return isValidSlug(label) ? { kind: "slug", slug: label } : null;
  }
  return null;
}

/** Checks a custom domain the owner wants to use: a plain hostname, not one of ours. */
export function validateCustomDomain(input: unknown): { ok: true; host: string } | { ok: false; message: string } {
  const host = normalizeHost(typeof input === "string" ? input : null);
  if (!host) return { ok: false, message: "A domain is required" };
  if (!HOSTNAME_PATTERN.test(host)) return { ok: false, message: "That isn't a valid domain name" };
  if (host === HOSTED_BASE_DOMAIN || host.endsWith(`.${HOSTED_BASE_DOMAIN}`)) {
    return { ok: false, message: `Use a generated address under ${HOSTED_BASE_DOMAIN} instead` };
  }
  if (host === "auth.daywalker.dev" || host.endsWith(".daywalker.dev")) {
    return { ok: false, message: "That domain belongs to the platform" };
  }
  return { ok: true, host };
}

/** The application uuid that serves a hostname, or null. Only active, enabled applications resolve. */
export async function resolveHostedApplicationUuid(host: string | null | undefined): Promise<string | null> {
  const normalized = normalizeHost(host);
  if (!normalized) return null;
  // Platform-owned names (our base domain, or anything under it that isn't a single slug) never resolve to a custom domain
  const hosted = parseHostedHost(normalized);
  const target: HostedTarget | null =
    hosted ?? (normalized.endsWith(`.${HOSTED_BASE_DOMAIN}`) || normalized === HOSTED_BASE_DOMAIN ? null : { kind: "custom", host: normalized });
  if (!target) return null;

  if (target.kind === "service") {
    // A service address serves its application's hosted storefront. Services without an application have none.
    const service = await prisma.service.findFirst({
      where: { hostedSlug: target.slug, isArchived: false, deletedAt: null, application: { status: "ACTIVE", disabledAt: null } },
      select: { application: { select: { uuid: true } } },
    });
    return service?.application?.uuid ?? null;
  }

  const app = await prisma.application.findFirst({
    where:
      target.kind === "slug"
        ? { hostedSlug: target.slug, status: "ACTIVE", disabledAt: null }
        : { customDomain: target.host, customDomainStatus: "ACTIVE", status: "ACTIVE", disabledAt: null },
    select: { uuid: true },
  });
  return app?.uuid ?? null;
}

// ---------------------------------------------------------------------------
// Custom-domain verification: the owner publishes a TXT record with the token, and we look for it.
// ---------------------------------------------------------------------------

/** Name of the TXT record the owner creates to prove control of a custom domain. */
export function verificationRecordName(host: string): string {
  return `_daywalker-verify.${host}`;
}

/** True when any TXT record (each split into chunks, as DNS returns them) equals the expected token. */
export function txtRecordsContainToken(records: string[][], token: string): boolean {
  return records.some((chunks) => chunks.join("") === token);
}

export type TxtResolver = (name: string) => Promise<string[][]>;

let txtResolver: TxtResolver | null = null;

/** Test hook: replaces the DNS lookup used by verification. */
export function setTxtResolverForTests(resolver: TxtResolver | null): void {
  txtResolver = resolver;
}

/** Looks up the verification record. A missing record or a DNS error counts as not verified. */
export async function domainVerificationRecordMatches(host: string, token: string): Promise<boolean> {
  try {
    const records = txtResolver
      ? await txtResolver(verificationRecordName(host))
      : await (await import("node:dns/promises")).resolveTxt(verificationRecordName(host));
    return txtRecordsContainToken(records, token);
  } catch {
    return false;
  }
}

/** New random token for a custom domain's verification record. */
export function newVerificationToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}
