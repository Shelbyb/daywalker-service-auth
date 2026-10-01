import { NextResponse } from "next/server";
import { AVAILABLE_SCOPES } from "@/lib/credential";

export async function GET() {
  return NextResponse.json({
    success: true,
    scopes: AVAILABLE_SCOPES,
  });
}
