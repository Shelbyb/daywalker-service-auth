import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import valkey from "@/lib/valkey";

export const VISITOR_COOKIE = "sa_vid";
export const DEFAULT_CONSENT_TEXT = "We use a cookie to count unique visitors. Accept or decline below.";
const VALKEY_KEY_TTL_SECONDS = 45 * 24 * 60 * 60;

export interface ConsentLevel {
  enabled: boolean;
  text: string;
  fingerprintEnabled: boolean;
  disabledRegions: string[];
}

export interface ResolvedConsent {
  /** Whether the consent form is shown to visitors here. */
  enabled: boolean;
  text: string;
  /** Fingerprinting is offered only when the platform allows it and the account or application turns it on. */
  fingerprintEnabled: boolean;
  reason: "platform_disabled" | "region_disabled" | "disabled" | "enabled";
}

/** Region codes are compared case-insensitively, e.g. "US" or "US-CA". */
export function normalizeRegion(region: string | null | undefined): string | null {
  const value = region?.trim().toUpperCase();
  return value ? value : null;
}

/**
 * Resolves the consent form for one visitor. The platform level is a kill switch: when it's off,
 * nothing else can turn consent on. Otherwise the most specific level (application, then account)
 * that is set wins. A region listed at any level turns the form off for visitors from that region.
 */
export function resolveConsent(
  levels: { platform: ConsentLevel | null; user: ConsentLevel | null; application: ConsentLevel | null },
  region: string | null
): ResolvedConsent {
  const platform = levels.platform ?? { enabled: false, text: DEFAULT_CONSENT_TEXT, fingerprintEnabled: false, disabledRegions: [] };
  if (!platform.enabled) {
    return { enabled: false, text: platform.text, fingerprintEnabled: false, reason: "platform_disabled" };
  }
  const specific = levels.application ?? levels.user ?? platform;
  const blocked = [platform, levels.user, levels.application]
    .flatMap((l) => l?.disabledRegions ?? [])
    .map((r) => r.toUpperCase());
  const r = normalizeRegion(region);
  if (r && blocked.some((b) => r === b || r.startsWith(`${b}-`))) {
    return { enabled: false, text: specific.text, fingerprintEnabled: false, reason: "region_disabled" };
  }
  if (!specific.enabled) {
    return { enabled: false, text: specific.text, fingerprintEnabled: false, reason: "disabled" };
  }
  return {
    enabled: true,
    text: specific.text,
    fingerprintEnabled: platform.fingerprintEnabled && specific.fingerprintEnabled,
    reason: "enabled",
  };
}

function toLevel(row: { enabled: boolean; text: string; fingerprintEnabled: boolean; disabledRegions: string[] } | null): ConsentLevel | null {
  return row ? { enabled: row.enabled, text: row.text, fingerprintEnabled: row.fingerprintEnabled, disabledRegions: row.disabledRegions } : null;
}

/** Loads the platform, account and application levels for an application, then resolves them. */
export async function resolveConsentForApplication(applicationId: string, region: string | null) {
  const app = await prisma.application.findUnique({ where: { id: applicationId }, select: { ownerId: true } });
  const [platform, user, application] = await Promise.all([
    prisma.consentConfig.findFirst({ where: { scope: "PLATFORM", scopeId: null } }),
    app ? prisma.consentConfig.findFirst({ where: { scope: "USER", scopeId: app.ownerId } }) : null,
    prisma.consentConfig.findFirst({ where: { scope: "APPLICATION", scopeId: applicationId } }),
  ]);
  return resolveConsent({ platform: toLevel(platform), user: toLevel(user), application: toLevel(application) }, region);
}

/** The month a visitor identifier is valid for: UTC, "YYYY-MM". */
export function monthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/** Seconds until the start of next UTC month. Cookies set with this lifetime expire at month end. */
export function secondsUntilMonthEnd(now: Date = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(1, Math.floor((next - now.getTime()) / 1000));
}

/** Random, unguessable visitor identifier. Stored only in the visitor's cookie, never linked to account data. */
export function newVisitorId(): string {
  return crypto.randomUUID();
}

export function isVisitorId(value: string | undefined | null): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export function readVisitorCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === VISITOR_COOKIE) {
      const value = rest.join("=");
      return isVisitorId(value) ? value : null;
    }
  }
  return null;
}

