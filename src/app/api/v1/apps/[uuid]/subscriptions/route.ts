import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";

type Params = { params: Promise<{ uuid: string }> };

/**
 * GET /api/v1/apps/:uuid/subscriptions — the signed-in buyer's own subscriptions to this application
 * (order history). Only the caller's rows are returned; there is no way to list another buyer's.
 */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;

  const { uuid } = await params;
  const application = await prisma.application.findUnique({
    where: { uuid },
    select: { id: true, status: true, disabledAt: true },
  });
  if (!application || application.status !== "ACTIVE" || application.disabledAt) {
    return NextResponse.json({ error: "Not Found", message: "Application not found" }, { status: 404 });
  }

  const rows = await prisma.appSubscription.findMany({
    where: { userId: auth.user.id, applicationId: application.id },
    orderBy: { createdAt: "desc" },
    select: {
      uuid: true,
      status: true,
      createdAt: true,
      plan: { select: { name: true, currency: true, monthlyPriceCents: true, annualPriceCents: true } },
    },
  });

  return NextResponse.json({
    subscriptions: rows.map((r) => ({
      id: r.uuid,
      status: r.status,
      createdAt: r.createdAt,
      plan: { name: r.plan.name, currency: r.plan.currency, monthlyPriceCents: r.plan.monthlyPriceCents, annualPriceCents: r.plan.annualPriceCents },
    })),
  });
}
