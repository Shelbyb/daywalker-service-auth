import crypto from "node:crypto";

export const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

/** Constant-time comparison of two hex digests. */
export function digestsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

const ID_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";

export function newId(prefix: string): string {
  const bytes = crypto.randomBytes(16);
  let out = "";
  for (const b of bytes) out += ID_CHARS[b % 36];
  return `${prefix}_${out}`;
}

/** Secret keys look like sk_live_<32 base64url>. */
export function newApiKey(kind: "secret" | "publishable"): string {
  return `${kind === "secret" ? "sk" : "pk"}_live_${crypto.randomBytes(32).toString("base64url")}`;
}

// Avoids 0, O, 1, I, L so keys can be read aloud and typed.
const LICENSE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** XXXX-XXXX-XXXX-XXXX, 16 characters from an unambiguous alphabet. */
export function newLicenseKey(): string {
  const bytes = crypto.randomBytes(16);
  let raw = "";
  for (const b of bytes) raw += LICENSE_ALPHABET[b % LICENSE_ALPHABET.length];
  return raw.match(/.{4}/g)!.join("-");
}

/** Strips spaces and dashes and uppercases, so the key the user types matches the stored hash. */
export function normalizeLicenseKey(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

/** AES-256-GCM, for values the service must read back (webhook secrets). */
export function encryptAtRest(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decryptAtRest(stored: string, key: Buffer): string {
  const [iv, tag, enc] = stored.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

/** HMAC-SHA256 over `${timestamp}.${body}`, as hex. Used for both directions of webhooks. */
export function signPayload(secret: string, timestamp: number, body: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}
