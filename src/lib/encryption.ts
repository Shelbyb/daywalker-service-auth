import crypto from "crypto";
import { getEncryptionSecret } from "./env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

/**
 * Derives a 32-byte master encryption key from environment secrets.
 */
function getEncryptionKey(): Buffer {
  const secret = getEncryptionSecret();
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Encrypts arbitrary plaintext using AES-256-GCM with a randomized IV and authentication tag.
 * Output format: base64 encoded JSON string { iv, authTag, content }
 */
export function encryptData(text: string): string {
  if (!text) return "";
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv);
  
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag();

  return Buffer.from(
    JSON.stringify({
      iv: iv.toString("hex"),
      tag: authTag.toString("hex"),
      data: encrypted,
    })
  ).toString("base64");
}

/**
 * Decrypts AES-256-GCM encrypted payload, verifying authenticity tag to detect tampering.
 */
export function decryptData(cipherPayload: string): string {
  if (!cipherPayload) return "";
  try {
    const raw = Buffer.from(cipherPayload, "base64").toString("utf8");
    const { iv, tag, data } = JSON.parse(raw);

    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      getEncryptionKey(),
      Buffer.from(iv, "hex")
    );
    decipher.setAuthTag(Buffer.from(tag, "hex"));

    let decrypted = decipher.update(data, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    console.error("[Decryption Error] Failed to verify or decrypt payload:", err);
    throw new Error("Data integrity verification failed during decryption");
  }
}

/**
 * Validates cryptographic hash in constant time to prevent side-channel timing attacks.
 */
export function constantTimeCompare(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
