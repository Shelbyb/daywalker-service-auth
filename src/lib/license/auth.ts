import type { PrismaClient } from "@prisma/client";
import { digestsEqual, keyedHash } from "./crypto";
import { ApiError } from "./errors";

export interface Auth {
  accountId: string;
  keyId: string;
  /** Set for publishable keys: the only product they may act on. */
  productId: string | null;
  kind: "secret" | "publishable";
}

/**
 * Authenticates a license API key from the Authorization header. Keys are looked up by hash, and the stored
 * digest is compared in constant time. A key of the wrong kind is refused, so a publishable key can never
 * reach a secret route.
 */
export async function authenticate(db: PrismaClient, pepper: Buffer, authorization: string | null, kind: "secret" | "publishable"): Promise<Auth> {
  const m = /^Bearer\s+(\S+)$/i.exec(authorization ?? "");
  const token = m ? m[1] : null;
  const prefix = kind === "secret" ? "sk_live_" : "pk_live_";
  if (!token || !token.startsWith(prefix)) throw new ApiError("unauthenticated", `a ${kind} key is required`);
  const hash = keyedHash(pepper, token);
  const row = await db.licenseApiKey.findUnique({ where: { keyHash: hash } });
  if (!row || row.revokedAt || row.kind !== kind || !digestsEqual(row.keyHash, hash)) {
    throw new ApiError("unauthenticated", "the API key is not valid");
  }
  return { accountId: row.accountId, keyId: row.id, productId: row.productId, kind };
}
