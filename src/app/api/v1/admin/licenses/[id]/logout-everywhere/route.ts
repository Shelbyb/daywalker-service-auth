import { recordAudit } from "@/lib/audit";
import { logoutEverywhere } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withLicenseAdmin(request, async (ctx) => {
    const license = await findLicenseForAdmin(ctx, id);
    const body = await logoutEverywhere(ctx, license.accountId, id);
    await recordAudit({ action: "admin.license_logout_everywhere", targetType: "LICENSE", targetId: id, request });
    return { body };
  });
}
