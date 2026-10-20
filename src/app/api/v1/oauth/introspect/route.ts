import { NextResponse } from "next/server";
import { resolveCaller } from "@/lib/caller-identity";
import { introspectToken, parseTokenTypeHint } from "@/lib/oauth/introspection";
import { NO_STORE, limitCaller, oauthError, parseOAuthBody } from "@/lib/oauth/request";

/**
 * POST /api/v1/oauth/introspect — OAuth 2.0 token introspection (RFC 7662).
 *
 * Answers whether a token this service issued is still live, which local JWT verification cannot
 * tell: an access token stays cryptographically valid for its whole TTL even after its session is
 * revoked. The caller proves who it is the same way it does everywhere else — a DPoP-bound access
 * token or an RFC 9421 signed request — so this is not an open oracle. Any authenticated caller may
 * introspect any token (a resource server is not the client the token was issued to), but anything
 * unknown, expired, rotated out or revoked is reported as the bare `{ active: false }`, which never
 * reveals whether such a token ever existed.
 */
export async function POST(request: Request) {
  // Keep the exact bytes: the RFC 9530 Content-Digest covers them
  const rawBody = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));

  const caller = await resolveCaller(request, rawBody);
  if (caller.status === "invalid") return oauthError(caller.httpStatus, caller.code, caller.message);
  if (caller.status === "none") {
    return oauthError(401, "invalid_client", "Authenticate with a DPoP access token or sign the request with your registered key");
  }

  const limited = await limitCaller("introspect", caller.keyId);
  if (limited) return limited;

  const body = parseOAuthBody(rawBody, request.headers.get("content-type") || "");
  if (!body) return oauthError(400, "invalid_request", "The request body must be JSON or form-encoded");

  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) return oauthError(400, "invalid_request", "'token' is required");

  const claims = await introspectToken(token, parseTokenTypeHint(body.token_type_hint));
  return NextResponse.json(claims, { status: 200, headers: NO_STORE });
}
