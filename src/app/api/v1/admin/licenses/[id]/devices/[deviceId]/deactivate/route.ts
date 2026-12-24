import { recordAudit } from "@/lib/audit";
import { deactivateDevice } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

export async function POST(request: Request, context: { params: Promise<{ id: string; deviceId: string }> }) {
  const { id, deviceId } = await context.params;
  return withLicenseAdmin(request, async (ctx) => {
    const license = await findLicenseForAdmin(ctx, id);
    const body = await deactivateDevice(ctx, license.accountId, deviceId);
    await recordAudit({ action: "admin.license_device_deactivated", targetType: "LICENSE_DEVICE", targetId: deviceId, request, metadata: { licenseId: id } });
    return { body };
  });
}
