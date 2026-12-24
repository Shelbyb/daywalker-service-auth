import { recordAudit } from "@/lib/audit";
import { ApiError } from "@/lib/license/errors";
import { createWebhookEndpoint } from "@/lib/license/webhooks";
import { withLicenseAdmin } from "@/lib/license/admin";

export async function GET(request: Request) {
  const accountId = new URL(request.url).searchParams.get("accountId");
  return withLicenseAdmin(request, async (ctx) => {
    if (!accountId) throw new ApiError("bad_request", "accountId is required");
    // The signing secret is stored encrypted and never listed.
    const endpoints = await ctx.db.licenseWebhookEndpoint.findMany({
      where: { accountId },
      orderBy: { createdAt: "desc" },
      select: { id: true, url: true, active: true, createdAt: true },
    });
    return { body: { endpoints } };
  });
}

/** Creates an https endpoint. The signing secret is returned once. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { accountId?: string; url?: string };
  return withLicenseAdmin(request, async (ctx) => {
    const url = body.url?.trim() ?? "";
    if (!body.accountId) throw new ApiError("bad_request", "accountId is required");
    if (!/^https:\/\//.test(url) || url.length > 2000) throw new ApiError("bad_request", "url must be an https address");
    const created = await createWebhookEndpoint({ db: ctx.db, config: ctx.config, now: ctx.now }, body.accountId, url);
    await recordAudit({ action: "admin.license_webhook_endpoint_created", targetType: "LICENSE_WEBHOOK_ENDPOINT", targetId: created.id, request });
    return { status: 201, body: created };
  });
}
