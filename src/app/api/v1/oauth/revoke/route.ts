import { resolveCaller } from "@/lib/caller-identity";
import { recordAudit } from "@/lib/audit";
import { revokeFamily } from "@/lib/refresh-families";
import { parseTokenTypeHint, resolveToken } from "@/lib/oauth/introspection";
import { NO_STORE, limitCaller, oauthError, parseOAuthBody } from "@/lib/oauth/request";

/**
 * POST /api/v1/oauth/revoke — OAuth 2.0 token revocation (RFC 7009).
 *
 * Revokes the session (refresh token family) the presented token belongs to, which kills its
 * refresh token and every access token issued from it, without waiting for the 30-day family
 * expiry or asking an administrator. Only the client the session was issued to may revoke it.
 *
 * RFC 7009 §2.2: the response is 200 with an empty body whether or not the token existed, so a
 * caller cannot use this endpoint to discover which tokens are real.
 */
const ok = () => new Response(null, { status: 200, headers: NO_STORE });

export async function POST(request: Request) {
  // Keep the exact bytes: the RFC 9530 Content-Digest covers them
  const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));

  const caller = await resolveCaller(request, rawBody);
  if (caller.status === "invalid") return oauthError(caller.httpStatus, caller.code, caller.message);
  if (caller.status === "none") {
    return oauthError(401, "invalid_client", "Authenticate with a DPoP access token or sign the request with your registered key");
  }

  const limited = await limitCaller("revoke", caller.keyId);
  if (limited) return limited;

  const body = parseOAuthBody(rawBody, request.headers.get("content-type") || "");
  if (!body) return oauthError(400, "invalid_request", "The request body must be JSON or form-encoded");

  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) return oauthError(400, "invalid_request", "'token' is required");

  const resolved = await resolveToken(token, parseTokenTypeHint(body.token_type_hint));
  // Unknown, already revoked, expired or someone else's session: all answer the same way.
  if (!resolved || resolved.keyId !== caller.keyId) return ok();

  await revokeFamily(resolved.familyId, "client_revocation");
  await recordAudit({
    action: "OAUTH_TOKEN_REVOKED",
    targetType: "REFRESH_TOKEN_FAMILY",
    targetId: resolved.familyId,
    actor: { id: resolved.tokenId, type: "CLIENT_CREDENTIAL" },
    metadata: { tokenKind: resolved.kind, keyId: resolved.keyId, domain: caller.domain, via: caller.via },
    request,
  }).catch(() => {});

  return ok();
}
