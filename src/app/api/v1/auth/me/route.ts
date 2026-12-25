import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { isNameWithinLimit, normalizeDisplayName } from "@/lib/profile-name";

export async function GET(request: Request) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser) {
      return NextResponse.json(
        { error: "Unauthorized", message: "Not authenticated" },
        { status: 401 }
      );
    }

    try {
      const dbUser = await prisma.user.findUnique({
        where: { id: authUser.id },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          mfaEnabled: true,
          tierId: true,
          tier: {
            include: {
              services: true,
            },
          },
          createdAt: true,
          entitlements: {
            include: {
              service: true,
            },
          },
        },
      });

      if (dbUser) {
        return NextResponse.json({
          user: dbUser,
        });
      }
    } catch (err) {
      console.warn("[Auth Me] Database lookup failed:", (err as Error).message);
    }

    return NextResponse.json({
      user: {
        id: authUser.id,
        email: authUser.email,
        name: authUser.name,
        role: authUser.role,
        entitlements: [],
      },
    });
  } catch (err) {
    console.error("[Auth Me Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to retrieve user profile" },
      { status: 500 }
    );
  }
}

/**
 * Update the signed-in user's own profile. Currently only `name` is editable.
 */
export async function PATCH(request: Request) {
  const authUser = await getAuthUser(request);
  if (!authUser) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Not authenticated" },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const { name } = body as { name?: unknown };
  if (typeof name !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "name is required" }, { status: 400 });
  }
  const cleanName = normalizeDisplayName(name);
  if (!isNameWithinLimit(cleanName)) {
    return NextResponse.json(
      { error: "Bad Request", message: "Name must be 100 characters or fewer" },
      { status: 400 }
    );
  }

  try {
    const user = await prisma.user.update({
      where: { id: authUser.id },
      data: { name: cleanName || null },
      select: { id: true, email: true, name: true, role: true },
    });
    await recordAudit({
      action: "user.profile.update",
      auth: { user: authUser },
      targetType: "user",
      targetId: authUser.id,
      metadata: { name: user.name },
      request,
    });
    return NextResponse.json({ success: true, user });
  } catch (err) {
    console.error("[Auth Me Update Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to update profile" },
      { status: 500 }
    );
  }
}
