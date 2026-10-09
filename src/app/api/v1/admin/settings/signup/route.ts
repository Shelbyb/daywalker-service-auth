import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { isSignupEnabled, setSignupEnabled } from "@/lib/signup";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  return NextResponse.json({ success: true, settings: { signup_enabled: await isSignupEnabled() } });
}

/**
 * POST { signup_enabled: boolean } — turn public self-signup on or off.
 */
export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const body = await request.json().catch(() => ({}));
  const enabled = (body as { signup_enabled?: unknown }).signup_enabled;
  if (typeof enabled !== "boolean") {
    return NextResponse.json(
      { error: "Bad Request", message: "signup_enabled must be true or false" },
      { status: 400 }
    );
  }

  const previous = await isSignupEnabled();
  await setSignupEnabled(enabled);
  await recordAudit({
    action: "settings.signup.update",
    auth: adminAuth.auth,
    metadata: { from: previous, to: enabled },
    request,
  });

  return NextResponse.json({
    success: true,
    message: enabled ? "Public signup enabled." : "Public signup disabled.",
    settings: { signup_enabled: enabled },
  });
}
