import { NextResponse } from "next/server";
import { requireAdmin, resolveClientIp } from "@/lib/auth";
import type { Ctx } from "./licensing";
import { ApiError } from "./errors";
import { licenseDeps } from "./service";

export const LICENSE_ADMIN_SCOPE = "licenses:manage";

/**
 * Runs an admin action against the license service. Admins act on any account, so the account comes from
 * the record they are working on, not from the caller's key.
 */
export async function withLicenseAdmin(
  request: Request,
  run: (ctx: Ctx) => Promise<{ status?: number; body: unknown }>
): Promise<Response> {
  // Defence in depth on top of SameSite=lax session cookies: a state-changing request from another origin is refused.
  if (request.method !== "GET" && !sameOrigin(request)) {
    return NextResponse.json({ error: { code: "forbidden", message: "cross-origin requests are not allowed" } }, { status: 403 });
  }
  const admin = await requireAdmin(request, LICENSE_ADMIN_SCOPE);
  if (admin.response) return admin.response;
  try {
    const deps = await licenseDeps();
    const result = await run({ db: deps.db, config: deps.config, now: () => new Date(), ip: resolveClientIp(request) });
    return NextResponse.json(result.body, { status: result.status ?? 200 });
  } catch (err) {
    if (err instanceof ApiError) return NextResponse.json(err.toBody(), { status: err.status });
    console.error("[License Admin]", err);
    return NextResponse.json({ error: { code: "internal", message: "license service error" } }, { status: 500 });
  }
}

/** True when the Origin header (if sent) is this server's own origin. Requests without Origin are same-origin or non-browser. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}