export function visitorSetCookieHeader(visitorId: string, now: Date = new Date()): string {
  return `${VISITOR_COOKIE}=${visitorId}; Max-Age=${secondsUntilMonthEnd(now)}; Path=/; HttpOnly; Secure; SameSite=None`;
}

/** Key for the count of distinct visitors of an application in one month. */
export function visitorCountKey(applicationId: string, month: string): string {
  return `consent:visitors:${applicationId}:${month}`;
}

/**
 * Counts a consenting visitor once for the month (HyperLogLog in Valkey). If Valkey is down, the
 * count is skipped; nothing is retried or stored elsewhere, so no visitor is recorded without consent.
 */
export async function recordConsentedVisitor(applicationId: string, visitorId: string, now: Date = new Date()): Promise<boolean> {
  const key = visitorCountKey(applicationId, monthKey(now));
  try {
    await valkey.pfadd(key, visitorId);
    await valkey.expire(key, VALKEY_KEY_TTL_SECONDS);
    return true;
  } catch (err) {
    console.warn("[Consent] Valkey unavailable, visitor not counted:", (err as Error).message);
    return false;
  }
}

/** Approximate distinct consenting visitors this month, or null when Valkey is unavailable. */
export async function countConsentedVisitors(applicationId: string, now: Date = new Date()): Promise<number | null> {
  try {
    return await valkey.pfcount(visitorCountKey(applicationId, monthKey(now)));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Fingerprint identifier (only when the platform allows it and the form's settings do)
// ---------------------------------------------------------------------------

const FINGERPRINT_PATTERN = /^[0-9a-f]{32,128}$/i;

/** The key the fingerprint identifier is derived with. Never sent anywhere; set CONSENT_FINGERPRINT_SECRET. */
function fingerprintSecret(): string {
  const secret = process.env.CONSENT_FINGERPRINT_SECRET || process.env.ENCRYPTION_SECRET;
  if (!secret) throw new Error("CONSENT_FINGERPRINT_SECRET is not set");
  return secret;
}

export function isFingerprint(value: unknown): value is string {
  return typeof value === "string" && FINGERPRINT_PATTERN.test(value);
}

/**
 * Derives a stable identifier from the browser's fingerprint. It is keyed per application and month, so
 * the same browser gets the same identifier only within a month, and the raw fingerprint is never stored.
 */
export function fingerprintVisitorId(applicationId: string, fingerprint: string, now: Date = new Date()): string {
  return crypto
    .createHmac("sha256", fingerprintSecret())
    .update(`${applicationId}:${monthKey(now)}:${fingerprint.toLowerCase()}`)
    .digest("hex");
}

// ---------------------------------------------------------------------------
// Signed-in visitors who declined (or were never asked): aggregate only
// ---------------------------------------------------------------------------

export function signedInCountKey(applicationId: string, month: string): string {
  return `consent:signedin:${applicationId}:${month}`;
}

/**
 * Adds a signed-in visitor who declined or wasn't asked to this month's aggregate. Only a hash of the
 * account id is stored, inside a HyperLogLog, so no individual is recorded. Fails open like the other count.
 */
export async function recordSignedInVisitor(applicationId: string, userId: string, now: Date = new Date()): Promise<boolean> {
  const key = signedInCountKey(applicationId, monthKey(now));
  const member = crypto.createHash("sha256").update(`${applicationId}:${userId}`).digest("hex");
  try {
    await valkey.pfadd(key, member);
    await valkey.expire(key, VALKEY_KEY_TTL_SECONDS);
    return true;
  } catch (err) {
    console.warn("[Consent] Valkey unavailable, signed-in visitor not counted:", (err as Error).message);
    return false;
  }
}

/**
 * Monthly unique users for an application: consenting visitors plus signed-in visitors who declined or
 * weren't asked. A signed-in visitor who also accepted can be counted in both, since their identifier
 * and account hash differ. Null when Valkey is unavailable.
 */
export async function countMonthlyUniqueUsers(applicationId: string, now: Date = new Date()): Promise<number | null> {
  const month = monthKey(now);
  try {
    return await valkey.pfcount(visitorCountKey(applicationId, month), signedInCountKey(applicationId, month));
  } catch {
    return null;
  }
}
