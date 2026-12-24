import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { deactivateDevice } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

/** Sets a device's status. Only "deactivated" is accepted: the device stops counting against the seat limit. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string; deviceId: string }> }) {
  const { id, deviceId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { status?: string };
  return withLicenseAdmin(request, async (ctx) => {
    if (body.status !== "deactivated") throw new ApiError("bad_request", 'status must be "deactivated"');
    const license = await findLicenseForAdmin(ctx, id);
    const device = await deactivateDevice(ctx, license.accountId, deviceId);
    await recordAudit({ action: "admin.license_device_deactivated", targetType: "LICENSE_DEVICE", targetId: deviceId, request, metadata: { licenseId: id } });
    return { body: device };
  });
}
