import Fastify, { type FastifyInstance } from "fastify";

import type { Config } from "./config";
import type { Db } from "./db/client";

import { ApiError } from "./lib/errors";
import { RateLimiter } from "./lib/ratelimit";
import { publicJwksFromConfig } from "./lib/signing";
import { authenticate, clientIp } from "./auth";
import * as L from "./services/licensing";
import * as W from "./services/webhooks";

export interface Deps {
  db: Db;
  config: Config;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: Buffer;
  }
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

/** Builds the HTTP app. No CORS plugin is registered: browsers are refused everywhere, and activate refuses Origin. */
export function buildApp(deps: Deps): FastifyInstance {
  const app = Fastify({
    logger: {
      // Never log credentials. Bodies are not logged at all.
      redact: ["req.headers.authorization", 'req.headers["webhook-signature"]', "req.headers.cookie"],
    },
    bodyLimit: 64 * 1024,
  });
  const now = deps.now ?? (() => new Date());
  const ctx = (ip: string | null): L.Ctx => ({ db: deps.db, config: deps.config, now, ip });
  const wctx = { db: deps.db, config: deps.config, now };

  // Keep the raw bytes for webhook signature checks.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    req.rawBody = body as Buffer;
    try {
      done(null, body.length ? JSON.parse(body.toString("utf8")) : {});
    } catch {
      done(new ApiError("bad_request", "body is not JSON"), undefined);
    }
  });

  const activateByIp = new RateLimiter(30, 60_000);
  const activateByKey = new RateLimiter(10, 60_000);
  const refreshByIp = new RateLimiter(120, 60_000);
  const refreshByDevice = new RateLimiter(30, 60_000);
  const limited = (ok: boolean) => {
    if (!ok) throw new ApiError("rate_limited", "too many requests; try again later");
  };

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof ApiError) return reply.code(err.status).send(err.toBody());
    const e = err as { statusCode?: number; code?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: { code: "bad_request", message: "request could not be read" } });
    }
    app.log.error({ code: e.code }, "unhandled error");
    return reply.code(500).send({ error: { code: "internal", message: "internal error" } });
  });

  app.get("/.well-known/jwks.json", async () => publicJwksFromConfig(deps.config));

  // --- Vendor writes (secret key) ---------------------------------------------------------------

  app.put("/v1/customers/:externalId", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const { externalId } = req.params as { externalId: string };
    const body = obj(req.body ?? {});
    const email = body.email === undefined || body.email === null ? null : str(body, "email", 320);
    const row = await L.upsertCustomer(ctx(clientIp(req)), auth.accountId, externalId, email);
    return { id: row.id, external_id: row.externalId, email: row.email };
  });

  app.put("/v1/licenses", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const body = obj(req.body ?? {});
    const features = Array.isArray(body.features) && body.features.every((f) => typeof f === "string") ? (body.features as string[]) : null;
    if (!features) throw new ApiError("bad_request", "features must be a list of strings");
    if (typeof body.seats !== "number" || !Number.isInteger(body.seats) || body.seats < 0) throw new ApiError("bad_request", "seats must be an integer");
    const license = await L.upsertLicense(ctx(clientIp(req)), auth.accountId, {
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
  });

  app.post("/v1/licenses/:id/keys", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const { id } = req.params as { id: string };
    return L.createLicenseKey(ctx(clientIp(req)), auth.accountId, id);
  });

  app.post("/v1/licenses/:id/revoke", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const { id } = req.params as { id: string };
    return L.revokeLicense(ctx(clientIp(req)), auth.accountId, id);
  });

  app.post("/v1/licenses/:id/logout-everywhere", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const { id } = req.params as { id: string };
    return L.logoutEverywhere(ctx(clientIp(req)), auth.accountId, id);
  });

  app.post("/v1/devices/:id/deactivate", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const { id } = req.params as { id: string };
    return L.deactivateDevice(ctx(clientIp(req)), auth.accountId, id);
  });

  app.post("/v1/webhook-endpoints", async (req, reply) => {
    const auth = await authenticate(deps.db, req, "secret");
    const body = obj(req.body ?? {});
    const url = str(body, "url", 2000)!;
    if (!/^https:\/\//.test(url)) throw new ApiError("bad_request", "url must be https");
    const created = await W.createWebhookEndpoint(wctx, auth.accountId, url);
    return reply.code(201).send(created);
  });

  // --- Web check and introspection (secret key) ----------------------------------------------------

  app.post("/v1/entitlements/check", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const body = obj(req.body ?? {});
    return L.checkEntitlement(ctx(clientIp(req)), auth.accountId, {
      product_id: str(body, "product_id")!,
      external_customer_id: str(body, "external_customer_id")!,
      feature: str(body, "feature", 200, true),
    });
  });

  app.post("/v1/entitlements/introspect", async (req) => {
    const auth = await authenticate(deps.db, req, "secret");
    const body = obj(req.body ?? {});
    return L.introspect(ctx(clientIp(req)), auth.accountId, str(body, "entitlement", 8192)!);
  });

  // --- Desktop (publishable key for activate, refresh token for refresh) ----------------------------

  app.post("/v1/devices/activate", async (req, reply) => {
    if (req.headers.origin) throw new ApiError("browser_origin_not_allowed", "activation is for installed apps, not browsers");
    const ip = clientIp(req);
    limited(activateByIp.hit(`ip:${ip}`));
    const auth = await authenticate(deps.db, req, "publishable");
    const body = obj(req.body ?? {});
    const licenseKey = str(body, "license_key", 64)!;
    limited(activateByKey.hit(`key:${licenseKey.replace(/[\s-]/g, "").toUpperCase()}`));
    const result = await L.activateDesktop(ctx(ip), { productId: auth.productId!, accountId: auth.accountId }, {
      license_key: licenseKey,
      install_id: str(body, "install_id", 100)!,
      label: str(body, "label", 200, true) ?? null,
      app_version: str(body, "app_version", 50, true) ?? null,
      platform: str(body, "platform", 50, true) ?? null,
    });
    return reply.code(201).send(result);
  });

  app.post("/v1/licenses/refresh", async (req) => {
    const ip = clientIp(req);
    limited(refreshByIp.hit(`ip:${ip}`));
    const body = obj(req.body ?? {});
    const deviceId = str(body, "device_id", 100)!;
    limited(refreshByDevice.hit(`dev:${deviceId}`));
    return L.refreshDesktop(ctx(ip), {
      refresh_token: str(body, "refresh_token", 200)!,
      device_id: deviceId,
      install_id: str(body, "install_id", 100)!,
      app_version: str(body, "app_version", 50, true) ?? null,
    });
  });

  // --- Inbound vendor webhook ----------------------------------------------------------------------

  app.post("/v1/webhooks/vendor", async (req) => {
    const headers = req.headers;
    return W.receiveVendorWebhook(
      { ...wctx, ip: clientIp(req) },
      {
        endpointId: headers["x-webhook-endpoint"] as string | undefined,
        eventId: headers["webhook-id"] as string | undefined,
        signature: headers["webhook-signature"] as string | undefined,
        rawBody: req.rawBody ?? Buffer.alloc(0),
      }
    );
  });

  app.get("/v1/health", async () => ({ ok: true }));

  return app;
}
