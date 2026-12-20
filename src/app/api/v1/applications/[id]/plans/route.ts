import { withIdempotency } from "@/lib/idempotency";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getManagedApplication } from "@/lib/applications";
import { annualSavingsPercent, createPlan, listPlans, normalizePlan } from "@/lib/app-plans";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:read");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  const plans = (await listPlans(application.id)).map((p) => ({
    ...p,
    annualSavingsPercent: annualSavingsPercent(p.monthlyPriceCents, p.annualPriceCents),
  }));
  return NextResponse.json({ success: true, plans });
}

async function handlePost(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  const { id } = await params;
  const application = await getManagedApplication(auth.user, id);
  if (!application) return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad Request", message: "Request body must be JSON" }, { status: 400 });
  }

  const result = normalizePlan((body ?? {}) as Record<string, unknown>);
  if (!result.ok) return NextResponse.json({ error: "Bad Request", message: result.message }, { status: 400 });

  const plan = await createPlan(application.id, result.value);
  return NextResponse.json(
    { success: true, plan: { ...plan, annualSavingsPercent: annualSavingsPercent(plan.monthlyPriceCents, plan.annualPriceCents) } },
    { status: 201 }
  );
}

export const POST = withIdempotency(handlePost);
