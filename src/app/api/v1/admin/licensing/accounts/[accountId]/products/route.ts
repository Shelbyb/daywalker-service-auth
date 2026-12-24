import type { LicenseChannel } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { newId } from "@/lib/license/crypto";
import { ApiError } from "@/lib/license/errors";
import { withLicenseAdmin } from "@/lib/license/admin";

const CHANNELS = ["web", "desktop", "both"];

/** Creates a product under an account. */
export async function POST(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { name?: string; channels?: string };
  const name = body.name?.trim();
  return withLicenseAdmin(request, async (ctx) => {
    if (!name || !CHANNELS.includes(body.channels ?? "")) {
      throw new ApiError("bad_request", "name and channels (web, desktop or both) are required");
    }
    const account = await ctx.db.licenseAccount.findUnique({ where: { id: accountId }, select: { id: true } });
    if (!account) throw new ApiError("not_found", "account not found");
    const product = await ctx.db.licenseProduct.create({
      data: { id: newId("prd"), accountId, name, channels: body.channels as LicenseChannel },
    });
    await recordAudit({ action: "admin.license_product_created", targetType: "LICENSE_PRODUCT", targetId: product.id, request, metadata: { name, channels: product.channels } });
    return { status: 201, body: product };
  });
}
