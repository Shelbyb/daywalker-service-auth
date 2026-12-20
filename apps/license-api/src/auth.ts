import type { FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { ApiError } from "./lib/errors";
import { digestsEqual, sha256 } from "./lib/crypto";

export interface Auth {
  accountId: string;
  keyId: string;
  /** Set for publishable keys: the only product they may act on. */
  productId: string | null;
  kind: "secret" | "publishable";
}

function bearerOf(req: FastifyRequest): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "");
  return m ? m[1] : null;
}

/**
 * Authenticates an API key. The key is hashed and looked up by hash, then the stored digest is compared in
 * constant time. A key of the wrong kind is refused, so a publishable key can never reach a secret route.
 */
export async function authenticate(db: Db, req: FastifyRequest, kind: "secret" | "publishable"): Promise<Auth> {
  const token = bearerOf(req);
  const prefix = kind === "secret" ? "sk_live_" : "pk_live_";
  if (!token || !token.startsWith(prefix)) throw new ApiError("unauthenticated", `a ${kind} key is required`);
  const hash = sha256(token);
  const row = await db.query.apiKeys.findFirst({ where: eq(t.apiKeys.keyHash, hash) });
  if (!row || row.revokedAt || row.kind !== kind || !digestsEqual(row.keyHash, hash)) {
    throw new ApiError("unauthenticated", "the API key is not valid");
  }
  return { accountId: row.accountId, keyId: row.id, productId: row.productId, kind };
}

export function clientIp(req: FastifyRequest): string | null {
  return req.ip ?? null;
}
