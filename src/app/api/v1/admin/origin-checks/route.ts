import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { readOriginSummary } from "@/lib/origin-events";

export const dynamic = "force-dynamic";

/** GET ?days=30 — origin check totals, daily counts, and how many records are still queued in Valkey. */
export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  const raw = Number.parseInt(new URL(request.url).searchParams.get("days") ?? "30", 10);
  const days = Number.isFinite(raw) ? Math.min(90, Math.max(1, raw)) : 30;
  const summary = await readOriginSummary(days);
  return NextResponse.json({ success: true, days, ...summary }, { headers: { "Cache-Control": "no-store" } });
}
