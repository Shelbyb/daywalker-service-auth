import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { prisma } from "@/lib/prisma";
import { validatePasswordStrength } from "@/lib/password";
import { recordAudit } from "@/lib/audit";
import { Role } from "@prisma/client";

/** Bump sessionVersion so the user's existing sessions are revoked. */
async function revokeUserSessions(id: string) {
  try {
    await prisma.user.update({
      where: { id },
      data: { sessionVersion: { increment: 1 } },
    });
  } catch (err) {
    console.warn("[Admin Users] Failed to revoke sessions for", id, (err as Error).message);
  }
}

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "users:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const user = await dataStore.getUserById(id);

  if (!user) {
    return NextResponse.json(
      { error: "Not Found", message: "User not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tierId: (user as any).tierId,
      tier: (user as any).tier,
    },
  });
}

export async function PATCH(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "users:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;
  const body = await request.json();

  const existing = await dataStore.getUserById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Not Found", message: "User not found" },
      { status: 404 }
    );
  }

  // Validate tier if passed
  if (body.tierId !== undefined && body.tierId !== null) {
    const tier = await dataStore.getTierById(body.tierId);
    if (!tier) {
      return NextResponse.json(
        { error: "Bad Request", message: "Billing tier not found" },
        { status: 400 }
      );
    }
  }

  if (body.password !== undefined) {
    const passwordError = validatePasswordStrength(body.password);
    if (passwordError) {
      return NextResponse.json(
        { error: "Bad Request", message: passwordError },
        { status: 400 }
      );
    }
  }

  const newRole =
    body.role === "ADMIN" ? Role.ADMIN : body.role === "USER" ? Role.USER : undefined;

  const updated = await dataStore.updateUser(id, {
    email: body.email !== undefined ? body.email : undefined,
    name: body.name !== undefined ? body.name : undefined,
    role: newRole,
    tierId: body.tierId !== undefined ? body.tierId : undefined,
    password: body.password !== undefined ? body.password : undefined,
  });

  const roleChanged = newRole !== undefined && newRole !== existing.role;
  const passwordChanged = body.password !== undefined;
  const existingTierId = (existing as any).tierId ?? null;

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (body.email !== undefined && body.email !== existing.email) {
    changes.email = { from: existing.email, to: body.email };
  }
  if (body.name !== undefined && body.name !== existing.name) {
    changes.name = { from: existing.name, to: body.name };
  }
  if (roleChanged) {
    changes.role = { from: existing.role, to: newRole };
  }
  if (body.tierId !== undefined && body.tierId !== existingTierId) {
    changes.tierId = { from: existingTierId, to: body.tierId };
  }

  if (roleChanged || passwordChanged) {
    await revokeUserSessions(id);
  }

  await recordAudit({
    action: "user.update",
    targetType: "user",
    targetId: id,
    metadata: {
      email: existing.email,
      changedFields: Object.keys(changes),
      changes,
      passwordChanged,
      sessionsRevoked: roleChanged || passwordChanged,
    },
    auth: adminAuth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    message: "User updated successfully",
    user: updated,
  });
}

export async function DELETE(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "users:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const { id } = await params;

  if (adminAuth.user.id === id) {
    return NextResponse.json(
      { error: "Forbidden", message: "Cannot delete your own admin account" },
      { status: 403 }
    );
  }

  const existing = await dataStore.getUserById(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Not Found", message: "User not found" },
      { status: 404 }
    );
  }

  await dataStore.deleteUser(id);
  await revokeUserSessions(id);

  await recordAudit({
    action: "user.delete",
    targetType: "user",
    targetId: id,
    metadata: { email: existing.email, name: existing.name, role: existing.role },
    auth: adminAuth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    message: "User deleted successfully",
  });
}
