import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken } from "@/lib/token";
import { isDomainAllowed, parseRegistration, registerSigningKey } from "@/lib/signing-keys";
import { recordAudit } from "@/lib/audit";
import { listTokenServices } from "@/lib/token-services";

function err(status: number, code: string, message: string) {
  return NextResponse.json({ error: code, message }, { status });
}

/** POST /api/v1/keys/register — push an Ed25519 public key (used by `daywalker init` / `rotate`). */
export async function POST(request: Request) {
  const header = request.headers.get("authorization") || "";
  if (!/^bearer /i.test(header)) return err(401, "missing_api_key", "Authorization: Bearer <DAYWALKER_API_KEY> required");
  const apiKey = header.slice(7).trim();

  const token = apiKey ? await dataStore.findTokenByHash(hashToken(apiKey)) : null;
  if (
    !token ||
    token.deletedAt ||
    token.status !== "ACTIVE" ||
    (token.expiresAt && new Date(token.expiresAt).getTime() < Date.now())
  ) {
    return err(401, "invalid_api_key", "API key is invalid, revoked, or expired");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err(400, "invalid_json", "Request body must be valid JSON");
  }

  const parsed = parseRegistration(body);
  if (!parsed.ok) return err(400, parsed.code, parsed.message);

  // Optional: the service(s) this key will be used for (a comma-separated list is accepted). One API
  // key can cover several services, so fail early (rather than at the first signed request) when it
  // doesn't cover one of them.
  const requestedSlug = (body as { serviceSlug?: unknown }).serviceSlug;
  if (requestedSlug !== undefined && requestedSlug !== null && requestedSlug !== "") {
    const slugs =
      typeof requestedSlug === "string"
        ? requestedSlug.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean)
        : [];
    const covered = await listTokenServices(token);
    const coveredSlugs = new Set(covered.map((s) => s.slug));
    const missing = slugs.length === 0 ? [String(requestedSlug)] : slugs.filter((slug) => !coveredSlugs.has(slug));
    if (missing.length > 0) {
      return err(
        403,
        "service_not_covered",
        `This API key doesn't cover service '${missing.join("', '")}'. It covers: ${[...coveredSlugs].join(", ")}`
      );
    }
  }

  if (!isDomainAllowed(token.allowedOrigins, parsed.domain)) {
    return err(403, "domain_not_allowed", `Domain '${parsed.domain}' is not on this API key's allowlist`);
  }

  try {
    const record = await registerSigningKey(token.serviceId, parsed);
    try {
      await recordAudit({
        action: "SIGNING_KEY_REGISTERED",
        targetType: "service",
        targetId: token.serviceId,
        request,
        metadata: { keyId: parsed.keyId, domain: parsed.domain },
      });
    } catch {
      // audit is best-effort
    }
    return NextResponse.json(
      {
        id: record.id,
        serviceId: record.serviceId,
        keyId: record.keyId,
        domain: record.domain,
        algorithm: record.algorithm,
        status: record.status,
        createdAt: record.createdAt,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[keys/register]", e);
    return err(500, "internal_error", "Failed to register key");
  }
}
