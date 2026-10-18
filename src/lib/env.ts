/**
 * Centralised access to security-sensitive environment configuration.
 *
 * Secrets are resolved lazily (at call time, not import time) so `next build`
 * can run without production secrets present, while a misconfigured production
 * server fails loudly on first use instead of silently using a public default.
 */

const isProduction = process.env.NODE_ENV === "production";

// Development-only fallbacks. Never used when NODE_ENV=production.
const DEV_JWT_SECRET = "dev-only-insecure-jwt-secret-change-me";

function requireSecret(name: string, devFallback?: string, minLength = 32): string {
  const value = process.env[name];
  if (value && value.length >= minLength) {
    return value;
  }
  if (isProduction) {
    throw new Error(
      `[Config] ${name} must be set to a random value of at least ${minLength} characters in production`
    );
  }
  if (value) return value;
  if (devFallback !== undefined) return devFallback;
  throw new Error(`[Config] ${name} is not set`);
}

export function getJwtSecret(): string {
  return requireSecret("JWT_SECRET", DEV_JWT_SECRET);
}

/**
 * Key material for AES-256-GCM encryption of stored settings (e.g. Stripe keys).
 * Falls back to JWT_SECRET for backwards compatibility with existing encrypted rows.
 */
export function getEncryptionSecret(): string {
  if (process.env.ENCRYPTION_SECRET) {
    return requireSecret("ENCRYPTION_SECRET");
  }
  return getJwtSecret();
}

/**
 * Shared secret that billing providers must send in the `x-webhook-secret` header.
 */
export function getWebhookSecret(): string | null {
  const value = process.env.WEBHOOK_SECRET;
  return value && value.length > 0 ? value : null;
}

/**
 * The in-memory data fallback (used when PostgreSQL is unreachable) is a
 * development/test convenience only. In production a database outage must
 * surface as an error rather than serving from an ephemeral, per-instance store
 * that also contains well-known demo credentials.
 */
export function isMemoryFallbackEnabled(): boolean {
  return !isProduction;
}

export function getAppEnv(): string {
  return (process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || "local").trim().toLowerCase();
}

export function isLocalEnv(): boolean {
  return getAppEnv() === "local";
}

export function isProductionEnv(): boolean {
  return getAppEnv() === "production";
}

/**
 * Public base URL used to build links in emails and Stripe redirects.
 * Never derived from the request Host header (which callers control).
 */
export function getAppUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL;
  if (url) return url.replace(/\/+$/, "");
  if (isProduction) {
    throw new Error("[Config] NEXT_PUBLIC_APP_URL must be set in production");
  }
  return "http://localhost:3000";
}

/**
 * How to determine the real client IP behind proxies.
 *  - CLIENT_IP_HEADER: a header your edge proxy sets and clients cannot spoof
 *    (DigitalOcean App Platform: "do-connecting-ip", Cloudflare: "cf-connecting-ip").
 *  - TRUST_PROXY_HOPS: number of proxies that append to X-Forwarded-For (default 1).
 *    The client IP is taken that many entries from the right, ignoring anything
 *    the client itself prepended.
 */
export function getClientIpConfig(): { header: string | null; trustedHops: number } {
  const header = process.env.CLIENT_IP_HEADER?.trim().toLowerCase() || null;
  const hops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "1", 10);
  return { header, trustedHops: Number.isFinite(hops) && hops >= 0 ? hops : 1 };
}
