import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getAuthUser,
  comparePassword,
  hashPassword,
  createSessionResponse,
  validatePasswordStrength,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";

/**
 * Change the signed-in user's password. Requires the current password.
 */
export async function POST(request: Request) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Authentication required" },
        { status: 401 }
      );
    }

    const limit = await checkRateLimit(`password-change:${authUser.id}`, 5, 15 * 60);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too Many Requests", message: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter ?? 900) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { currentPassword, newPassword } = body as {
      currentPassword?: unknown;
      newPassword?: unknown;
    };

    if (typeof currentPassword !== "string" || !currentPassword) {
      return NextResponse.json(
        { error: "Bad Request", message: "Current password is required" },
        { status: 400 }
      );
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return NextResponse.json({ error: "Bad Request", message: strengthError }, { status: 400 });
    }

    const user = await prisma.user.findFirst({
      where: { id: authUser.id, deletedAt: null },
    });
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Account not found" },
        { status: 401 }
      );
    }

    const isMatch = await comparePassword(currentPassword, user.passwordHash);
    if (!isMatch) {
      return NextResponse.json(
        { error: "Bad Request", message: "Current password is incorrect" },
        { status: 400 }
      );
    }

    if (await comparePassword(newPassword as string, user.passwordHash)) {
      return NextResponse.json(
        { error: "Bad Request", message: "New password must be different from the current password" },
        { status: 400 }
      );
    }

    // Bumping sessionVersion signs out every other device
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await hashPassword(newPassword as string),
        sessionVersion: { increment: 1 },
      },
    });
    await recordAudit({ action: "auth.password.change", auth: { user: authUser }, request });

    // Issue a fresh session for the current browser
    return createSessionResponse(updated, { message: "Password updated. Other sessions were signed out." });
  } catch (err) {
    console.error("[Change Password Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to change password" },
      { status: 500 }
    );
  }
}
