import type { LicenseStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { upsertCustomer, upsertLicense, type LicenseInput } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";

const STATUS_LIST = ["active", "past_due", "canceled", "revoked"] as const;
const DEFAULT_PAGE = 50;
const MAX_PAGE = 200;

/** Opaque cursor for the (updatedAt, id) sort. */
function encodeCursor(updatedAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ u: updatedAt.toISOString(), i: id }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string): { u: Date; i: string } | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { u?: string; i?: string };
    const u = new Date(v.u ?? "");
    if (!v.i || Number.isNaN(u.getTime())) return null;
    return { u, i: v.i };
  } catch {
    return null;
  }
}

/**
 * Lists licenses, newest update first, one page at a time. Filters run on the server, so search and status
 * cover every license, not just the loaded page. Pass nextCursor back as `cursor` for the next page.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const accountId = url.searchParams.get("accountId");
  const q = url.searchParams.get("q")?.trim();
  const cursorParam = url.searchParams.get("cursor");
  const requested = Number(url.searchParams.get("limit") ?? DEFAULT_PAGE);
  const limit = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), MAX_PAGE) : DEFAULT_PAGE;
  return withLicenseAdmin(request, async (ctx) => {
    const cursor = cursorParam ? decodeCursor(cursorParam) : null;
    if (cursorParam && !cursor) throw new ApiError("bad_request", "cursor is not valid");

    const scope: Prisma.LicenseWhereInput = {
      ...(accountId ? { accountId } : {}),
      ...(q ? { OR: [{ customer: { externalId: { contains: q, mode: "insensitive" } } }, { customer: { email: { contains: q, mode: "insensitive" } } }, { plan: { contains: q, mode: "insensitive" } }] } : {}),
    };
    const where: Prisma.LicenseWhereInput = {
      ...scope,
      ...(status && (STATUS_LIST as readonly string[]).includes(status) ? { status: status as LicenseStatus } : {}),
      ...(cursor ? { OR: [{ updatedAt: { lt: cursor.u } }, { updatedAt: cursor.u, id: { lt: cursor.i } }] } : {}),
    };

    const [rows, grouped] = await Promise.all([
      ctx.db.license.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: limit + 1,
        include: {
          customer: { select: { externalId: true, email: true } },
          product: { select: { id: true, name: true, channels: true } },
          account: { select: { id: true, name: true } },
          devices: { where: { status: "active" }, select: { id: true } },
        },
      }),
      ctx.db.license.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    ]);

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    const counts: Record<string, number> = { active: 0, past_due: 0, canceled: 0, revoked: 0 };
    for (const g of grouped) counts[g.status] = g._count._all;

    return {
      body: {
        licenses: page.map(({ devices, ...l }) => ({ ...l, seats_used: devices.length })),
        nextCursor: hasMore && last ? encodeCursor(last.updatedAt, last.id) : null,
        counts,
      },
    };
  });
}

/** Creates or updates a license by hand. Same rules as the vendor API: keyed by (account, product, customer). */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return withLicenseAdmin(request, async (ctx) => {
    const accountId = typeof b.accountId === "string" ? b.accountId : "";
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const productId = str(b.productId);
    const customer = str(b.externalCustomerId);
    const plan = str(b.plan);
    const periodEnd = str(b.currentPeriodEnd);
    const seats = typeof b.seats === "number" ? b.seats : Number(b.seats);
    const features = typeof b.features === "string" ? b.features.split(",").map((f) => f.trim()).filter(Boolean) : [];
    if (!accountId || !productId || !customer || !plan || !periodEnd || !Number.isInteger(seats) || seats < 0) {
      throw new ApiError("bad_request", "account, product, customer ID, plan, seats and period end are required");
    }
    const input: LicenseInput = {
      product_id: productId,
      external_customer_id: customer,
      external_subscription_id: str(b.externalSubscriptionId),
      plan,
      features,
      seats,
      status: (str(b.status) ?? "active") as LicenseInput["status"],
      current_period_end: new Date(periodEnd).toISOString(),
    };
    await upsertCustomer(ctx, accountId, customer, str(b.email));
    const license = await upsertLicense(ctx, accountId, input);
    await recordAudit({ action: "admin.license_saved", targetType: "LICENSE", targetId: license.id, request, metadata: { plan, status: license.status, seats } });
    return { status: 201, body: { id: license.id, status: license.status } };
  });
}
