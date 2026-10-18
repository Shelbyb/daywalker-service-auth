import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { AuthContext, AuthUser } from "./auth";
import { resolveClientIp } from "./auth";

export type AuditActorType = "USER" | "CLIENT_CREDENTIAL" | "SYSTEM" | "ANONYMOUS";

export interface AuditEntry {
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown> | null;
  /** Explicit actor; derived from `auth` when omitted. */
  actor?: { id?: string | null; email?: string | null; type: AuditActorType };
  auth?: AuthContext | { user: AuthUser; type?: AuthContext["type"] };
  request?: Request;
}

// Never persist secrets in audit metadata, even if a caller passes them through.
const REDACTED_KEYS = /pass(word)?|secret|token|key|code|hash/i;

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitize(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Identifier keys (e.g. keyId, tokenId, actorId) and boolean flags cannot carry a secret, so keep them
      const isSecret = !/id$/i.test(k) && !/prefix/i.test(k) && REDACTED_KEYS.test(k);
      out[k] = isSecret && typeof v !== "boolean" ? "[redacted]" : sanitize(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 500) return value.slice(0, 500) + "…";
  return value;
}

/**
 * Persist an audit record. Never throws: auditing must not break the action itself.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    let actor = entry.actor;
    if (!actor && entry.auth?.user) {
      actor = {
        id: entry.auth.user.id,
        email: entry.auth.user.email,
        type: entry.auth.type === "CLIENT_CREDENTIAL" ? "CLIENT_CREDENTIAL" : "USER",
      };
    }
    actor ??= { type: "ANONYMOUS" };

    await prisma.auditLog.create({
      data: {
        actorId: actor.id ?? null,
        actorEmail: actor.email ?? null,
        actorType: actor.type,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        metadata: entry.metadata
          ? (sanitize(entry.metadata) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        ipAddress: entry.request ? resolveClientIp(entry.request) : null,
        userAgent: entry.request?.headers.get("user-agent")?.slice(0, 300) ?? null,
      },
    });
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.warn("[Audit] Failed to record", entry.action, (err as Error).message);
    }
  }
}
