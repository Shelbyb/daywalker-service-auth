import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { verifyHttpSignature } from "@/lib/http-signature";
import { issueLease } from "@/lib/lease-keys";

const MIN_TTL = 3600;
const MAX_TTL = 86400;

const err = (status: number, code: string, message: string) =>
  NextResponse.json({ error: code, message }, { status });

/** POST /api/v1/leases/issue — signed (RFC 9421) request in, short-lived asymmetric JWT out. */
export async function POST(request: Request) {
  const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));

  const sig = await verifyHttpSignature(request, rawBody);
  if (sig.status === "absent") return err(401, "MISSING_SIGNATURE", "A signed RFC 9421 request is required");
  if (sig.status === "invalid") return err(sig.httpStatus, sig.code, sig.message);

  let ttlSeconds = MIN_TTL;
  if (rawBody.length > 0) {
    try {
      const body = JSON.parse(rawBody.toString("utf8"));
      if (body?.ttlSeconds !== undefined) {
        const n = Number(body.ttlSeconds);
        if (!Number.isFinite(n)) return err(400, "INVALID_REQUEST", "ttlSeconds must be a number");
        ttlSeconds = Math.min(MAX_TTL, Math.max(MIN_TTL, Math.floor(n)));
      }
    } catch {
      return err(400, "INVALID_REQUEST", "Request body must be valid JSON");
    }
  }

  const service = await dataStore.getServiceById(sig.serviceId);
  if (!service || !service.isActive) return err(403, "SERVICE_INACTIVE", "Service is not active");

  const { jwt, expiresAt } = await issueLease({
    sub: sig.tokenId,
    serviceSlug: service.slug,
    keyId: sig.keyId,
    limits: { perMinute: service.rateLimitPerMinute, perHour: service.rateLimitPerHour },
    features: { exclusiveTier: !!service.isExclusiveTier },
    ttlSeconds,
  });

  return NextResponse.json({ lease: jwt, tokenType: "JWT", expiresAt, jwksUri: "https://auth.daywalker.dev/.well-known/jwks.json" }, { status: 201 });
}
