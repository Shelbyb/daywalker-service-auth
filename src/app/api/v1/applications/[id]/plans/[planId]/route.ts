import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import { annualSavingsPercent, normalizePlan, updatePlan } from "@/lib/app-plans";
import prisma from "@/lib/prisma";

type Params = { params: Promise<{ id: string; planId: string }> };

/**
 * PATCH validates the merged result of the stored plan and the patch, so a price change
 * still respects the annual-price and free-plan rules.
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id, planId } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const existing = await prisma.appPlan.findFirst({ where: { id: planId, applicationId: application.id } });
  if (!existing) return NextResponse.json({ error: "Not Found", message: "Plan not found" }, { status: 404 });

  let patch: Record<string, unknown>;
  try {
    patch = (await request.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }

  const merged = normalizePlan({
    name: existing.name,
    description: existing.description,
    currency: existing.currency,
    monthlyPriceCents: existing.monthlyPriceCents,
    annualPriceCents: existing.annualPriceCents,
    trialDays: existing.trialDays,
    monthlyRequests: existing.monthlyRequests,
    requestsPerHour: existing.requestsPerHour,
    monthlyUniqueUsers: existing.monthlyUniqueUsers,
    features: existing.features,
    isDefault: existing.isDefault,
    ...patch,
  });
  if (!merged.ok) return NextResponse.json({ error: "Bad Request", message: merged.message }, { status: 400 });

  const status = patch.status;
  if (status !== undefined && status !== "ACTIVE" && status !== "REVOKED") {
    return NextResponse.json({ error: "Bad Request", message: "status must be ACTIVE or REVOKED" }, { status: 400 });
  }

  // An archived plan cannot stay the default, or signups would land on it.
  const isArchiving = status === "REVOKED";
  const updated = await updatePlan(application.id, planId, {
    ...merged.value,
    isDefault: isArchiving ? false : merged.value.isDefault,
    ...(status !== undefined ? { status: status as "ACTIVE" | "REVOKED" } : {}),
  });
  if (!updated) return NextResponse.json({ error: "Not Found", message: "Plan not found" }, { status: 404 });

  return NextResponse.json({
    success: true,
    plan: { ...updated, annualSavingsPercent: annualSavingsPercent(updated.monthlyPriceCents, updated.annualPriceCents) },
  });
}
