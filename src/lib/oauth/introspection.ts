import { decodeJwt } from "jose";
import prisma from "../prisma";
import { dataStore } from "../data-store";
import { hasFlag } from "../one-time";
import { verifyAccessToken, verifyRefreshToken } from "../access-tokens";

/**
 * Shared token resolution for the introspection (RFC 7662) and revocation (RFC 7009) endpoints.
 *
 * A token is "live" only if it verifies, has not expired, its session (refresh token family) is
 * neither revoked nor expired, and the client credentials behind it are still active. Refresh
 * tokens additionally have to be the family's current one: a rotated-out token is dead.
 */

export type TokenTypeHint = "access_token" | "refresh_token";

export interface IntrospectionResponse {
  active: boolean;
  scope?: string;
  client_id?: string;
  token_type?: "DPoP";
  exp?: number;
  iat?: number;
  nbf?: number;
  sub?: string;
  aud?: string[];
  iss?: string;
  jti?: string;
  cnf?: { jkt: string };
  services?: string[];
}

/** RFC 7662 §2.2: an inactive token discloses nothing beyond `active: false`. */
export const INACTIVE: IntrospectionResponse = Object.freeze({ active: false });

export interface ResolvedToken {
  kind: TokenTypeHint;
  /** Refresh token family (session) the token belongs to; revoking it kills both token kinds. */
  familyId: string;
  /** Signing key the session was issued to. A caller may only act on its own sessions. */
  keyId: string;
  /** API key (`sub`) the session was issued for. */
  tokenId: string;
  claims: IntrospectionResponse;
}

const asStringArray = (value: unknown): string[] | undefined => {
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value.map(String) : undefined;
};

const asNumber = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);

const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** Claims worth returning. The token was verified before this runs, so decoding is safe. */
function publicClaims(jwt: string, extra: { jkt?: string; services?: string[] }): IntrospectionResponse {
  const payload = decodeJwt(jwt) as Record<string, unknown>;
  return {
    active: true,
    token_type: "DPoP",
    scope: asString(payload.scope),
    client_id: asString(payload.client_id) ?? asString(payload.sub),
    sub: asString(payload.sub),
    aud: asStringArray(payload.aud),
    iss: asString(payload.iss),
    jti: asString(payload.jti),
    exp: asNumber(payload.exp),
    iat: asNumber(payload.iat),
    nbf: asNumber(payload.nbf),
    ...(extra.jkt ? { cnf: { jkt: extra.jkt } } : {}),
    ...(extra.services ? { services: extra.services } : {}),
  };
}

/** The credentials behind a session outlive neither the API key nor the family. */
async function liveFamily(familyId: string): Promise<{ keyId: string; currentJti: string } | null> {
  if (await hasFlag(`daywalker:rt-revoked:${familyId}`)) return null;
  const family = await prisma.refreshTokenFamily.findUnique({ where: { id: familyId } });
  if (!family || family.revokedAt || family.expiresAt.getTime() <= Date.now()) return null;
  return { keyId: family.keyId, currentJti: family.currentJti };
}

async function liveApiKey(tokenId: string): Promise<boolean> {
  const apiKey = await dataStore.getTokenById(tokenId);
  return !!apiKey && apiKey.status === "ACTIVE" && !(apiKey.expiresAt && new Date(apiKey.expiresAt).getTime() < Date.now());
}

async function resolveAccessToken(token: string): Promise<ResolvedToken | null> {
  const verified = await verifyAccessToken(token);
  if (!verified.ok) return null;
  const { claims } = verified;
  const family = await liveFamily(claims.sid);
  if (!family || !(await liveApiKey(claims.tokenId))) return null;
  return {
    kind: "access_token",
    familyId: claims.sid,
    keyId: claims.keyId,
    tokenId: claims.tokenId,
    claims: publicClaims(token, { jkt: claims.jkt, services: claims.services }),
  };
}

async function resolveRefreshToken(token: string): Promise<ResolvedToken | null> {
  const claims = await verifyRefreshToken(token);
  if (!claims) return null;
  const family = await liveFamily(claims.familyId);
  // A rotated-out refresh token is dead even though it still verifies and has not expired.
  if (!family || family.currentJti !== claims.jti || !(await liveApiKey(claims.tokenId))) return null;
  return {
    kind: "refresh_token",
    familyId: claims.familyId,
    keyId: claims.keyId,
    tokenId: claims.tokenId,
    claims: publicClaims(token, { jkt: claims.jkt, services: claims.scope }),
  };
}

/**
 * Resolve a presented token of either kind. `hint` only decides which verifier is tried first
 * (RFC 7662 §2.1): a wrong hint costs one extra verification, never a wrong answer.
 */
export async function resolveToken(token: string, hint?: TokenTypeHint): Promise<ResolvedToken | null> {
  if (!token || !token.includes(".")) return null;
  const order: TokenTypeHint[] = hint === "refresh_token" ? ["refresh_token", "access_token"] : ["access_token", "refresh_token"];
  for (const kind of order) {
    const resolved = kind === "access_token" ? await resolveAccessToken(token) : await resolveRefreshToken(token);
    if (resolved) return resolved;
  }
  return null;
}

export async function introspectToken(token: string, hint?: TokenTypeHint): Promise<IntrospectionResponse> {
  const resolved = await resolveToken(token, hint);
  return resolved ? resolved.claims : INACTIVE;
}

export const parseTokenTypeHint = (value: unknown): TokenTypeHint | undefined =>
  value === "access_token" || value === "refresh_token" ? value : undefined;
