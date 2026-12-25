import bcrypt from "bcryptjs";

// Kept free of Next.js imports so CLI scripts (scripts/create-admin.ts) can use it.

const BCRYPT_ROUNDS = 12;

import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from "@/lib/password-rules";

export { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH };

/**
 * Returns a human-readable reason the password is unacceptable, or null if it is valid.
 */
export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== "string") return "Password is required";
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_LENGTH) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} bytes`;
  }
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 3) {
    return "Password must include at least three of: lowercase, uppercase, digit, symbol";
  }
  return null;
}

/**
 * Hash a plain password using bcrypt.
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}
