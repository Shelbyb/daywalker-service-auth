import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { dataStore, type ApiTokenData } from "@/lib/data-store";
import { verifyHttpSignature } from "@/lib/http-signature";
import { verifyCaller } from "@/lib/caller-allowlist";
import { resolveSigningKey } from "@/lib/signing-keys";
import { resolveUsableServices } from "@/lib/token-services";
import { createFamily, rotateFamily } from "@/lib/refresh-families";
import { verifyDpopProof } from "@/lib/dpop";
import { resolveClientIp } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getOrGenerateServiceSecret, deriveLicenseKey } from "@/lib/service-license";
import {
  ACCESS_TTL_DEFAULT,
  ACCESS_TTL_MAX,
  ACCESS_TTL_MIN,
  REFRESH_TTL,
  issueAccessToken,
  issueRefreshToken,
  verifyRefreshToken,
} from "@/lib/access-tokens";

const MAX_REQUESTED_SERVICES = 50;

const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error: code, message, ...extra }, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });

function parseBody(rawBody: Buffer, contentType: string): Record<string, unknown> | null {
  if (rawBody.length === 0) return {};
  const text = rawBody.toString("utf8");
  if (contentType.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(text));
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** `scope` is the OAuth 2.0 spelling: space-delimited service slugs. */
function parseScope(value: unknown): string[] | null | "invalid" {
  if (value === undefined || value === "") return null;
  const list = typeof value === "string" ? value.split(/\s+/) : value;
  if (!Array.isArray(list) || !list.every((v) => typeof v === "string")) return "invalid";
  const slugs = Array.from(new Set(list.map((v: string) => v.trim().toLowerCase()).filter(Boolean)));
  return slugs.length === 0 || slugs.length > MAX_REQUESTED_SERVICES ? "invalid" : slugs;
}

const isLive = (t: ApiTokenData | null): t is ApiTokenData =>
  !!t && t.status === "ACTIVE" && !(t.expiresAt && new Date(t.expiresAt).getTime() < Date.now());

/**
 * POST /api/v1/oauth/token — OAuth 2.0 token endpoint (RFC 6749 §4.4 client credentials, §6 refresh).
 *
 * `grant_type=client_credentials`: the client's API key (Bearer) plus an RFC 9421 signature from its
 * registered Ed25519 key. Returns a short-lived access token JWT that lists every service the
 * credentials cover, and a rotating refresh token.
 *
 * `grant_type=refresh_token`: trades a refresh token for a new access token and a new refresh token
 * (the old one stops working; presenting it again revokes the whole session). The session ends when the
 * API key or signing key is revoked, the allowlist stops matching, or after 30 days.
 *
 * Optional `scope` (service slugs) narrows the grant; `expires_in` sets the access token lifetime.
 */
export async function POST(request: Request) {
  const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
  const body = parseBody(rawBody, request.headers.get("content-type") || "");
  if (!body) return err(400, "invalid_request", "Request body must be a JSON object or form-encoded");

  const requestedScope = parseScope(body.scope);
  if (requestedScope === "invalid") return err(400, "invalid_scope", "scope must be a space-delimited list of service slugs");

  let ttlSeconds = ACCESS_TTL_DEFAULT;
  if (body.expires_in !== undefined) {
    const n = Number(body.expires_in);
    if (!Number.isFinite(n)) return err(400, "invalid_request", "expires_in must be a number of seconds");
    ttlSeconds = Math.min(ACCESS_TTL_MAX, Math.max(ACCESS_TTL_MIN, Math.floor(n)));
  }

  let token: ApiTokenData | null;
  let keyId: string;
  let domain: string;
  let familyId: string;
  let refreshExp: number;
  let grantedScope: string[] | null = null;
  const nextRefreshJti = crypto.randomUUID();

  // DPoP (RFC 9449) is mandatory: every grant and refresh needs a proof, and the issued tokens are bound
  // to its key. A stolen access or refresh token is useless without the client's private key.
  const proof = await verifyDpopProof(request);
  if (proof.status === "absent") {
    return err(400, "invalid_dpop_proof", "A DPoP proof header is required (RFC 9449)", { code: "DPOP_REQUIRED" });
  }
  if (proof.status === "invalid") return err(400, "invalid_dpop_proof", proof.message, { code: proof.code });
  const jkt = proof.jkt;

  if (body.grant_type === "client_credentials") {
    const sig = await verifyHttpSignature(request, rawBody);
    if (sig.status === "absent") return err(401, "invalid_client", "A signed RFC 9421 request is required", { code: "MISSING_SIGNATURE" });
    if (sig.status === "invalid") return err(sig.httpStatus, "invalid_client", sig.message, { code: sig.code });
    token = await dataStore.getTokenById(sig.tokenId);
    if (!isLive(token)) return err(401, "invalid_client", "API key is invalid, revoked, or expired", { code: "INVALID_API_KEY" });
    keyId = sig.keyId;
    domain = sig.domain;
    familyId = crypto.randomUUID();
    refreshExp = Math.floor(Date.now() / 1000) + REFRESH_TTL;
  } else if (body.grant_type === "refresh_token") {
    const claims = typeof body.refresh_token === "string" ? await verifyRefreshToken(body.refresh_token) : null;
    if (!claims) return err(400, "invalid_grant", "The refresh token is invalid or expired");
    token = await dataStore.getTokenById(claims.tokenId);
    if (!isLive(token) || !(await resolveSigningKey(token.serviceId, claims.keyId))) {
      return err(400, "invalid_grant", "The client credentials behind this refresh token are no longer valid");
    }
    if (!claims.jkt) return err(400, "invalid_grant", "This refresh token is not DPoP-bound; authenticate again with your client credentials");
    if (claims.jkt !== jkt) {
      return err(400, "invalid_dpop_proof", "This session is DPoP-bound: send a DPoP proof from the same key", { code: "DPOP_REQUIRED" });
    }
    // Rotation: only the family's newest refresh token works. An older one means a token leaked, so the
    // rotation revokes the whole family and the client must authenticate again.
    const rotated = await rotateFamily(claims.familyId, claims.jti, nextRefreshJti);
    if (!rotated.ok) {
      const message =
        rotated.reason === "reused"
          ? "This refresh token was already used; the session has been revoked"
          : "This session is no longer valid; authenticate again with your client credentials";
      return err(400, "invalid_grant", message);
    }
    keyId = claims.keyId;
    domain = claims.domain;
    familyId = claims.familyId;
    refreshExp = claims.exp;
    grantedScope = claims.scope;
  } else {
    return err(400, "unsupported_grant_type", "grant_type must be 'client_credentials' or 'refresh_token'");
  }

  // Check if domain is revoked
  if (await dataStore.isDomainRevoked(domain)) {
    return err(403, "access_denied", `Domain '${domain}' has been revoked`, { code: "DOMAIN_REVOKED" });
  }

  // The client's own allowlist (IPs, CIDRs, domains) applies to every grant and every refresh
  if (token.allowedOrigins.length > 0) {
    const caller = await verifyCaller(request, token.allowedOrigins, domain);
    if (!caller.allowed) return err(403, "access_denied", caller.message, { code: "DOMAIN_MISMATCH" });
  }

  const { usable, excluded } = await resolveUsableServices(token);
  const available = grantedScope ? usable.filter((s) => grantedScope.includes(s.slug)) : usable;
  let granted = available;
  if (requestedScope) {
    const availableSlugs = new Set(available.map((s) => s.slug));
    const denied = requestedScope.filter((slug) => !availableSlugs.has(slug));
    if (denied.length > 0) {
      const revokedExclusions = excluded.filter((e) => e.reason === "revoked" && denied.includes(e.slug));
      if (revokedExclusions.length > 0) {
        return err(403, "access_denied", `Service has been revoked: ${revokedExclusions.map((e) => e.slug).join(", ")}`, {
          code: "SERVICE_REVOKED",
        });
      }
      return err(403, "invalid_scope", `These credentials can't be used for: ${denied.join(", ")}`, {
        code: "SERVICE_NOT_GRANTED",
        services: available.map((s) => s.slug),
      });
    }
    granted = available.filter((s) => requestedScope.includes(s.slug));
  }
  if (granted.length === 0) {
    const allRevoked = excluded.length > 0 && excluded.every((e) => e.reason === "revoked");
    if (allRevoked) {
      return err(403, "access_denied", "All services covered by these credentials have been revoked", {
        code: "SERVICE_REVOKED",
      });
    }
    return err(403, "access_denied", "None of these credentials' services are active", {
      code: "SERVICE_INACTIVE",
      unavailable: excluded.map((e) => ({ service: e.slug, reason: e.reason })),
    });
  }

  const slugs = granted.map((s) => s.slug);
  const owner = await dataStore.getUserById(token.userId);
  if (!owner) return err(403, "access_denied", "The owner of these credentials no longer exists", { code: "INVALID_API_KEY" });
  const access = await issueAccessToken({
    sub: token.id,
    sid: familyId,
    user: { id: (owner as { uuid?: string }).uuid ?? owner.id, name: owner.name ?? null, email: owner.email },
    keyId,
    domain,
    services: granted.map((s) => ({
      slug: s.slug,
      limits: { perMinute: s.rateLimitPerMinute, perHour: s.rateLimitPerHour },
      features: { exclusiveTier: !!s.isExclusiveTier },
    })),
    ttlSeconds,
    jkt,
  });
  const refresh = await issueRefreshToken({ tokenId: token.id, keyId, domain, scope: slugs, familyId, exp: refreshExp, jti: nextRefreshJti, jkt });
  if (body.grant_type === "client_credentials") {
    await createFamily({ id: familyId, tokenId: token.id, keyId, domain, scope: slugs, jti: nextRefreshJti, expiresAt: new Date(refreshExp * 1000) });
  }

  // Derive per-service license keys for each granted service
  const licenses: Record<string, { licenseKey: string; expiresAt: string }> = {};
  let primaryLicenseKey: string | undefined = undefined;
  let primaryExpiresAt: string | undefined = undefined;

  for (const s of granted) {
    try {
      const { secret } = await getOrGenerateServiceSecret(s);
      const derived = deriveLicenseKey({
        serviceSecret: secret,
        serviceSlug: s.slug,
        keyId,
      });
      licenses[s.slug] = { licenseKey: derived.licenseKey, expiresAt: derived.expiresAt };
      if (!primaryLicenseKey) {
        primaryLicenseKey = derived.licenseKey;
        primaryExpiresAt = derived.expiresAt;
      }
    } catch (licenseErr) {
      console.warn("[OAuth License Derivation Warning]", licenseErr);
    }
  }

  await recordAudit({
    action: body.grant_type === "client_credentials" ? "oauth.token_grant" : "oauth.token_refresh",
    targetType: "TOKEN",
    targetId: token.id,
    metadata: {
      serviceSlug: slugs[0],
      services: slugs,
      keyId,
      domain,
      ip: resolveClientIp(request),
    },
    request,
  }).catch(() => {});

  return NextResponse.json(
    {
      access_token: access.jwt,
      token_type: "DPoP",
      expires_in: ttlSeconds,
      expires_at: access.expiresAt,
      refresh_token: refresh.jwt,
      refresh_expires_in: Math.max(0, refreshExp - Math.floor(Date.now() / 1000)),
      scope: slugs.join(" "),
      services: slugs,
      ...(primaryLicenseKey ? { licenseKey: primaryLicenseKey, licenseExpiresAt: primaryExpiresAt, license_key: primaryLicenseKey, license_expires_at: primaryExpiresAt, licenses } : {}),
      jwks_uri: "https://auth.daywalker.dev/.well-known/jwks.json",
    },
    { status: 200, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } }
  );
}
