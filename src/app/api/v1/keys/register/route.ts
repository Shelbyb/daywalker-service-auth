import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken } from "@/lib/token";
import { isDomainAllowed, parseRegistration, registerSigningKey } from "@/lib/signing-keys";
import { recordAudit } from "@/lib/audit";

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

  if (!isDomainAllowed(token.allowedOrigins, parsed.domain)) {
    return err(403, "domain_not_allowed", `Domain '${parsed.domain}' is not on this API key's allowlist`);
  }

  try {
    const result = await registerSigningKey(token.id, token.serviceId, parsed, request);
    if ("code" in result) {
      return err(result.status, result.code, result.message);
    }
    const record = result.record;
    return NextResponse.json(
      {
        id: record.id,
        serviceId: record.serviceId,
        keyId: record.keyId,
        domain: record.domain,
        algorithm: record.algorithm,
        status: record.status,
        instanceId: record.instanceId ?? null,
        expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
        lastUsedAt: record.lastUsedAt ? record.lastUsedAt.toISOString() : null,
        createdAt: record.createdAt,
      },
      { status: result.status }
    );
  } catch (e) {
    console.error("[keys/register]", e);
    return err(500, "internal_error", "Failed to register key");
  }
}
