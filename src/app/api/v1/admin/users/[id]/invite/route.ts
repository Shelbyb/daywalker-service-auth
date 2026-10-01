import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { sendInviteEmail, sendPasswordResetEmail } from "@/lib/account-tokens";

/**
 * (Re)send an account email to a user.
 * Body: { type?: "invite" | "reset" } — defaults to "invite".
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const adminAuth = await requireAdmin(request, "users:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const type = (body as { type?: string }).type === "reset" ? "reset" : "invite";

  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!user) {
    return NextResponse.json({ error: "Not Found", message: "User not found" }, { status: 404 });
  }

  try {
    if (type === "reset") {
      await sendPasswordResetEmail(user);
    } else {
      await sendInviteEmail(user, adminAuth.user.name || adminAuth.user.email);
    }
  } catch (err) {
    return NextResponse.json(
      { error: "Bad Gateway", message: `Email could not be sent: ${(err as Error).message}` },
      { status: 502 }
    );
  }

  await recordAudit({
    action: type === "reset" ? "user.password_reset_sent" : "user.invite_sent",
    auth: adminAuth.auth,
    targetType: "user",
    targetId: user.id,
    metadata: { email: user.email },
    request,
  });

  return NextResponse.json({
    success: true,
    message: `${type === "reset" ? "Password reset" : "Invite"} email sent to ${user.email}`,
  });
}
