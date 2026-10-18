import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { verifyHttpSignature } from "@/lib/http-signature";
import { issueLease } from "@/lib/lease-keys";
import { resolveUsableServices } from "@/lib/token-services";

const MIN_TTL = 3600;
const MAX_TTL = 86400;
const MAX_REQUESTED_SERVICES = 50;

const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error: code, message, ...extra }, { status });

/**
 * POST /api/v1/leases/issue — signed (RFC 9421) request in, short-lived asymmetric JWT out.
 *
 * The lease lists every service the signing API key covers (`services`, also set as `aud`), so one
 * set of credentials serves all of a caller's services. Body (all optional):
 *  - `ttlSeconds`: lease lifetime, clamped to 1h-24h;
 *  - `services`: slugs to narrow the lease to (least privilege). Every slug must be one the key covers
 *    and may use right now, otherwise the request is refused rather than silently narrowed.
 */
export async function POST(request: Request) {
  const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));

  const sig = await verifyHttpSignature(request, rawBody);
  if (sig.status === "absent") return err(401, "MISSING_SIGNATURE", "A signed RFC 9421 request is required");
  if (sig.status === "invalid") return err(sig.httpStatus, sig.code, sig.message);

  let ttlSeconds = MIN_TTL;
  let requestedSlugs: string[] | null = null;
  if (rawBody.length > 0) {
    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody.toString("utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      body = parsed as Record<string, unknown>;
    } catch {
      return err(400, "INVALID_REQUEST", "Request body must be a JSON object");
    }
    if (body.ttlSeconds !== undefined) {
      const n = Number(body.ttlSeconds);
      if (!Number.isFinite(n)) return err(400, "INVALID_REQUEST", "ttlSeconds must be a number");
      ttlSeconds = Math.min(MAX_TTL, Math.max(MIN_TTL, Math.floor(n)));
    }
    if (body.services !== undefined) {
      const list = body.services;
      if (
        !Array.isArray(list) ||
        list.length === 0 ||
        list.length > MAX_REQUESTED_SERVICES ||
        !list.every((v) => typeof v === "string" && v.trim())
      ) {
        return err(400, "INVALID_REQUEST", "services must be a non-empty array of service slugs");
      }
      requestedSlugs = Array.from(new Set(list.map((v: string) => v.trim().toLowerCase())));
    }
  }

  const token = await dataStore.getTokenById(sig.tokenId);
  if (!token || token.status !== "ACTIVE") return err(401, "INVALID_API_KEY", "API key is invalid, revoked, or expired");

  const { usable, excluded } = await resolveUsableServices(token);
  let granted = usable;
  if (requestedSlugs) {
    const usableSlugs = new Set(usable.map((s) => s.slug));
    const denied = requestedSlugs.filter((slug) => !usableSlugs.has(slug));
    if (denied.length > 0) {
      return err(403, "SERVICE_NOT_GRANTED", `This API key can't be used for: ${denied.join(", ")}`, {
        services: usable.map((s) => s.slug),
      });
    }
    granted = usable.filter((s) => requestedSlugs!.includes(s.slug));
  }
  if (granted.length === 0) {
    return err(403, "SERVICE_INACTIVE", "None of this API key's services are active", {
      unavailable: excluded.map((e) => ({ service: e.slug, reason: e.reason })),
    });
  }

  const { jwt, expiresAt } = await issueLease({
    sub: sig.tokenId,
    keyId: sig.keyId,
    domain: sig.domain,
    services: granted.map((service) => ({
      slug: service.slug,
      limits: { perMinute: service.rateLimitPerMinute, perHour: service.rateLimitPerHour },
      features: { exclusiveTier: !!service.isExclusiveTier },
    })),
    ttlSeconds,
  });

  return NextResponse.json(
    {
      lease: jwt,
      tokenType: "JWT",
      expiresAt,
      services: granted.map((s) => s.slug),
      jwksUri: "https://auth.daywalker.dev/.well-known/jwks.json",
    },
    { status: 201 }
  );
}
