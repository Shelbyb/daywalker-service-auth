/**
 * Server SDK for a vendor's backend. Authenticates with the secret key, which must never reach a browser
 * or a desktop app. Verifies entitlements locally with the public keys, or asks the service to introspect.
 */
import crypto from "node:crypto";
import { verify, type EntitlementClaims, type PublicJwks } from "@daywalker/license-tokens";

export interface ServerLicenseOptions {
  baseUrl: string;
  secretKey: string;
  productId: string;
  issuer: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

export class ServerLicenseError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

export class ServerLicense {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private jwksCache: { at: number; keys: PublicJwks } | null = null;

  constructor(private readonly opts: ServerLicenseOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.now = opts.now ?? (() => new Date());
  }

  private async call<T>(method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${this.opts.baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.opts.secretKey}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } & Record<string, unknown> } & T;
    if (!res.ok) {
      const { code = `http_${res.status}`, message = "request failed", ...details } = json.error ?? {};
      throw new ServerLicenseError(res.status, code, message, details);
    }
    return json as T;
  }

  upsertCustomer(externalId: string, email?: string) {
    return this.call("PUT", `/api/v1/customers/${encodeURIComponent(externalId)}`, email === undefined ? {} : { email });
  }

  upsertLicense(input: {
    externalCustomerId: string;
    externalSubscriptionId?: string | null;
    plan: string;
    features: string[];
    seats: number;
    status: "active" | "past_due" | "canceled" | "revoked";
    currentPeriodEnd: Date;
  }) {
    return this.call("PUT", "/api/v1/licenses", {
      product_id: this.opts.productId,
      external_customer_id: input.externalCustomerId,
      external_subscription_id: input.externalSubscriptionId ?? null,
      plan: input.plan,
      features: input.features,
      seats: input.seats,
      status: input.status,
      current_period_end: input.currentPeriodEnd.toISOString(),
    });
  }

  /** Web check. Returns the license and a web entitlement (JWS) for offline use until its exp. */
  check(externalCustomerId: string, feature?: string) {
    return this.call<{ license: unknown; entitlement: string }>("POST", "/api/v1/entitlement-checks", {
      product_id: this.opts.productId,
      external_customer_id: externalCustomerId,
      ...(feature ? { feature } : {}),
    });
  }

  createLicenseKey(licenseId: string) {
    return this.call<{ id: string; license_key: string; last_four: string }>("POST", `/api/v1/licenses/${licenseId}/keys`);
  }

  revoke(licenseId: string) {
    return this.call("POST", `/api/v1/licenses/${licenseId}/revocations`);
  }

  logoutEverywhere(licenseId: string) {
    return this.call("DELETE", `/api/v1/licenses/${licenseId}/sessions`);
  }

  deactivateDevice(deviceId: string) {
    return this.call("PATCH", `/api/v1/devices/${deviceId}`, { status: "deactivated" });
  }

  /** Asks the service whether a desktop entitlement is still good: signature, status, grace, epoch, device. */
  introspect(entitlement: string) {
    return this.call<{ license: unknown; device_id?: string }>("POST", "/api/v1/token-introspections", { entitlement });
  }

  /** Public keys, cached for an hour. */
  async jwks(): Promise<PublicJwks> {
    if (this.jwksCache && this.now().getTime() - this.jwksCache.at < 3600_000) return this.jwksCache.keys;
    const res = await this.fetchImpl(`${this.opts.baseUrl}/.well-known/jwks.json`);
    if (!res.ok) throw new ServerLicenseError(res.status, "jwks_unavailable", "could not load public keys");
    const keys = (await res.json()) as PublicJwks;
    this.jwksCache = { at: this.now().getTime(), keys };
    return keys;
  }

  /** Verifies locally with the public keys. Use it for web entitlements between checks. */
  async verifyLocally(entitlement: string, options: { requireDevice?: boolean } = {}): Promise<EntitlementClaims | null> {
    const result = await verify(entitlement, {
      jwks: await this.jwks(),
      issuer: this.opts.issuer,
      audience: this.opts.productId,
      requireDevice: options.requireDevice,
      now: this.now(),
    });
    return result.ok ? result.claims : null;
  }
}

/**
 * Verifies a webhook this service sent to the vendor. Pass the raw body, and the Webhook-Timestamp and
 * Webhook-Signature headers. Compares in constant time and enforces a five-minute tolerance.
 */
export function verifyWebhookSignature(
  secret: string,
  rawBody: string,
  headers: { timestamp?: string; signature?: string },
  options: { now?: Date; toleranceSeconds?: number } = {}
): boolean {
  const ts = Number(headers.timestamp);
  const parts = Object.fromEntries((headers.signature ?? "").split(",").map((p) => p.split("=") as [string, string]));
  if (!Number.isInteger(ts) || !parts.v1) return false;
  const now = Math.floor((options.now ?? new Date()).getTime() / 1000);
  if (Math.abs(now - ts) > (options.toleranceSeconds ?? 300)) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(parts.v1, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
