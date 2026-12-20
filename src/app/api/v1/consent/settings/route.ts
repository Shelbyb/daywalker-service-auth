import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { DEFAULT_CONSENT_TEXT } from "@/lib/consent";

export const dynamic = "force-dynamic";

const MAX_TEXT = 500;
const REGION_PATTERN = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;

type Scope = "PLATFORM" | "USER" | "APPLICATION";

function parseScope(value: unknown): Scope | null {
  return value === "PLATFORM" || value === "USER" || value === "APPLICATION" ? value : null;
}

/**
 * Who may read or change a level: PLATFORM is administrators only; USER is the account itself or an
 * administrator; APPLICATION is the application's owner or an administrator.
 */
async function authorize(scope: Scope, scopeId: string | null, user: { id: string; role: string }): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  if (scope === "PLATFORM") return false;
  if (scope === "USER") return scopeId === user.id;
  if (!scopeId) return false;
  const app = await prisma.application.findUnique({ where: { id: scopeId }, select: { ownerId: true } });
  return app?.ownerId === user.id;
}

function validationError(message: string) {
  return NextResponse.json({ error: "Bad Request", message }, { status: 400 });
}

/** GET ?scope=PLATFORM|USER|APPLICATION&scopeId=… — the level's settings (defaults when none are saved). */
export async function GET(request: Request) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const scope = parseScope(params.get("scope"));
  if (!scope) return validationError("scope must be PLATFORM, USER or APPLICATION");
  const scopeId = scope === "PLATFORM" ? null : params.get("scopeId");
  if (scope !== "PLATFORM" && !scopeId) return validationError("scopeId is required");
  if (!(await authorize(scope, scopeId, user))) {
    return NextResponse.json({ error: "Forbidden", message: "You can't view these settings" }, { status: 403 });
  }

  const row = await prisma.consentConfig.findFirst({ where: { scope, scopeId } });
  return NextResponse.json({
    success: true,
    settings: row
      ? { scope, scopeId, enabled: row.enabled, text: row.text, fingerprintEnabled: row.fingerprintEnabled, disabledRegions: row.disabledRegions }
      : { scope, scopeId, enabled: false, text: DEFAULT_CONSENT_TEXT, fingerprintEnabled: false, disabledRegions: [] },
  });
}

/**
 * PUT — body { scope, scopeId?, enabled?, text?, fingerprintEnabled?, disabledRegions? }.
 * Fingerprinting only has effect when the platform level also allows it, and only administrators can
 * change the platform level. Every change is audited with the field names, not the text.
 */
export async function PUT(request: Request) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized", message: "Authentication required" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const scope = parseScope(body.scope);
  if (!scope) return validationError("scope must be PLATFORM, USER or APPLICATION");
  const scopeId = scope === "PLATFORM" ? null : typeof body.scopeId === "string" ? body.scopeId : null;
  if (scope !== "PLATFORM" && !scopeId) return validationError("scopeId is required");
  if (!(await authorize(scope, scopeId, user))) {
    return NextResponse.json({ error: "Forbidden", message: "You can't change these settings" }, { status: 403 });
  }

  const data: Record<string, unknown> = {};
  const changed: string[] = [];
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") return validationError("enabled must be true or false");
    data.enabled = body.enabled;
    changed.push("enabled");
  }
  if (body.text !== undefined) {
    if (typeof body.text !== "string" || !body.text.trim()) return validationError("text must be a non-empty string");
    if (body.text.length > MAX_TEXT) return validationError(`text must be at most ${MAX_TEXT} characters`);
    data.text = body.text.trim();
    changed.push("text");
  }
  if (body.fingerprintEnabled !== undefined) {
    if (typeof body.fingerprintEnabled !== "boolean") return validationError("fingerprintEnabled must be true or false");
    data.fingerprintEnabled = body.fingerprintEnabled;
    changed.push("fingerprintEnabled");
  }
  if (body.disabledRegions !== undefined) {
    if (!Array.isArray(body.disabledRegions) || body.disabledRegions.length > 100) {
      return validationError("disabledRegions must be a list of up to 100 region codes");
    }
    const regions = body.disabledRegions.map((r) => (typeof r === "string" ? r.trim().toUpperCase() : ""));
    if (!regions.every((r) => REGION_PATTERN.test(r))) {
      return validationError("Region codes look like US or US-CA");
    }
    data.disabledRegions = Array.from(new Set(regions));
    changed.push("disabledRegions");
  }
  if (changed.length === 0) return validationError("Nothing to change");

  const existing = await prisma.consentConfig.findFirst({ where: { scope, scopeId } });
  const saved = existing
    ? await prisma.consentConfig.update({ where: { id: existing.id }, data })
    : await prisma.consentConfig.create({ data: { scope, scopeId, ...data } });

  await recordAudit({
    action: "consent.settings.update",
    targetType: "ConsentConfig",
    targetId: scopeId ?? scope,
    metadata: { scope, changed },
    actor: { id: user.id, email: user.email, type: "USER" },
    request,
  });
  return NextResponse.json({
    success: true,
    settings: { scope, scopeId, enabled: saved.enabled, text: saved.text, fingerprintEnabled: saved.fingerprintEnabled, disabledRegions: saved.disabledRegions },
  });
}
