import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { upsertCustomer } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";
import { findLicenseForAdmin } from "@/lib/license/admin-lookup";

/** Sets the customer's contact email. Pass an empty string to clear it. Repeating the call has the same result. */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const email = body.email?.trim() ?? "";
  return withLicenseAdmin(request, async (ctx) => {
    if (email.length > 320 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      throw new ApiError("bad_request", "email is not valid");
    }
    const license = await findLicenseForAdmin(ctx, id);
    const customer = await ctx.db.licenseCustomer.findUniqueOrThrow({ where: { id: license.customerId } });
    const updated = await upsertCustomer(ctx, license.accountId, customer.externalId, email || null);
    await recordAudit({ action: "admin.license_customer_updated", targetType: "LICENSE_CUSTOMER", targetId: updated.id, request });
    return { body: { email: updated.email } };
  });
}
