import { withLicenseAdmin } from "@/lib/license/admin";
import { listActivity, pageLimit } from "@/lib/license/activity";

/** inbound-events: newest first, one page at a time. */
export async function GET(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await context.params;
  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor");
  const limit = pageLimit(url.searchParams.get("limit"));
  return withLicenseAdmin(request, async (ctx) => {
    const page = await listActivity(ctx, accountId, "inbound-events", cursor, limit);
    return { body: { kind: "inbound-events", ...page } };
  });
}
