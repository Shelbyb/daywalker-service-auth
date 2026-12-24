import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { createWebhookEndpoint } from "@/lib/license/webhooks";
import { withLicenseAdmin } from "@/lib/license/admin";

/** Lists the account's outbound webhook endpoints. The signing secret is stored encrypted and never listed. */
export async function GET(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await context.params;
  return withLicenseAdmin(request, async (ctx) => {
    const endpoints = await ctx.db.licenseWebhookEndpoint.findMany({
      where: { accountId },
      orderBy: { createdAt: "desc" },
      select: { id: true, url: true, active: true, createdAt: true },
    });
    return { body: { endpoints } };
  });
}

/** Creates an https endpoint. The signing secret is returned once. */
export async function POST(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { url?: string };
  return withLicenseAdmin(request, async (ctx) => {
    const url = body.url?.trim() ?? "";
    if (!/^https:\/\//.test(url) || url.length > 2000) throw new ApiError("bad_request", "url must be an https address");
    const created = await createWebhookEndpoint({ db: ctx.db, config: ctx.config, now: ctx.now }, accountId, url);
    await recordAudit({ action: "admin.license_webhook_endpoint_created", targetType: "LICENSE_WEBHOOK_ENDPOINT", targetId: created.id, request });
    return { status: 201, body: created };
  });
}
