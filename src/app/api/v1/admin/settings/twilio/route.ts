import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { storeVendorSecret } from "@/lib/vendor-secrets";
import { SECRET_NAMES } from "@/lib/secrets";
import {
  TWILIO_SETTING_KEYS,
  ACCOUNT_SID_PATTERN,
  VERIFY_SERVICE_SID_PATTERN,
  getTwilioSettings,
  fetchAccountStatus,
  fetchVerifyService,
} from "@/lib/twilio";

function maskSid(sid: string): string {
  return sid ? `${sid.slice(0, 4)}••••••••${sid.slice(-4)}` : "";
}

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:read");
  if (adminAuth.response) return adminAuth.response;

  const s = await getTwilioSettings();
  return NextResponse.json({
    success: true,
    settings: {
      twilio_enabled: s.enabled,
      twilio_account_sid_masked: maskSid(s.accountSid),
      twilio_verify_service_sid: s.verifyServiceSid,
      has_account_sid: Boolean(s.accountSid),
      has_auth_token: Boolean(s.authToken),
    },
  });
}

/**
 * Save Twilio settings, or `{ action: "test" }` to check the saved credentials
 * against the account and Verify service (no SMS is sent).
 */
export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "settings:write");
  if (adminAuth.response) return adminAuth.response;

  const body = await request.json().catch(() => ({}));

  if (body.action === "test") {
    const s = await getTwilioSettings();
    if (!s.accountSid || !s.authToken || !s.verifyServiceSid) {
      return NextResponse.json(
        { success: false, message: "Save the Account SID, Auth Token, and Verify Service SID first." },
        { status: 400 }
      );
    }
    const config = { accountSid: s.accountSid, authToken: s.authToken, verifyServiceSid: s.verifyServiceSid };
    try {
      const [account, service] = await Promise.all([fetchAccountStatus(config), fetchVerifyService(config)]);
      await recordAudit({ action: "settings.twilio.test", auth: adminAuth.auth, metadata: { ok: true }, request });
      return NextResponse.json({
        success: account.status === "active",
        message:
          account.status === "active"
            ? `Connected to Verify service "${service.friendlyName}"${s.enabled ? "" : " (SMS 2FA is still disabled)"}`
            : `Twilio account is ${account.status}`,
        details: { accountStatus: account.status, accountType: account.type, serviceName: service.friendlyName },
      });
    } catch (err) {
      await recordAudit({ action: "settings.twilio.test", auth: adminAuth.auth, metadata: { ok: false }, request });
      return NextResponse.json(
        { success: false, message: `Twilio check failed: ${(err as Error).message}` },
        { status: 400 }
      );
    }
  }

  const { twilio_account_sid, twilio_auth_token, twilio_verify_service_sid, twilio_enabled } = body;

  if (twilio_account_sid !== undefined && twilio_account_sid !== "" &&
      !ACCOUNT_SID_PATTERN.test(String(twilio_account_sid).trim())) {
    return NextResponse.json(
      { error: "Bad Request", message: "Account SID must start with AC followed by 32 hex characters" },
      { status: 400 }
    );
  }
  if (twilio_verify_service_sid !== undefined && twilio_verify_service_sid !== "" &&
      !VERIFY_SERVICE_SID_PATTERN.test(String(twilio_verify_service_sid).trim())) {
    return NextResponse.json(
      { error: "Bad Request", message: "Verify Service SID must start with VA followed by 32 hex characters" },
      { status: 400 }
    );
  }
  if (twilio_enabled !== undefined && typeof twilio_enabled !== "boolean") {
    return NextResponse.json({ error: "Bad Request", message: "twilio_enabled must be true or false" }, { status: 400 });
  }

  // Refuse to enable SMS 2FA until every credential is in place
  if (twilio_enabled === true) {
    const current = await getTwilioSettings();
    const accountSid = twilio_account_sid ? String(twilio_account_sid).trim() : current.accountSid;
    const authToken = twilio_auth_token ? String(twilio_auth_token) : current.authToken;
    const serviceSid = twilio_verify_service_sid ? String(twilio_verify_service_sid).trim() : current.verifyServiceSid;
    if (!accountSid || !authToken || !serviceSid) {
      return NextResponse.json(
        { error: "Bad Request", message: "Account SID, Auth Token, and Verify Service SID are required to enable SMS" },
        { status: 400 }
      );
    }
  }

  const changed: string[] = [];
  const save = async (key: string, value: string, isEncrypted: boolean, description: string) => {
    await dataStore.setSetting(key, value, { isEncrypted, description });
    changed.push(key);
  };

  if (typeof twilio_account_sid === "string" && twilio_account_sid.trim())
    await save(TWILIO_SETTING_KEYS.accountSid, twilio_account_sid.trim(), false, "Twilio Account SID");
  if (typeof twilio_auth_token === "string" && twilio_auth_token.length > 0) {
    // Secrets Manager only; the old database copy is removed. The name is logged, never the value.
    await storeVendorSecret(SECRET_NAMES.twilioAuthToken, twilio_auth_token, TWILIO_SETTING_KEYS.authToken);
    changed.push("twilio_auth_token");
  }
  if (typeof twilio_verify_service_sid === "string" && twilio_verify_service_sid.trim())
    await save(TWILIO_SETTING_KEYS.verifyServiceSid, twilio_verify_service_sid.trim(), false, "Twilio Verify Service SID");
  if (typeof twilio_enabled === "boolean")
    await save(TWILIO_SETTING_KEYS.enabled, String(twilio_enabled), false, "Offer SMS two-factor authentication");

  await recordAudit({ action: "settings.twilio.update", auth: adminAuth.auth, metadata: { changed }, request });
  return NextResponse.json({ success: true, message: "Twilio settings saved." });
}
