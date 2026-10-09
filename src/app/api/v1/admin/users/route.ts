import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { Role } from "@prisma/client";
import { validatePasswordStrength } from "@/lib/password";
import { recordAudit } from "@/lib/audit";
import { sendInviteEmail } from "@/lib/account-tokens";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "users:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const users = await dataStore.listUsers();
    return NextResponse.json({
      success: true,
      users,
    });
  } catch (err) {
    console.error("[List Users Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to list users" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "users:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const { email, name, password, role, tierId } = body;
    // Invite by email unless the admin explicitly sets an initial password
    const sendInvite = body.sendInvite ?? !password;

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        { error: "Bad Request", message: "Email is required" },
        { status: 400 }
      );
    }
    if (!sendInvite) {
      const strengthError = validatePasswordStrength(password);
      if (strengthError) {
        return NextResponse.json({ error: "Bad Request", message: strengthError }, { status: 400 });
      }
    }

    const cleanEmail = email.toLowerCase().trim();
    const existing = await dataStore.getUserByEmail(cleanEmail);
    if (existing) {
      return NextResponse.json(
        { error: "Conflict", message: `A user with email '${cleanEmail}' already exists` },
        { status: 409 }
      );
    }

    // Role assignment validation (ADMIN or USER)
    const assignedRole = role === "ADMIN" ? Role.ADMIN : Role.USER;

    // Verify tier if provided
    let finalTierId = tierId;
    if (finalTierId) {
      const tier = await dataStore.getTierById(finalTierId);
      if (!tier) {
        return NextResponse.json(
          { error: "Bad Request", message: "Specified billing tier does not exist" },
          { status: 400 }
        );
      }
    } else {
      const defaultTier = await dataStore.getDefaultTier();
      finalTierId = defaultTier?.id || null;
    }

    const newUser = await dataStore.createUser({
      email: cleanEmail,
      name: name?.trim() || null,
      // Invited users get an unguessable random password until they accept
      password: sendInvite ? undefined : password,
      role: assignedRole,
      tierId: finalTierId,
      // Invitees verify by accepting the emailed link; a directly-set password is vouched for by the admin
      emailVerified: !sendInvite,
    });

    let inviteError: string | null = null;
    if (sendInvite) {
      try {
        await sendInviteEmail(newUser, adminAuth.user.name || adminAuth.user.email);
      } catch (err) {
        inviteError = (err as Error).message;
        console.error("[Create User] Invite email failed:", err);
      }
    }

    await recordAudit({
      action: "user.create",
      auth: adminAuth.auth,
      targetType: "user",
      targetId: newUser.id,
      metadata: { email: newUser.email, role: newUser.role, tierId: newUser.tierId, invited: sendInvite },
      request,
    });

    return NextResponse.json(
      {
        success: true,
        message: sendInvite
          ? inviteError
            ? `User created, but the invite email could not be sent: ${inviteError}`
            : `User created and invite emailed to ${newUser.email}`
          : "User created successfully",
        inviteSent: sendInvite && !inviteError,
        user: {
          id: newUser.id,
          email: newUser.email,
          name: newUser.name,
          role: newUser.role,
          tierId: newUser.tierId,
          tier: (newUser as any).tier,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[Create User Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to create user" },
      { status: 500 }
    );
  }
}
