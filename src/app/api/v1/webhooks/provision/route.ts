import { NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { constantTimeCompare } from "@/lib/encryption";
import { getWebhookSecret } from "@/lib/env";
import { recordAudit } from "@/lib/audit";
import { sendInviteEmail } from "@/lib/account-tokens";

export async function POST(request: Request) {
  // Fail closed: provisioning grants paid access, so it must be authenticated.
  const expectedSecret = getWebhookSecret();
  if (!expectedSecret) {
    console.error("[Webhook Provision] WEBHOOK_SECRET is not configured; rejecting request");
    return NextResponse.json(
      { error: "Service Unavailable", message: "Webhook provisioning is not configured" },
      { status: 503 }
    );
  }
  const providedSecret = request.headers.get("x-webhook-secret") || "";
  if (!constantTimeCompare(providedSecret, expectedSecret)) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Invalid webhook secret" },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { email, serviceSlug, action } = body;

    if (!email || !serviceSlug || !action) {
      return NextResponse.json(
        {
          error: "Bad Request",
          message: "email, serviceSlug, and action ('grant' | 'revoke') are required",
        },
        { status: 400 }
      );
    }

    const service = await dataStore.getServiceBySlug(serviceSlug);
    if (!service) {
      return NextResponse.json(
        { error: "Not Found", message: `Service with slug '${serviceSlug}' not found` },
        { status: 404 }
      );
    }

    let user = await dataStore.getUserByEmail(email);
    if (!user && action === "grant") {
      // Auto-provision user account if external customer is newly subscribed
      user = await dataStore.createUser({
        email: email.toLowerCase().trim(),
        name: email.split("@")[0],
        role: "USER",
      });
      // Let the new customer set their own password
      await sendInviteEmail(user, null).catch((err) =>
        console.error("[Webhook Provision] Invite email failed:", (err as Error).message)
      );
    }

    if (!user) {
      return NextResponse.json(
        { error: "Not Found", message: `User with email '${email}' not found` },
        { status: 404 }
      );
    }

    if (action === "grant" || action === "revoke") {
      await recordAudit({
        action: `billing.entitlement.${action}`,
        actor: { type: "SYSTEM", email: "webhook:provision" },
        targetType: "user",
        targetId: user.id,
        metadata: { email: user.email, serviceSlug },
        request,
      });
    }

    if (action === "grant") {
      const entitlement = await dataStore.grantEntitlement(user.id, service.id);
      return NextResponse.json({
        success: true,
        message: `Entitlement for service '${service.name}' granted to ${user.email}`,
        entitlement,
      });
    } else if (action === "revoke") {
      await dataStore.revokeEntitlement(user.id, service.id);
      return NextResponse.json({
        success: true,
        message: `Entitlement for service '${service.name}' revoked from ${user.email}`,
      });
    } else {
      return NextResponse.json(
        { error: "Bad Request", message: "Invalid action. Use 'grant' or 'revoke'." },
        { status: 400 }
      );
    }
  } catch (err) {
    console.error("[Webhook Provision Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Webhook processing failed" },
      { status: 500 }
    );
  }
}
