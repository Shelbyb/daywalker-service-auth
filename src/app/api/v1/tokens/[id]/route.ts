import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";

interface Params {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tokens:write");
  if (auth.response) {
    return auth.response;
  }

  const { id } = await params;

  // Admin can revoke any token; Regular user can only revoke their own
  const userIdFilter = auth.user.role === "ADMIN" ? undefined : auth.user.id;
  const success = await dataStore.revokeToken(id, userIdFilter);

  if (!success) {
    return NextResponse.json(
      { error: "Not Found", message: "Token not found or unauthorized to revoke" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    message: "API token revoked successfully",
  });
}
