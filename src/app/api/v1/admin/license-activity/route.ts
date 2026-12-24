import { ApiError } from "@/lib/license/errors";
import { withLicenseAdmin } from "@/lib/license/admin";
import { decodeCursor, encodeCursor, type Cursor } from "@/lib/license/cursor";

const KINDS = ["deliveries", "inbound", "audit"] as const;
type Kind = (typeof KINDS)[number];
type Item = { id: string; at: Date; type: string; status: string | null; detail: Record<string, unknown> };

/**
 * Activity for one account: outbound webhook deliveries, inbound vendor webhooks, and audit events.
 * Newest first, one page at a time. Delivery payloads are not returned: the admin sees the type, the
 * endpoint, the attempts and the last error.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const accountId = url.searchParams.get("accountId");
  const kind = url.searchParams.get("kind") as Kind | null;
  const cursorParam = url.searchParams.get("cursor");
  const requested = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), 200) : 50;
  return withLicenseAdmin(request, async (ctx) => {
    if (!accountId) throw new ApiError("bad_request", "accountId is required");
    if (!kind || !KINDS.includes(kind)) throw new ApiError("bad_request", "kind must be deliveries, inbound or audit");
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
    } else if (kind === "inbound") {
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
      const rows = await ctx.db.licenseAuditEvent.findMany({
        where: {
          accountId,
          ...(cursor ? { OR: [{ createdAt: { lt: cursor.t } }, { createdAt: cursor.t, id: { lt: cursor.id } }] } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
        select: { id: true, type: true, licenseId: true, deviceId: true, ip: true, createdAt: true },
      });
      for (const r of rows) items.push({ id: r.id, at: r.createdAt, type: r.type, status: null, detail: { license_id: r.licenseId, device_id: r.deviceId, ip: r.ip } });
    }

    const hasMore = items.length > limit;
    const page = hasMore ? items.slice(0, limit) : items;
    const last = page[page.length - 1];
    return {
      body: {
        kind,
        items: page.map((i) => ({ id: i.id, at: i.at, type: i.type, status: i.status, detail: i.detail })),
        nextCursor: hasMore && last ? encodeCursor(last.at, last.id) : null,
      },
    };
  });
}
