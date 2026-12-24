import { recordAudit } from "@/lib/audit";
import { newId } from "@/lib/license/crypto";
import { ApiError } from "@/lib/license/errors";
import { withLicenseAdmin } from "@/lib/license/admin";

export async function GET(request: Request) {
  return withLicenseAdmin(request, async (ctx) => ({
    body: {
      accounts: await ctx.db.licenseAccount.findMany({
        orderBy: { createdAt: "desc" },
        include: { products: { select: { id: true, name: true, channels: true } }, _count: { select: { licenses: true } } },
      }),
    },
  }));
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { name?: string };
  const name = body.name?.trim();
  return withLicenseAdmin(request, async (ctx) => {
    if (!name || name.length > 200) throw new ApiError("bad_request", "name is required");
    const account = await ctx.db.licenseAccount.create({ data: { id: newId("acc"), name } });
    await recordAudit({ action: "admin.license_account_created", targetType: "LICENSE_ACCOUNT", targetId: account.id, request, metadata: { name } });
    return { status: 201, body: account };
  });
}
