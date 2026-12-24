import crypto from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { LicenseConfig } from "./config";
import { ApiError } from "./errors";
import { encryptData, decryptData } from "@/lib/encryption";
import { decryptAtRest, digestsEqual, newId, signPayload } from "./crypto";
import { upsertLicense, type LicenseInput } from "./licensing";

export const OUTBOUND_EVENTS = ["license.updated", "license.revoked", "device.activated", "device.deactivated", "refresh.reused"] as const;
export type OutboundEvent = (typeof OUTBOUND_EVENTS)[number];

/**
 * Webhook signing secrets now use the platform's encryptData (one key source, one format). Rows written before
 * the merge hold the older `iv.tag.data` base64url form under the separate webhook key; they are read with
 * that key until upgradeLegacyWebhookSecrets rewrites them.
 */
export function openWebhookSecret(stored: string, legacyKey: Buffer): string {
  return stored.split(".").length === 3 ? decryptAtRest(stored, legacyKey) : decryptData(stored);
}

/** Rewrites legacy-format webhook secrets with encryptData. Idempotent: rows already upgraded are skipped. */
export async function upgradeLegacyWebhookSecrets(db: PrismaClient, legacyKey: Buffer): Promise<number> {
  const legacy = await db.licenseWebhookEndpoint.findMany({ where: { secretEnc: { contains: "." } }, select: { id: true, secretEnc: true } });
  for (const row of legacy) {
    const plaintext = decryptAtRest(row.secretEnc, legacyKey);
    await db.licenseWebhookEndpoint.update({ where: { id: row.id }, data: { secretEnc: encryptData(plaintext) } });
  }
  return legacy.length;
}

export interface WebhookCtx {
  db: PrismaClient;
  config: LicenseConfig;
  now: () => Date;
  ip?: string | null;
}

/** Queues one delivery per active endpoint of the account. The same event id is reused on every retry. */
export async function publishEvent(ctx: WebhookCtx, accountId: string, type: OutboundEvent, data: Record<string, unknown>) {
  const endpoints = await ctx.db.licenseWebhookEndpoint.findMany({ where: { accountId, active: true } });
  if (endpoints.length === 0) return;
  const eventId = newId("evt");
  const created = Math.floor(ctx.now().getTime() / 1000);
  await ctx.db.licenseWebhookDelivery.createMany({
    data: endpoints.map((e) => ({
      id: newId("whd"),
      endpointId: e.id,
      eventId,
      type,
      payload: { id: eventId, type, created, data } as Prisma.InputJsonValue,
      nextAttemptAt: ctx.now(),
    })),
  });
}

/** Creates an endpoint and returns its signing secret once. */
export async function createWebhookEndpoint(ctx: WebhookCtx, accountId: string, url: string) {
  const secret = `whsec_${crypto.randomBytes(32).toString("base64url")}`;
  const row = await ctx.db.licenseWebhookEndpoint.create({
    data: { id: newId("whe"), accountId, url, secretEnc: encryptData(secret) },
  });
  return { id: row.id, url: row.url, secret };
}

const BACKOFF_SECONDS = [30, 120, 600, 3600, 6 * 3600];
export const MAX_ATTEMPTS = 20;

/**
 * Sends due deliveries: POST JSON, Webhook-Id = event id, Webhook-Timestamp, and
 * Webhook-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">. Failures back off and retry.
 */
/** How long an instance holds a delivery while it sends it. Longer than the request timeout. */
const CLAIM_SECONDS = 60;

/**
 * Sends due deliveries. Several instances may run this at once: each one claims its rows in a single
 * statement with FOR UPDATE SKIP LOCKED and a lease, so a delivery is sent by one instance at a time.
 */
export async function dispatchDue(ctx: WebhookCtx, fetchImpl: typeof fetch = fetch, limit = 50): Promise<number> {
  const now = ctx.now();
  const leaseEnd = new Date(now.getTime() + CLAIM_SECONDS * 1000);
  const claimed = await ctx.db.$queryRaw<{ id: string }[]>`
    UPDATE license_webhook_deliveries
    SET claimed_until = ${leaseEnd}
    WHERE id IN (
      SELECT id FROM license_webhook_deliveries
      WHERE delivered_at IS NULL
        AND next_attempt_at <= ${now}
        AND (claimed_until IS NULL OR claimed_until < ${now})
      ORDER BY next_attempt_at ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  if (claimed.length === 0) return 0;

  const due = await ctx.db.licenseWebhookDelivery.findMany({
    where: { id: { in: claimed.map((c) => c.id) } },
    orderBy: { nextAttemptAt: "asc" },
  });
  let sent = 0;
  for (const d of due) {
    const endpoint = await ctx.db.licenseWebhookEndpoint.findUnique({ where: { id: d.endpointId } });
    if (!endpoint || !endpoint.active) {
      await ctx.db.licenseWebhookDelivery.update({ where: { id: d.id }, data: { claimedUntil: null } });
      continue;
    }
    const secret = openWebhookSecret(endpoint.secretEnc, ctx.config.webhookEncryptionKey);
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
        await ctx.db.licenseWebhookDelivery.update({
          where: { id: d.id },
          data: { deliveredAt: ctx.now(), attempts: d.attempts + 1, lastError: null, claimedUntil: null },
        });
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
  await ctx.db.licenseWebhookDelivery.update({
    where: { id },
    data: {
      attempts: next,
      lastError: error,
      nextAttemptAt: next >= MAX_ATTEMPTS ? new Date(8.64e15) : new Date(ctx.now().getTime() + wait),
      claimedUntil: null,
    },
  });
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
  const endpoint = await ctx.db.licenseWebhookEndpoint.findFirst({ where: { id: input.endpointId, active: true } });
  if (!endpoint) throw new ApiError("invalid_signature", "unknown webhook endpoint");

  const sig = parseSignatureHeader(input.signature);
  if (!sig) throw new ApiError("invalid_signature", "missing or malformed signature");
  const now = Math.floor(ctx.now().getTime() / 1000);
  if (Math.abs(now - sig.t) > ctx.config.webhookTolerance) throw new ApiError("invalid_signature", "timestamp outside tolerance");
  const secret = openWebhookSecret(endpoint.secretEnc, ctx.config.webhookEncryptionKey);
  const expected = signPayload(secret, sig.t, input.rawBody.toString("utf8"));
  if (!digestsEqual(expected, sig.v1)) throw new ApiError("invalid_signature", "signature does not match");

  let body: LicenseInput;
  try {
    body = JSON.parse(input.rawBody.toString("utf8")) as LicenseInput;
  } catch {
    throw new ApiError("bad_request", "body is not JSON");
  }

  const rowId = newId("iwe");
  const inserted = await ctx.db.licenseInboundWebhookEvent.createMany({
    data: [{ id: rowId, accountId: endpoint.accountId, eventId: input.eventId }],
    skipDuplicates: true,
  });
  if (inserted.count === 0) return { duplicate: true as const };

  try {
    const license = await upsertLicense({ db: ctx.db, config: ctx.config, now: ctx.now, ip: ctx.ip ?? null }, endpoint.accountId, body);
    return { duplicate: false as const, license_id: license.id };
  } catch (err) {
    // Let the vendor retry the same event: forget the id if we could not apply it.
    await ctx.db.licenseInboundWebhookEvent.deleteMany({ where: { id: rowId } });
    throw err;
  }
}
