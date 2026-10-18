import { dataStore } from "./data-store";
import { verifyHttpSignature } from "./http-signature";
import { verifyAccessToken } from "./access-tokens";
import { resolveSigningKey } from "./signing-keys";
import { hasFlag } from "./one-time";

/**
 * Who is calling, proven by their client credentials: either a Bearer access token from the
 * token endpoint (the normal flow), or a request signed with their registered Ed25519 key.
 */
export type Caller =
  | { status: "none" }
  | {
      status: "valid";
      via: "access_token" | "signature";
      /** The domain the client's signing key is registered for. */
      domain: string;
      /** Does the client's grant include this service? */
      covers: (service: { id: string; slug: string }) => boolean;
    }
  | { status: "invalid"; httpStatus: number; code: string; message: string };

const invalid = (code: string, message: string): Caller => ({ status: "invalid", httpStatus: 401, code, message });

export async function resolveCaller(request: Request, rawBody: Buffer): Promise<Caller> {
  const sig = await verifyHttpSignature(request, rawBody);
  if (sig.status === "invalid") return sig;
  if (sig.status === "valid") {
    return { status: "valid", via: "signature", domain: sig.domain, covers: (s) => sig.serviceIds.includes(s.id) };
  }

  const auth = request.headers.get("authorization") || "";
  const bearer = /^bearer /i.test(auth) ? auth.slice(7).trim() : "";
  if (!bearer.includes(".")) return { status: "none" };

  const verified = await verifyAccessToken(bearer);
  if (!verified.ok) {
    return verified.expired
      ? invalid("ACCESS_TOKEN_EXPIRED", "The access token has expired; get a new one with grant_type=refresh_token")
      : invalid("INVALID_ACCESS_TOKEN", "The access token is invalid");
  }
  const { claims } = verified;

  // The session (refresh token family) may have been revoked, e.g. after a refresh token was replayed
  if (await hasFlag(`daywalker:rt-revoked:${claims.sid}`)) {
    return invalid("SESSION_REVOKED", "This session was revoked; authenticate again with your client credentials");
  }

  // The grant only lives as long as the client's API key and registered signing key do
  const apiKey = await dataStore.getTokenById(claims.tokenId);
  const live = apiKey && apiKey.status === "ACTIVE" && !(apiKey.expiresAt && new Date(apiKey.expiresAt).getTime() < Date.now());
  if (!live || !(await resolveSigningKey(apiKey.serviceId, claims.keyId))) {
    return invalid("INVALID_API_KEY", "The client credentials behind this access token are no longer valid");
  }
  return { status: "valid", via: "access_token", domain: claims.domain, covers: (s) => claims.services.includes(s.slug) };
}
