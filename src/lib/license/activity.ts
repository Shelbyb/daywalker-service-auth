import type { Ctx } from "./licensing";
import { ApiError } from "./errors";
import { decodeCursor, encodeCursor, type Cursor } from "./cursor";

export type ActivityKind = "deliveries" | "inbound-events" | "audit-events";
type Item = { id: string; at: Date; type: string; status: string | null; detail: Record<string, unknown> };

/** Clamps a requested page size to 1..200, defaulting to 50. */
export function pageLimit(raw: string | null): number {
  const n = Number(raw ?? 50);
  return Number.isInteger(n) ? Math.min(Math.max(n, 1), 200) : 50;
}

/**
 * One page of an account's activity, newest first. Delivery payloads are never returned: the admin sees the
 * type, the endpoint, the attempts and the last error.
 */
export async function listActivity(ctx: Ctx, accountId: string, kind: ActivityKind, cursorParam: string | null, limit: number) {
  const cursor: Cursor | null = cursorParam ? decodeCursor(cursorParam) : null;
  if (cursorParam && !cursor) throw new ApiError("bad_request", "cursor is not valid");

  // Each branch sorts by its own time column, then id, so the cursor is stable across pages.
  const items: Item[] = [];
  if (kind === "deliveries") {
    const rows = await ctx.db.licenseWebhookDelivery.findMany({
      where: {
        endpoint: { accountId },
        ...(cursor ? { OR: [{ createdAt: { lt: cursor.t } }, { createdAt: cursor.t, id: { lt: cursor.id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: { id: true, type: true, attempts: true, deliveredAt: true, nextAttemptAt: true, lastError: true, createdAt: true, endpoint: { select: { url: true } } },
    });
    for (const r of rows) {
      const status = r.deliveredAt ? "delivered" : r.attempts === 0 ? "pending" : "retrying";
      items.push({ id: r.id, at: r.createdAt, type: r.type, status, detail: { url: r.endpoint.url, attempts: r.attempts, next_attempt_at: r.deliveredAt ? null : r.nextAttemptAt, last_error: r.lastError } });
    }
  } else if (kind === "inbound-events") {
    const rows = await ctx.db.licenseInboundWebhookEvent.findMany({
      where: {
        accountId,
        ...(cursor ? { OR: [{ receivedAt: { lt: cursor.t } }, { receivedAt: cursor.t, id: { lt: cursor.id } }] } : {}),
      },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: { id: true, eventId: true, receivedAt: true },
    });
    for (const r of rows) items.push({ id: r.id, at: r.receivedAt, type: "vendor webhook", status: null, detail: { event_id: r.eventId } });
  } else {
    // License audit lives in the platform audit log (action "license.<type>", metadata.accountId).
    const rows = await ctx.db.auditLog.findMany({
      where: {
        action: { startsWith: "license." },
        metadata: { path: ["accountId"], equals: accountId },
        ...(cursor ? { OR: [{ createdAt: { lt: cursor.t } }, { createdAt: cursor.t, id: { lt: cursor.id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: { id: true, action: true, metadata: true, ipAddress: true, createdAt: true },
    });
    for (const r of rows) {
      const m = (r.metadata ?? {}) as Record<string, unknown>;
      items.push({
        id: r.id,
        at: r.createdAt,
        type: r.action.slice("license.".length),
        status: null,
        detail: { license_id: m.licenseId ?? null, device_id: m.deviceId ?? null, ip: r.ipAddress },
      });
    }
  }

  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  const last = page[page.length - 1];
  return {
    items: page.map((i) => ({ id: i.id, at: i.at, type: i.type, status: i.status, detail: i.detail })),
    nextCursor: hasMore && last ? encodeCursor(last.at, last.id) : null,
  };
}
