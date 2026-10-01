import { NextResponse } from "next/server";
import { COOKIE_NAME, getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";

/**
 * End the current session. Pass `{ "all": true }` to revoke every session for
 * this account on all devices.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const everywhere = (body as { all?: unknown }).all === true;

  if (everywhere) {
    const authUser = await getAuthUser(request);
    if (authUser) {
      await prisma.user.update({
        where: { id: authUser.id },
        data: { sessionVersion: { increment: 1 } },
      });
      await recordAudit({ action: "auth.logout.all", auth: { user: authUser }, request });
    }
  }

  const response = NextResponse.json({
    success: true,
    message: everywhere ? "Signed out of all sessions" : "Logged out successfully",
  });

  response.cookies.set({
    name: COOKIE_NAME,
    value: "",
    httpOnly: true,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
  });

  return response;
}
