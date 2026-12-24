import type { LicenseStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { upsertCustomer, upsertLicense, type LicenseInput } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";

const STATUSES = ["active", "past_due", "canceled", "revoked"];

export async function GET(request: Request) {
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const accountId = url.searchParams.get("accountId");
  const q = url.searchParams.get("q")?.trim();
  return withLicenseAdmin(request, async (ctx) => {
    const where: Prisma.LicenseWhereInput = {
      ...(accountId ? { accountId } : {}),
      ...(status && STATUSES.includes(status) ? { status: status as LicenseStatus } : {}),
      ...(q ? { OR: [{ customer: { externalId: { contains: q, mode: "insensitive" } } }, { customer: { email: { contains: q, mode: "insensitive" } } }, { plan: { contains: q, mode: "insensitive" } }] } : {}),
    };
    const licenses = await ctx.db.license.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 500,
      include: {
        customer: { select: { externalId: true, email: true } },
        product: { select: { id: true, name: true, channels: true } },
        account: { select: { id: true, name: true } },
        devices: { where: { status: "active" }, select: { id: true } },
      },
    });
    return {
      body: {
        licenses: licenses.map(({ devices, ...l }) => ({ ...l, seats_used: devices.length })),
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
