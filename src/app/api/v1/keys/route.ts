import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { hashToken } from "@/lib/token";
import { isDomainAllowed, listSigningKeys } from "@/lib/signing-keys";
import { isValidDomain } from "@/lib/caller-allowlist";

function err(status: number, code: string, message: string) {
  return NextResponse.json({ error: code, message }, { status });
}

/** GET /api/v1/keys?domain=... — list signing keys for a domain. */
export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const domain = searchParams.get("domain");
  if (!domain || !isValidDomain(domain.trim())) {
    return err(400, "invalid_domain", "domain query parameter is required and must be a valid hostname");
  }

  const normalizedDomain = domain.trim().toLowerCase();
  if (!isDomainAllowed(token.allowedOrigins, normalizedDomain)) {
    return err(403, "domain_not_allowed", `Domain '${normalizedDomain}' is not on this API key's allowlist`);
  }

  try {
    const keys = await listSigningKeys(token.serviceId, normalizedDomain);
    return NextResponse.json({ keys });
  } catch (e) {
    console.error("[keys/list]", e);
    return err(500, "internal_error", "Failed to list signing keys");
  }
}
