import type { LicenseChannel } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { newId } from "@/lib/license/crypto";
import { ApiError } from "@/lib/license/errors";
import { withLicenseAdmin } from "@/lib/license/admin";

const CHANNELS = ["web", "desktop", "both"];

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { accountId?: string; name?: string; channels?: string };
  const name = body.name?.trim();
  return withLicenseAdmin(request, async (ctx) => {
    if (!body.accountId || !name || !CHANNELS.includes(body.channels ?? "")) {
      throw new ApiError("bad_request", "accountId, name and channels (web, desktop or both) are required");
    }
    const product = await ctx.db.licenseProduct.create({
      data: { id: newId("prd"), accountId: body.accountId, name, channels: body.channels as LicenseChannel },
    });
    await recordAudit({ action: "admin.license_product_created", targetType: "LICENSE_PRODUCT", targetId: product.id, request, metadata: { name, channels: product.channels } });
    return { status: 201, body: product };
  });
}
