import crypto from "node:crypto";
import { and, asc, eq, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import type { Config } from "../config";
import { ApiError } from "../lib/errors";
import { decryptAtRest, digestsEqual, encryptAtRest, newId, signPayload } from "../lib/crypto";
import { upsertLicense, type LicenseInput } from "./licensing";

export const OUTBOUND_EVENTS = ["license.updated", "license.revoked", "device.activated", "device.deactivated", "refresh.reused"] as const;
export type OutboundEvent = (typeof OUTBOUND_EVENTS)[number];

export interface WebhookCtx {
  db: Db;
  config: Config;
  now: () => Date;
  ip?: string | null;
}

/** Queues one delivery per active endpoint of the account. The same event id is reused on every retry. */
export async function publishEvent(ctx: WebhookCtx, accountId: string, type: OutboundEvent, data: Record<string, unknown>) {
  const endpoints = await ctx.db.query.webhookEndpoints.findMany({
    where: and(eq(t.webhookEndpoints.accountId, accountId), eq(t.webhookEndpoints.active, true)),
  });
  if (endpoints.length === 0) return;
  const eventId = newId("evt");
  const created = Math.floor(ctx.now().getTime() / 1000);
  await ctx.db.insert(t.webhookDeliveries).values(
    endpoints.map((e) => ({
      id: newId("whd"),
      endpointId: e.id,
      eventId,
      type,
      payload: { id: eventId, type, created, data },
      nextAttemptAt: ctx.now(),
    }))
  );
}

/** Creates an endpoint and returns its signing secret once. */
export async function createWebhookEndpoint(ctx: WebhookCtx, accountId: string, url: string) {
  const secret = `whsec_${crypto.randomBytes(32).toString("base64url")}`;
  const [row] = await ctx.db
    .insert(t.webhookEndpoints)
    .values({ id: newId("whe"), accountId, url, secretEnc: encryptAtRest(secret, ctx.config.webhookEncryptionKey) })
    .returning();
  return { id: row.id, url: row.url, secret };
}

const BACKOFF_SECONDS = [30, 120, 600, 3600, 6 * 3600];
const MAX_ATTEMPTS = 20;

/**
 * Sends due deliveries: POST JSON, Webhook-Id = event id, Webhook-Timestamp, and
 * Webhook-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">. Failures back off and retry.
 */
export async function dispatchDue(ctx: WebhookCtx, fetchImpl: typeof fetch = fetch, limit = 50): Promise<number> {
  const due = await ctx.db
    .select()
    .from(t.webhookDeliveries)
    .where(and(isNull(t.webhookDeliveries.deliveredAt), lte(t.webhookDeliveries.nextAttemptAt, ctx.now())))
    .orderBy(asc(t.webhookDeliveries.nextAttemptAt))
    .limit(limit);
  let sent = 0;
  for (const d of due) {
    const endpoint = await ctx.db.query.webhookEndpoints.findFirst({ where: eq(t.webhookEndpoints.id, d.endpointId) });
    if (!endpoint || !endpoint.active) continue;
    const secret = decryptAtRest(endpoint.secretEnc, ctx.config.webhookEncryptionKey);
    const body = JSON.stringify(d.payload);
    const timestamp = Math.floor(ctx.now().getTime() / 1000);
    try {
      const res = await fetchImpl(endpoint.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "webhook-id": d.eventId,
          "webhook-timestamp": String(timestamp),
          "webhook-signature": `t=${timestamp},v1=${signPayload(secret, timestamp, body)}`,
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        await ctx.db.update(t.webhookDeliveries).set({ deliveredAt: ctx.now(), attempts: d.attempts + 1, lastError: null }).where(eq(t.webhookDeliveries.id, d.id));
        sent += 1;
        continue;
      }
      await scheduleRetry(ctx, d.id, d.attempts, `HTTP ${res.status}`);
    } catch (err) {
      await scheduleRetry(ctx, d.id, d.attempts, err instanceof Error ? err.message : "request failed");
    }
  }
  return sent;
}

async function scheduleRetry(ctx: WebhookCtx, id: string, attempts: number, error: string) {
  const next = attempts + 1;
  const wait = BACKOFF_SECONDS[Math.min(attempts, BACKOFF_SECONDS.length - 1)] * 1000;
  await ctx.db
    .update(t.webhookDeliveries)
    .set({
      attempts: next,
      lastError: error,
      nextAttemptAt: next >= MAX_ATTEMPTS ? new Date(8.64e15) : new Date(ctx.now().getTime() + wait),
    })
    .where(eq(t.webhookDeliveries.id, id));
}

/** Parses "t=<unix>,v1=<hex>". */
export function parseSignatureHeader(header: string | undefined): { t: number; v1: string } | null {
  if (!header) return null;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const ts = Number(parts.t);
  if (!Number.isInteger(ts) || !parts.v1) return null;
  return { t: ts, v1: parts.v1 };
}

export interface InboundInput {
  endpointId: string | undefined;
  eventId: string | undefined;
  signature: string | undefined;
  rawBody: Buffer;
}

/**
 * Inbound vendor webhook. The account comes from the endpoint, never the body. The HMAC covers the
 * timestamp and the raw body; timestamps outside the tolerance are refused. A repeated event id is a no-op.
 */
export async function receiveVendorWebhook(ctx: WebhookCtx, input: InboundInput) {
  if (!input.endpointId || !input.eventId) throw new ApiError("invalid_signature", "missing webhook headers");
  const endpoint = await ctx.db.query.webhookEndpoints.findFirst({
    where: and(eq(t.webhookEndpoints.id, input.endpointId), eq(t.webhookEndpoints.active, true)),
  });
  if (!endpoint) throw new ApiError("invalid_signature", "unknown webhook endpoint");

  const sig = parseSignatureHeader(input.signature);
  if (!sig) throw new ApiError("invalid_signature", "missing or malformed signature");
  const now = Math.floor(ctx.now().getTime() / 1000);
  if (Math.abs(now - sig.t) > ctx.config.webhookTolerance) throw new ApiError("invalid_signature", "timestamp outside tolerance");
  const secret = decryptAtRest(endpoint.secretEnc, ctx.config.webhookEncryptionKey);
  const expected = signPayload(secret, sig.t, input.rawBody.toString("utf8"));
  if (!digestsEqual(expected, sig.v1)) throw new ApiError("invalid_signature", "signature does not match");

  let body: LicenseInput;
  try {
    body = JSON.parse(input.rawBody.toString("utf8")) as LicenseInput;
  } catch {
    throw new ApiError("bad_request", "body is not JSON");
  }

  const inserted = await ctx.db
    .insert(t.inboundWebhookEvents)
    .values({ id: newId("iwe"), accountId: endpoint.accountId, eventId: input.eventId })
    .onConflictDoNothing()
    .returning({ id: t.inboundWebhookEvents.id });
  if (inserted.length === 0) return { duplicate: true as const };

  try {
    const license = await upsertLicense({ db: ctx.db, config: ctx.config, now: ctx.now, ip: ctx.ip ?? null }, endpoint.accountId, body);
    return { duplicate: false as const, license_id: license.id };
  } catch (err) {
    // Let the vendor retry the same event: forget the id if we could not apply it.
    await ctx.db.delete(t.inboundWebhookEvents).where(eq(t.inboundWebhookEvents.id, inserted[0].id));
    throw err;
  }
}

