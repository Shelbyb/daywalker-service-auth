import { recordAudit } from "@/lib/audit";
import { createLicenseKey } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

/** New activation key for the customer. The plaintext is returned once. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withLicenseAdmin(request, async (ctx) => {
    const license = await findLicenseForAdmin(ctx, id);
    const body = await createLicenseKey(ctx, license.accountId, id);
    await recordAudit({ action: "admin.license_key_created", targetType: "LICENSE", targetId: id, request });
    return { status: 201, body };
  });
}
