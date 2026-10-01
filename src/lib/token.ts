import crypto from "crypto";

const TOKEN_PREFIX = "srv_live_";

export interface GeneratedToken {
  rawToken: string;
  tokenHash: string;
  keyPrefix: string;
}

/**
 * Generates a cryptographically secure random API token.
 * Format: srv_live_<64_hex_chars>
 */
export function generateApiToken(): GeneratedToken {
  const randomBytes = crypto.randomBytes(32).toString("hex");
  const rawToken = `${TOKEN_PREFIX}${randomBytes}`;
  const tokenHash = hashToken(rawToken);
  const keyPrefix = `${TOKEN_PREFIX}${randomBytes.substring(0, 8)}...`;

  return {
    rawToken,
    tokenHash,
    keyPrefix,
  };
}

/**
 * Computes the SHA-256 hash of a raw token.
 */
export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Timing-safe comparison of two hash strings.
 */
export function verifyTokenHash(candidateToken: string, storedHash: string): boolean {
  const candidateHash = hashToken(candidateToken);
  if (candidateHash.length !== storedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(
    Buffer.from(candidateHash, "utf-8"),
    Buffer.from(storedHash, "utf-8")
  );
}

/**
 * Checks if a string has the valid token format prefix.
 */
export function isValidTokenFormat(token: string): boolean {
  return typeof token === "string" && token.startsWith(TOKEN_PREFIX) && token.length >= 40;
}
