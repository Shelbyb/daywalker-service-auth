import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken } from "@/lib/token";
import { isDomainAllowed, revokeSigningKey } from "@/lib/signing-keys";
import prisma from "@/lib/prisma";

function err(status: number, code: string, message: string) {
  return NextResponse.json({ error: code, message }, { status });
}

interface Params {
  params: Promise<{ keyId: string }>;
}

/** DELETE /api/v1/keys/{keyId} — revoke a signing key and end any OAuth sessions bound to it. */
export async function DELETE(request: Request, { params }: Params) {
  const header = request.headers.get("authorization") || "";
  if (!/^bearer /i.test(header)) {
    return err(401, "missing_api_key", "Authorization: Bearer <DAYWALKER_API_KEY> required");
  }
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

  const { keyId } = await params;
  if (!keyId) {
    return err(400, "invalid_key_id", "keyId path parameter is required");
  }

  const key = await prisma.serviceSigningKey.findFirst({
    where: { serviceId: token.serviceId, keyId },
  });

  if (!key) {
    return err(404, "key_not_found", `Signing key '${keyId}' not found for this service`);
  }

  if (!isDomainAllowed(token.allowedOrigins, key.domain)) {
    return err(403, "domain_not_allowed", `Domain '${key.domain}' is not on this API key's allowlist`);
  }

  try {
    await revokeSigningKey(token.serviceId, keyId, request);
    return NextResponse.json({ success: true, message: `Signing key '${keyId}' revoked successfully` });
  } catch (e) {
    console.error("[keys/revoke]", e);
    return err(500, "internal_error", "Failed to revoke signing key");
  }
}
