import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { checkEntitlement } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

/**
 * Runs the same check the vendor's backend runs for this customer, so an admin can test access.
 * A refusal is reported as data (allowed: false), not as an error.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { feature?: string };
  const feature = body.feature?.trim() || undefined;
  return withLicenseAdmin(request, async (ctx) => {
    const license = await findLicenseForAdmin(ctx, id);
    const customer = await ctx.db.licenseCustomer.findUniqueOrThrow({ where: { id: license.customerId } });
    await recordAudit({ action: "admin.license_access_checked", targetType: "LICENSE", targetId: id, request, metadata: { feature: feature ?? null } });
    try {
      const result = await checkEntitlement(ctx, license.accountId, {
        product_id: license.productId,
        external_customer_id: customer.externalId,
        feature,
      });
      return { body: { allowed: true, license: result.license } };
    } catch (err) {
      if (err instanceof ApiError && ["feature_not_entitled", "license_inactive"].includes(err.code)) {
        return { body: { allowed: false, reason: err.code, message: err.message } };
      }
      throw err;
    }
  });
}
