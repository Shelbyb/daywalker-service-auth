import crypto from "crypto";
import { getSecret, SECRET_NAMES } from "./secrets";

const TOKEN_PREFIX = "srv_live_";

export interface GeneratedToken {
  rawToken: string;
  tokenHash: string;
  keyPrefix: string;
}

let pepperPromise: Promise<Buffer> | null = null;

/**
 * The token pepper from Secrets Manager, read once per process. A failed read is not cached, so a later request
 * can retry. Fails closed: without the pepper no token can be hashed or matched.
 */
function tokenPepper(): Promise<Buffer> {
  pepperPromise ??= getSecret(SECRET_NAMES.tokenPepper)
    .then((value) => {
      const key = Buffer.from(value, "base64");
      if (key.length < 32) throw new Error("token pepper must decode to at least 32 bytes");
      return key;
    })
    .catch((err) => {
      pepperPromise = null;
      throw err;
    });
  return pepperPromise;
}

/** Forgets the cached pepper, so the next hash reads it again. Used by tests that change the secrets provider. */
export function resetTokenPepperForTests(): void {
  pepperPromise = null;
}

/**
 * Generates a cryptographically secure random API token.
 * Format: srv_live_<64_hex_chars>
 */
export async function generateApiToken(): Promise<GeneratedToken> {
  const randomBytes = crypto.randomBytes(32).toString("hex");
  const rawToken = `${TOKEN_PREFIX}${randomBytes}`;
  const tokenHash = await hashToken(rawToken);
  const keyPrefix = `${TOKEN_PREFIX}${randomBytes.substring(0, 8)}...`;

  return {
    rawToken,
    tokenHash,
    keyPrefix,
  };
}

/**
 * HMAC-SHA256 of a raw token under the pepper. This is how tokens are stored. A database leak alone cannot be
 * checked against guessed tokens, because the pepper is only in Secrets Manager.
 */
export async function hashToken(token: string): Promise<string> {
  return crypto.createHmac("sha256", await tokenPepper()).update(token).digest("hex");
}

/** Timing-safe check that a raw token matches a stored pepper hash. */
export async function verifyTokenHash(candidateToken: string, storedHash: string): Promise<boolean> {
  const candidate = Buffer.from(await hashToken(candidateToken), "utf8");
  const stored = Buffer.from(storedHash, "utf8");
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
}

/**
 * Unkeyed SHA-256 used before the pepper. Rows written then are still matched until they are used again, when
 * they are rewritten with hashToken. Remove once no such row can still be valid.
 */
export function legacyTokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Checks if a string has the valid token format prefix.
 */
export function isValidTokenFormat(token: string): boolean {
  return typeof token === "string" && token.startsWith(TOKEN_PREFIX) && token.length >= 40;
}
