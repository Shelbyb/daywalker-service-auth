import { NextResponse } from "next/server";
import { getAdminOpenApiSpec, getUserOpenApiSpec } from "@/lib/swagger";
import { getAuthUser } from "@/lib/auth";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const requestedView = url.searchParams.get("view") || url.searchParams.get("role");

  // Check authenticated session
  const user = await getAuthUser(request);
  const isAdmin = user?.role === "ADMIN";

  if (requestedView === "admin") {
    // Only administrators can view the full admin OpenAPI spec
    if (isAdmin) {
      return NextResponse.json(getAdminOpenApiSpec());
    }
    // Fallback to user spec for non-admin viewers
    return NextResponse.json(getUserOpenApiSpec());
  }

  if (requestedView === "user") {
    return NextResponse.json(getUserOpenApiSpec());
  }

  // If user is Admin, default to Admin spec, otherwise User spec
  if (isAdmin) {
    return NextResponse.json(getAdminOpenApiSpec());
  }

  return NextResponse.json(getUserOpenApiSpec());
}
