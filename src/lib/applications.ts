import crypto from "crypto";
import prisma from "@/lib/prisma";
import { generateClientCredential } from "@/lib/credential";
import type { AuthUser } from "@/lib/auth";

export const API_KEY_PREFIX = "dw_live_";

export interface GeneratedApiKey {
  /** Full key. Returned to the caller exactly once and never stored. */
  apiKey: string;
  /** SHA-256 of the full key. This is the only form stored in the database. */
  keyHash: string;
  /** Non-secret display prefix, e.g. "dw_live_a1b2c3…". */
  keyPrefix: string;
}

export function hashApiKey(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey).digest("hex");
}

/** Generates a 256-bit API key. */
export function generateApiKey(): GeneratedApiKey {
  const entropy = crypto.randomBytes(32).toString("base64url");
  const apiKey = `${API_KEY_PREFIX}${entropy}`;
  return {
    apiKey,
    keyHash: hashApiKey(apiKey),
    keyPrefix: `${API_KEY_PREFIX}${entropy.substring(0, 6)}…`,
  };
}

/** Application owners can manage their own applications; admins can manage any. */
function canManage(user: AuthUser, ownerId: string): boolean {
  return user.role === "ADMIN" || user.id === ownerId;
}

export async function listApplications(user: AuthUser) {
  return prisma.application.findMany({
    where: user.role === "ADMIN" ? {} : { ownerId: user.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { apiKeys: true, credentials: true } } },
  });
}

export async function createApplication(user: AuthUser, data: { name: string; description?: string | null }) {
  return prisma.application.create({
    data: { ownerId: user.id, name: data.name, description: data.description ?? null },
  });
}

/** Returns the application if the user may manage it, otherwise null (treated as not found). */
export async function getManagedApplication(user: AuthUser, applicationId: string) {
  const app = await prisma.application.findUnique({ where: { id: applicationId } });
  if (!app || !canManage(user, app.ownerId)) return null;
  return app;
}

export async function updateApplication(
  applicationId: string,
  data: { name?: string; description?: string | null; status?: "ACTIVE" | "REVOKED" }
) {
  return prisma.application.update({ where: { id: applicationId }, data });
}

/**
 * Creates a client credential linked to the application. The secret is returned once.
 * Reuses the existing credential generator, so legacy and application-linked credentials share one format.
 */
export async function createApplicationCredential(applicationId: string, name: string) {
  const generated = generateClientCredential();
  const record = await prisma.clientCredential.create({
    data: {
      applicationId,
      name,
      clientId: generated.clientId,
      clientSecretHash: generated.clientSecretHash,
      secretPrefix: generated.secretPrefix,
      scopes: [],
      allowedOrigins: [],
    },
    select: { id: true, clientId: true, name: true, status: true, createdAt: true },
  });
  return { ...record, clientSecret: generated.clientSecret };
}

export async function createApiKey(applicationId: string, name: string) {
  const generated = generateApiKey();
  const record = await prisma.apiKey.create({
    data: { applicationId, name, keyPrefix: generated.keyPrefix, keyHash: generated.keyHash },
    select: { id: true, name: true, keyPrefix: true, status: true, createdAt: true },
  });
  return { ...record, apiKey: generated.apiKey };
}

export async function listApiKeys(applicationId: string) {
  return prisma.apiKey.findMany({
    where: { applicationId },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, keyPrefix: true, status: true, lastUsedAt: true, revokedAt: true, createdAt: true },
  });
}

/** Revokes a key. Revocation is permanent and keeps the row for audit. */
export async function revokeApiKey(applicationId: string, keyId: string) {
  const key = await prisma.apiKey.findFirst({ where: { id: keyId, applicationId } });
  if (!key) return null;
  return prisma.apiKey.update({
    where: { id: keyId },
    data: { status: "REVOKED", revokedAt: new Date() },
    select: { id: true, status: true, revokedAt: true },
  });
}
