import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { stripeModeFromKey } from "@/lib/stripe";
import Stripe from "stripe";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const rawSettings = await dataStore.getAllSettings();
    
    // Mask sensitive keys for secure display in UI
    const maskKey = (key: string | undefined | null) => {
      if (!key) return "";
      if (key.length <= 10) return "••••••••";
      return `${key.substring(0, 7)}...${key.substring(key.length - 4)}`;
    };

    const pubKey = rawSettings["stripe_publishable_key"]?.value || "";
    const secKey = rawSettings["stripe_secret_key"]?.value || "";
    const whSec = rawSettings["stripe_webhook_secret"]?.value || "";
    const currency = rawSettings["stripe_currency"]?.value || "usd";
    const testMode = rawSettings["stripe_test_mode"]?.value !== "false";

    return NextResponse.json({
      success: true,
      settings: {
        stripe_publishable_key: pubKey,
        stripe_secret_key_masked: maskKey(secKey),
        stripe_has_secret_key: Boolean(secKey && secKey.length > 5),
        stripe_webhook_secret_masked: maskKey(whSec),
        stripe_has_webhook_secret: Boolean(whSec && whSec.length > 5),
        stripe_currency: currency,
        stripe_test_mode: testMode,
      },
    });
  } catch (err) {
    console.error("[Get Settings Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to retrieve system settings" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const {
      stripe_publishable_key,
      stripe_secret_key,
      stripe_webhook_secret,
      stripe_currency,
      stripe_test_mode,
      action,
    } = body;

    // Handle "test_connection" action
    if (action === "test_connection") {
      const secKey =
        stripe_secret_key ||
        (await dataStore.getSetting("stripe_secret_key")) ||
        "";
      if (!secKey || secKey.length < 5) {
        return NextResponse.json(
          {
            success: false,
            message: "No Stripe Secret Key configured. Please enter a valid key first.",
          },
          { status: 400 }
        );
      }

      // Real round-trip to the Stripe API with the provided/stored key
      const started = Date.now();
      try {
        const account = await new Stripe(secKey).accounts.retrieve(null);
        const mode = stripeModeFromKey(secKey);
        return NextResponse.json({
          success: true,
          message: `Stripe connection successful (${mode === "live" ? "Live Mode" : "Test Mode"}).`,
          details: {
            account: account.id,
            businessName: account.business_profile?.name || account.settings?.dashboard?.display_name || null,
            chargesEnabled: account.charges_enabled,
            mode,
            latencyMs: Date.now() - started,
          },
        });
      } catch (err) {
        return NextResponse.json(
          { success: false, message: `Stripe rejected the key: ${(err as Error).message}` },
          { status: 400 }
        );
      }
    }

    if (stripe_publishable_key !== undefined) {
      await dataStore.setSetting("stripe_publishable_key", stripe_publishable_key.trim(), {
        isEncrypted: false,
        description: "Stripe Publishable API Key",
      });
    }

    if (stripe_secret_key !== undefined && stripe_secret_key.trim().length > 0) {
      await dataStore.setSetting("stripe_secret_key", stripe_secret_key.trim(), {
        isEncrypted: true,
        description: "Stripe Secret Key",
      });
    }

    if (stripe_webhook_secret !== undefined && stripe_webhook_secret.trim().length > 0) {
      await dataStore.setSetting("stripe_webhook_secret", stripe_webhook_secret.trim(), {
        isEncrypted: true,
        description: "Stripe Webhook Signing Secret",
      });
    }

    if (stripe_currency !== undefined) {
      await dataStore.setSetting("stripe_currency", stripe_currency.toLowerCase().trim(), {
        isEncrypted: false,
        description: "Default Stripe Checkout Currency",
      });
    }

    if (stripe_test_mode !== undefined) {
      await dataStore.setSetting("stripe_test_mode", String(Boolean(stripe_test_mode)), {
        isEncrypted: false,
        description: "Stripe Test Mode Simulator",
      });
    }

    await recordAudit({
      action: "settings.stripe.update",
      auth: adminAuth.auth,
      metadata: {
        changed: Object.keys(body).filter((k) => k !== "action" && body[k] !== undefined && body[k] !== ""),
      },
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Stripe payment gateway settings saved securely.",
    });
  } catch (err) {
    console.error("[Update Settings Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to update system settings" },
      { status: 500 }
    );
  }
}
