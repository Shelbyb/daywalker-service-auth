import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import prisma from "@/lib/prisma";
import { listPlanFeatureKeys, normalizeIncludedKeys, setPlanFeatureKeys } from "@/lib/plan-features";

type Params = { params: Promise<{ id: string }> };

/** GET: the catalog feature keys each plan includes, keyed by plan id. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const byPlan = await listPlanFeatureKeys(application.id);
  return NextResponse.json({ success: true, assignments: Object.fromEntries(byPlan) });
}

/**
 * PUT { planId, includedKeys }: replaces the set of catalog features one plan includes.
 * Feature keys come from the application's feature catalog, so every tier is built from the same list.
 */
export async function PUT(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  let body: { planId?: unknown; includedKeys?: unknown };
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }
  if (typeof body.planId !== "string") {
    return NextResponse.json({ error: "Bad Request", message: "planId is required" }, { status: 400 });
  }

  const plan = await prisma.appPlan.findFirst({ where: { id: body.planId, applicationId: application.id }, select: { id: true } });
  if (!plan) return NextResponse.json({ error: "Not Found", message: "Plan not found" }, { status: 404 });

  const keys = normalizeIncludedKeys(body.includedKeys);
  if (!keys.ok) return NextResponse.json({ error: "Bad Request", message: keys.message }, { status: 400 });

  await setPlanFeatureKeys(plan.id, keys.keys);
  return NextResponse.json({ success: true, planId: plan.id, includedKeys: keys.keys });
}
