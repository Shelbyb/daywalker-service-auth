import crypto from "node:crypto";
import { jwtVerify, decodeProtectedHeader, EmbeddedJWK, calculateJwkThumbprint, errors } from "jose";
import { claimOnce } from "./one-time";
import { getAppUrl } from "./env";

/**
 * DPoP: Demonstrating Proof of Possession (RFC 9449). A client holds a key pair and signs a short
 * proof JWT for every request; tokens issued against that key (`cnf.jkt`) are useless to anyone who
 * steals them without the private key.
 */

export const DPOP_ALGORITHMS = ["EdDSA", "ES256"];
const DPOP_TYP = "dpop+jwt";
/** A proof is accepted for this long after its `iat` (and at most 30 s into the future). */
const MAX_PROOF_AGE_SECONDS = 60;
const CLOCK_TOLERANCE_SECONDS = 30;

export type DpopResult =
  | { status: "absent" }
  | { status: "valid"; jkt: string }
  | { status: "invalid"; code: string; message: string };

const invalid = (message: string): DpopResult => ({ status: "invalid", code: "INVALID_DPOP_PROOF", message });

/** The URL a proof must name: our public base URL plus the request path (no query or fragment). */
export function dpopHtu(request: Request): string {
  return `${getAppUrl()}${new URL(request.url).pathname}`;
}

export const dpopAccessTokenHash = (accessToken: string) => crypto.createHash("sha256").update(accessToken).digest("base64url");

/**
 * Verifies the `DPoP` header: typ `dpop+jwt`, an asymmetric algorithm with the public key embedded as
 * `jwk` (never a private one), `htm` / `htu` matching this request, a fresh `iat`, a `jti` never seen
 * before, and, when an access token is presented, its hash in `ath`.
 */
export async function verifyDpopProof(request: Request, opts: { accessToken?: string } = {}): Promise<DpopResult> {
  const header = request.headers.get("dpop");
  if (header === null) return { status: "absent" };
  if (header.includes(",") || header.split(".").length !== 3) return invalid("Exactly one DPoP proof JWT is required");

  try {
    // Only the header is read here (to refuse private keys); claims come from the verified result below
    const embedded = decodeProtectedHeader(header).jwk;
    if (!embedded || "d" in embedded) return invalid("The DPoP proof must embed a public key as jwk");
    const { payload } = await jwtVerify(header, EmbeddedJWK, {
      typ: DPOP_TYP,
      algorithms: DPOP_ALGORITHMS,
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      maxTokenAge: `${MAX_PROOF_AGE_SECONDS}s`,
      requiredClaims: ["iat", "jti", "htm", "htu"],
    });
    if (payload.htm !== request.method.toUpperCase()) return invalid("DPoP proof htm does not match the request method");
    if (payload.htu !== dpopHtu(request)) return invalid("DPoP proof htu does not match the request URL");
    if (typeof payload.jti !== "string" || payload.jti.length < 8 || payload.jti.length > 200) return invalid("DPoP proof jti is invalid");
    if (opts.accessToken !== undefined && payload.ath !== dpopAccessTokenHash(opts.accessToken)) {
      return invalid("DPoP proof ath does not match the access token");
    }
    const jkt = await calculateJwkThumbprint(embedded);
    // Single use: a captured proof can't be replayed within its validity window
    if (!(await claimOnce(`daywalker:dpop-jti:${jkt}:${payload.jti}`, MAX_PROOF_AGE_SECONDS + CLOCK_TOLERANCE_SECONDS * 2))) {
      return { status: "invalid", code: "DPOP_REPLAY", message: "This DPoP proof was already used" };
    }
    return { status: "valid", jkt };
  } catch (e) {
    if (e instanceof errors.JWTExpired) return invalid("DPoP proof is too old");
    return invalid("DPoP proof is invalid");
  }
}
