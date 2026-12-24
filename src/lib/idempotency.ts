import crypto from "crypto";
import prisma from "@/lib/prisma";
import { resolveClientIp } from "@/lib/auth";

/**
 * Idempotency-Key support for create requests.
 * - Same key + same request: the stored response is replayed, nothing runs twice.
 * - Same key + different request: 422, so a key can't be reused for another action.
 * - Same key while the first request is still running: 409, so a concurrent retry can't duplicate it.
 * - Server errors (5xx) and thrown errors release the key, so the client can retry.
 * Keys are scoped to the caller's credential and expire after 24 hours.
 */

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export function idempotencyScope(request: Request): string {
  const auth = request.headers.get("authorization") ?? "";
  if (auth) return crypto.createHash("sha256").update(auth).digest("hex");
  // Use the same resolver as rate limits, so a caller can't choose its scope by setting headers.
  return `ip:${resolveClientIp(request)}`;
}

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * Stored in place of a response body when the response carried a secret (a key, a client secret or a webhook
 * signing secret). Such a body is never written to the database. A retry is answered with 409 instead of a replay.
 */
export const RESPONSE_NOT_STORED = '{"error":"Conflict","message":"The first response contained a secret and was not stored. Check the first response, or create a new resource."}';

export interface IdempotencyOptions {
  /** Set false when the response contains a secret. Default true. */
  storeBody?: boolean;
}

/** Wraps a POST handler. Requests without an Idempotency-Key pass through unchanged. */
export function withIdempotency<C = unknown>(
  handler: (request: Request, ctx: C) => Promise<Response>,
  options: IdempotencyOptions = {}
) {
  const storeBody = options.storeBody ?? true;
  return async (request: Request, ctx?: C): Promise<Response> => {
    const key = request.headers.get("idempotency-key");
    if (!key) return handler(request, ctx as C);
    if (key.length > 255) return jsonResponse(400, { error: "Bad Request", message: "Idempotency-Key is too long" });

    const scope = idempotencyScope(request);
    const route = new URL(request.url).pathname;
    const bodyText = await request.clone().text();
    const requestHash = crypto.createHash("sha256").update(`${request.method} ${route}\n${bodyText}`).digest("hex");

    const existing = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
    if (existing && existing.expiresAt.getTime() < Date.now()) {
      await prisma.idempotencyKey.delete({ where: { id: existing.id } }).catch(() => undefined);
    } else if (existing) {
      return replay(existing, requestHash);
    }

    let claimed;
    try {
      claimed = await prisma.idempotencyKey.create({
        data: { scope, key, route, requestHash, expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) },
      });
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err;
      const raced = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
      if (!raced) return jsonResponse(409, { error: "Conflict", message: "Request with this Idempotency-Key is in progress" });
      return replay(raced, requestHash);
    }

    let response: Response;
    try {
      response = await handler(request, ctx as C);
    } catch (err) {
      await prisma.idempotencyKey.delete({ where: { id: claimed.id } }).catch(() => undefined);
      throw err;
    }

    if (response.status >= 500) {
      await prisma.idempotencyKey.delete({ where: { id: claimed.id } }).catch(() => undefined);
      return response;
    }

    const responseBody = storeBody ? await response.clone().text() : RESPONSE_NOT_STORED;
    await prisma.idempotencyKey.update({
      where: { id: claimed.id },
      data: { responseStatus: response.status, responseBody },
    });
    return response;
  };
}

function replay(
  row: { requestHash: string; responseStatus: number | null; responseBody: string | null },
  requestHash: string
): Response {
  if (row.requestHash !== requestHash) {
    return jsonResponse(422, { error: "Unprocessable Entity", message: "This Idempotency-Key was already used for a different request" });
  }
  if (row.responseStatus === null || row.responseBody === null) {
    return jsonResponse(409, { error: "Conflict", message: "Request with this Idempotency-Key is in progress" });
  }
  if (row.responseBody === RESPONSE_NOT_STORED) {
    return new Response(RESPONSE_NOT_STORED, { status: 409, headers: { "Content-Type": "application/json", "Idempotent-Replayed": "true" } });
  }
  return new Response(row.responseBody, {
    status: row.responseStatus,
    headers: { "Content-Type": "application/json", "Idempotent-Replayed": "true" },
  });
}
