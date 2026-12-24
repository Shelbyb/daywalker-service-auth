import type { PrismaClient } from "@prisma/client";
import { resolveClientIp } from "@/lib/auth";
import type { LicenseConfig } from "./config";
import { ApiError } from "./errors";
import { withIdempotency } from "@/lib/idempotency";
import { checkRateLimit, resetRateLimitsForTests } from "@/lib/rate-limit";
import { sha256 } from "./crypto";
import { authenticate } from "./auth";
import { publicJwksFromConfig } from "./signing";
import * as L from "./licensing";
import * as W from "./webhooks";

export interface LicenseDeps {
  db: PrismaClient;
  config: LicenseConfig;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

const MAX_BODY_BYTES = 64 * 1024;

/** Per-minute limits. Counted by the platform limiter, so they hold across instances (Valkey). */
const LIMITS = {
  activateIp: 30,
  activateKey: 10,
  refreshIp: 120,
  refreshDevice: 30,
} as const;

/** Throws rate_limited when the caller is over its limit for this bucket. */
async function limited(bucket: keyof typeof LIMITS, key: string): Promise<void> {
  const result = await checkRateLimit(`license:${bucket}:${key}`, LIMITS[bucket], 60);
  if (!result.allowed) throw new ApiError("rate_limited", "too many requests; try again later");
}

/** Clears the in-memory fallback counters. Tests use it between cases. */
export function resetLicenseRateLimits() {
  resetRateLimitsForTests();
}

const str = (body: Record<string, unknown>, field: string, max = 200, optional = false): string | undefined => {
  const v = body[field];
  if (v === undefined || v === null) {
    if (optional) return undefined;
    throw new ApiError("bad_request", `${field} is required`);
  }
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw new ApiError("bad_request", `${field} is not valid`);
  return v;
};

const obj = (body: unknown): Record<string, unknown> => {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError("bad_request", "body must be a JSON object");
  return body as Record<string, unknown>;
};

interface Call {
  deps: LicenseDeps;
  req: Request;
  params: Record<string, string>;
  body: unknown;
  raw: Buffer;
  ip: string | null;
  now: Date;
}

interface Route {
  method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE";
  path: string;
  pattern: RegExp;
  keys: string[];
  status?: number;
  run: (c: Call) => Promise<unknown>;
}

/**
 * Routes that honour Idempotency-Key. A retry replays the first response. Routes whose response returns a secret
 * (a license key, a webhook signing secret, a device's refresh token) do not store the body, so a retry is a 409.
 */
const IDEMPOTENT_ROUTES = new Map<string, { returnsSecret: boolean }>([
  ["PUT /api/v1/customers/:externalId", { returnsSecret: false }],
  ["PUT /api/v1/licenses", { returnsSecret: false }],
  ["POST /api/v1/licenses/:id/keys", { returnsSecret: true }],
  ["POST /api/v1/licenses/:id/revocations", { returnsSecret: false }],
  ["POST /api/v1/webhook-endpoints", { returnsSecret: true }],
  ["POST /api/v1/devices", { returnsSecret: true }],
]);

/** Turns "/api/v1/licenses/:id/keys" into a matcher. */
function route(method: Route["method"], path: string, run: Route["run"], status?: number): Route {
  const keys: string[] = [];
  const src = path.replace(/:(\w+)/g, (_, k: string) => {
    keys.push(k);
    return "([^/]+)";
  });
  return { method, path, pattern: new RegExp(`^${src}$`), keys, status, run };
}

const ctxOf = (c: Call): L.Ctx => ({ db: c.deps.db, config: c.deps.config, now: () => c.now, ip: c.ip });

const routes: Route[] = [
  route("GET", "/api/v1/health", async () => ({ ok: true })),
  route("GET", "/api/v1/jwks", async (c) => publicJwksFromConfig(c.deps.config)),

  // Vendor writes (secret key)
  route("PUT", "/api/v1/customers/:externalId", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    const body = obj(c.body ?? {});
    const email = body.email === undefined || body.email === null ? null : str(body, "email", 320);
    const row = await L.upsertCustomer(ctxOf(c), auth.accountId, c.params.externalId, email);
    return { id: row.id, external_id: row.externalId, email: row.email };
  }),

