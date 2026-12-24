import { recordAudit } from "@/lib/audit";
import { keyedHash, newApiKey, newId } from "@/lib/license/crypto";
import { ApiError } from "@/lib/license/errors";
import { withLicenseAdmin } from "@/lib/license/admin";

/** Creates a secret (server) or publishable (installed app) key. The key is returned once; only its hash is stored. */
export async function POST(request: Request, context: { params: Promise<{ accountId: string }> }) {
  const { accountId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { kind?: string; productId?: string | null };
  return withLicenseAdmin(request, async (ctx) => {
    const kind = body.kind === "secret" || body.kind === "publishable" ? body.kind : null;
    if (!kind || (kind === "publishable" && !body.productId)) {
      throw new ApiError("bad_request", "kind (secret or publishable) is required; publishable keys also need a productId");
    }
    const key = newApiKey(kind);
    const row = await ctx.db.licenseApiKey.create({
      data: {
        id: newId("key"),
        accountId,
        kind,
        productId: kind === "publishable" ? body.productId! : null,
        keyHash: keyedHash(ctx.config.keyPepper, key),
        lastFour: key.slice(-4),
      },
    });
    await recordAudit({ action: "admin.license_api_key_created", targetType: "LICENSE_API_KEY", targetId: row.id, request, metadata: { kind } });
    return { status: 201, body: { id: row.id, kind, key, last_four: row.lastFour } };
  });
}
