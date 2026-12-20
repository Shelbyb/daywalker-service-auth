import { withIdempotency } from "@/lib/idempotency";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { createOnboardingLink, ensureConnectAccount, getConnectStripe } from "@/lib/connect";
import { siteUrl } from "@/lib/site-url";

/** POST /api/v1/connect/onboarding — creates the creator's connected account (once) and returns an onboarding link. */
async function handlePost(request: Request) {
  const auth = await requireAuth(request, "applications:write");
  if (auth.response) return auth.response;

  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.user.id },
      select: { id: true, email: true, stripeConnectAccountId: true },
    });
    if (!user) return NextResponse.json({ error: "Not Found", message: "User not found" }, { status: 404 });

    const stripe = await getConnectStripe();
    const accountId = await ensureConnectAccount(stripe, user);
    const url = await createOnboardingLink(stripe, accountId, siteUrl());
    return NextResponse.json({ success: true, url });
  } catch (err) {
    console.error("[Connect Onboarding Error]", err);
    return NextResponse.json({ error: "Internal Server Error", message: "Could not start Stripe onboarding" }, { status: 500 });
  }
}

export const POST = withIdempotency(handlePost);