  route("PUT", "/api/v1/licenses", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    const body = obj(c.body ?? {});
    const features = Array.isArray(body.features) && body.features.every((f) => typeof f === "string") ? (body.features as string[]) : null;
    if (!features) throw new ApiError("bad_request", "features must be a list of strings");
    if (typeof body.seats !== "number" || !Number.isInteger(body.seats) || body.seats < 0) throw new ApiError("bad_request", "seats must be an integer");
    const license = await L.upsertLicense(ctxOf(c), auth.accountId, {
      product_id: str(body, "product_id")!,
      external_customer_id: str(body, "external_customer_id")!,
      external_subscription_id: str(body, "external_subscription_id", 200, true) ?? null,
      plan: str(body, "plan", 100)!,
      features,
      seats: body.seats,
      status: str(body, "status", 20)! as L.LicenseInput["status"],
      current_period_end: str(body, "current_period_end", 40)!,
    });
    return L.licenseSummary(license);
  }),

  route("POST", "/api/v1/licenses/:id/keys", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    return L.createLicenseKey(ctxOf(c), auth.accountId, c.params.id);
  }),

  route("POST", "/api/v1/licenses/:id/revocations", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    return L.revokeLicense(ctxOf(c), auth.accountId, c.params.id);
  }),

  route("DELETE", "/api/v1/licenses/:id/sessions", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    return L.logoutEverywhere(ctxOf(c), auth.accountId, c.params.id);
  }),

  route("PATCH", "/api/v1/devices/:id", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    // The only status a vendor may set is "deactivated": it frees the seat and ends that device's refresh.
    if (obj(c.body ?? {}).status !== "deactivated") throw new ApiError("bad_request", 'status must be "deactivated"');
    return L.deactivateDevice(ctxOf(c), auth.accountId, c.params.id);
  }),

  route("POST", "/api/v1/webhook-endpoints", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    const body = obj(c.body ?? {});
    const url = str(body, "url", 2000)!;
    if (!/^https:\/\//.test(url)) throw new ApiError("bad_request", "url must be https");
    return W.createWebhookEndpoint(ctxOf(c), auth.accountId, url);
  }, 201),

  // Web check and introspection (secret key)
  route("POST", "/api/v1/entitlement-checks", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    const body = obj(c.body ?? {});
    return L.checkEntitlement(ctxOf(c), auth.accountId, {
      product_id: str(body, "product_id")!,
      external_customer_id: str(body, "external_customer_id")!,
      feature: str(body, "feature", 200, true),
    });
  }),

  route("POST", "/api/v1/token-introspections", async (c) => {
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "secret");
    const body = obj(c.body ?? {});
    return L.introspect(ctxOf(c), auth.accountId, str(body, "entitlement", 8192)!);
  }),

  // Desktop (publishable key for activate, refresh token for refresh)
  route("POST", "/api/v1/devices", async (c) => {
    if (c.req.headers.get("origin")) throw new ApiError("browser_origin_not_allowed", "activation is for installed apps, not browsers");
    await limited("activateIp", `ip:${c.ip}`);
    const auth = await authenticate(c.deps.db, c.deps.config.keyPepper, c.req.headers.get("authorization"), "publishable");
    const body = obj(c.body ?? {});
    const licenseKey = str(body, "license_key", 64)!;
    await limited("activateKey", `key:${sha256(licenseKey.replace(/[\s-]/g, "").toUpperCase())}`);
    return L.activateDesktop(ctxOf(c), { productId: auth.productId!, accountId: auth.accountId }, {
      license_key: licenseKey,
      install_id: str(body, "install_id", 100)!,
      label: str(body, "label", 200, true) ?? null,
      app_version: str(body, "app_version", 50, true) ?? null,
      platform: str(body, "platform", 50, true) ?? null,
    });
  }, 201),

  route("POST", "/api/v1/refresh-tokens", async (c) => {
    await limited("refreshIp", `ip:${c.ip}`);
    const body = obj(c.body ?? {});
    const deviceId = str(body, "device_id", 100)!;
    await limited("refreshDevice", `dev:${deviceId}`);
    return L.refreshDesktop(ctxOf(c), {
      refresh_token: str(body, "refresh_token", 200)!,
      device_id: deviceId,
      install_id: str(body, "install_id", 100)!,
      app_version: str(body, "app_version", 50, true) ?? null,
    });
  }),

  // Inbound vendor webhook
  route("POST", "/api/v1/vendor-webhook-events", async (c) => {
    const h = c.req.headers;
    return W.receiveVendorWebhook(
      { ...ctxOf(c), ip: c.ip },
      {
        endpointId: h.get("x-webhook-endpoint") ?? undefined,
        eventId: h.get("webhook-id") ?? undefined,
        signature: h.get("webhook-signature") ?? undefined,
        rawBody: c.raw,
      }
    );
  }),
];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) return json(err.status, err.toBody());
  console.error("[License] unhandled error", err);
  return json(500, { error: { code: "internal", message: "internal error" } });
}

/**
 * Serves the license API under /api/v1. Each route authenticates its own caller. Behaviour matches the former
 * standalone service.
 */
export async function handleLicenseRequest(req: Request, deps: LicenseDeps): Promise<Response> {
  const path = new URL(req.url).pathname;
  const match = routes.find((r) => r.method === req.method && r.pattern.test(path));
  const idem = match && IDEMPOTENT_ROUTES.get(`${match.method} ${match.path}`);
  if (idem && req.headers.get("idempotency-key")) {
    return withIdempotency((r: Request, d: LicenseDeps) => serveLicense(r, d), { storeBody: !idem.returnsSecret })(req, deps);
  }
  return serveLicense(req, deps);
}

async function serveLicense(req: Request, deps: LicenseDeps): Promise<Response> {
  try {
    const rawPath = new URL(req.url).pathname;
    // The platform rewrites /.well-known/jwks.json to /api/v1/jwks (next.config.ts). Accept it directly too.
    const path = rawPath === "/.well-known/jwks.json" ? "/api/v1/jwks" : rawPath;
    const r = routes.find((candidate) => candidate.method === req.method && candidate.pattern.test(path));
    if (!r) return json(404, { error: { code: "not_found", message: "no such route" } });

    const params: Record<string, string> = {};
    const m = r.pattern.exec(path)!;
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));

    const raw = req.method === "GET" ? Buffer.alloc(0) : Buffer.from(await req.arrayBuffer());
    if (raw.length > MAX_BODY_BYTES) throw new ApiError("bad_request", "request could not be read");
    let body: unknown = {};
    if (raw.length > 0) {
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        throw new ApiError("bad_request", "body is not JSON");
      }
    }

    const now = deps.now ? deps.now() : new Date();
    const result = await r.run({ deps, req, params, body, raw, ip: resolveClientIp(req), now });
    return json(r.status ?? 200, result);
  } catch (err) {
    return errorResponse(err);
  }
}
