import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { hasScope } from "@/lib/credential";

/**
 * Bearer tokens for the licensing endpoints. A client gets one from its client credentials
 * (POST /api/v1/licenses/token), then sends `Authorization: Bearer dwb_...`. Only the SHA-256 hash is stored.
 */

export const BEARER_PREFIX = "dwb_";
export const BEARER_TTL_SECONDS = 15 * 60;
export const LICENSE_SCOPE = "licenses:validate";

export function hashBearer(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Returns the token part of an `Authorization: Bearer` header if it has our prefix, else null. */
export function parseBearer(header: string | null): string | null {
  const m = /^bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  if (!m || !m[1].startsWith(BEARER_PREFIX) || m[1].length < 20) return null;
  return m[1];
}

export async function issueClientBearer(credentialId: string, now: Date = new Date()): Promise<{ token: string; expiresIn: number }> {
  const token = BEARER_PREFIX + crypto.randomBytes(32).toString("base64url");
  await prisma.clientBearerToken.create({
    data: {
      tokenHash: hashBearer(token),
      credentialId,
      expiresAt: new Date(now.getTime() + BEARER_TTL_SECONDS * 1000),
    },
  });
  return { token, expiresIn: BEARER_TTL_SECONDS };
}

export interface ClientBearerCaller {
  credentialId: string;
  applicationId: string;
  applicationUuid: string;
}

/** Resolves a bearer token to the application its client credentials are linked to, or null. */
export async function resolveClientBearer(request: Request, now: Date = new Date()): Promise<ClientBearerCaller | null> {
  const token = parseBearer(request.headers.get("authorization"));
  if (!token) return null;
  const row = await prisma.clientBearerToken.findUnique({
    where: { tokenHash: hashBearer(token) },
    select: {
      expiresAt: true,
      revokedAt: true,
      credential: {
        select: { id: true, status: true, deletedAt: true, expiresAt: true, scopes: true, application: { select: { id: true, uuid: true, status: true, disabledAt: true } } },
      },
    },
  });
  if (!row || row.revokedAt || row.expiresAt.getTime() <= now.getTime()) return null;
  const c = row.credential;
  if (c.status !== "ACTIVE" || c.deletedAt || (c.expiresAt && c.expiresAt.getTime() <= now.getTime())) return null;
  if (!hasScope(c.scopes, LICENSE_SCOPE)) return null;
  const app = c.application;
  if (!app || app.status !== "ACTIVE" || app.disabledAt) return null;
  return { credentialId: c.id, applicationId: app.id, applicationUuid: app.uuid };
}
