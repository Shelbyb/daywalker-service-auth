import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";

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

  const [entitlements, tokens] = await Promise.all([
    dataStore.listEntitlements(id),
    dataStore.listTokens(id),
  ]);

  return NextResponse.json({
    success: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tierId: (user as any).tierId,
      tier: (user as any).tier,
      createdAt: user.createdAt,
    },
    entitlements,
    tokens,
  });
}
