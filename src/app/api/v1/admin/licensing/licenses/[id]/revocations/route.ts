import { recordAudit } from "@/lib/audit";
import { revokeLicense } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

/** Revokes the license. Creates a revocation; the license stops working for every device. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withLicenseAdmin(request, async (ctx) => {
    const license = await findLicenseForAdmin(ctx, id);
    const body = await revokeLicense(ctx, license.accountId, id);
    await recordAudit({ action: "admin.license_revoked", targetType: "LICENSE", targetId: id, request });
    return { body };
  });
}
