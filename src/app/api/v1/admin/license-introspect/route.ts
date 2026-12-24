import { ApiError } from "@/lib/license/errors";
import { introspect } from "@/lib/license/licensing";
import { withLicenseAdmin } from "@/lib/license/admin";

/**
 * Checks a pasted entitlement token against one account: signature, audience, expiry, epoch, device, and the
 * license's current state. Nothing is stored and the token is not logged.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { accountId?: string; entitlement?: string };
  return withLicenseAdmin(request, async (ctx) => {
    if (!body.accountId) throw new ApiError("bad_request", "accountId is required");
    if (typeof body.entitlement !== "string" || !body.entitlement.trim() || body.entitlement.length > 8192) {
      throw new ApiError("bad_request", "entitlement is required");
    }
    return { body: await introspect(ctx, body.accountId, body.entitlement.trim()) };
  });
}
