import { ApiError } from "@/lib/license/errors";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withLicenseAdmin(request, async (ctx) => {
    const license = await ctx.db.license.findUnique({
      where: { id },
      include: {
        customer: { select: { externalId: true, email: true } },
        product: { select: { id: true, name: true, channels: true, desktopEntitlementTtl: true, webEntitlementTtl: true, pastDueGrace: true } },
        account: { select: { id: true, name: true } },
        devices: { orderBy: { lastSeenAt: "desc" } },
        keys: { where: { revokedAt: null }, select: { id: true, lastFour: true, createdAt: true } },
      },
    });
    if (!license) throw new ApiError("not_found", "license not found");
    return { body: license };
  });
}
