import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listAllApplications } from "@/lib/admin-platform";

export const dynamic = "force-dynamic";

/** GET ?disabled=true|false&take=N — every application across owners. Administrators only. */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "users:read");
  if (adminAuth.response) return adminAuth.response;

  const params = new URL(request.url).searchParams;
  const disabledParam = params.get("disabled");
  const disabled = disabledParam === "true" ? true : disabledParam === "false" ? false : undefined;
  const take = params.get("take") ? Number(params.get("take")) : undefined;

  try {
    const applications = await listAllApplications({ disabled, take: Number.isFinite(take) ? take : undefined });
    return NextResponse.json({ success: true, applications }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[Admin List Applications Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Failed to list applications" }, { status: 500 });
  }
}
