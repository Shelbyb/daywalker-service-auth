import { NextResponse } from "next/server";
import { requireAdmin, resolveClientIp } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { revokeSigningKey } from "@/lib/signing-keys";
import { revokeFamiliesForKey } from "@/lib/refresh-families";

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "admin:revoke");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  const ip = resolveClientIp(request);
  let body: { type?: string; target?: string; reason?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  const { type, target, reason } = body;
  if (!type || !target) {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: "'type' (service, key, token, domain) and 'target' are required" },
      { status: 400 }
    );
  }

  const cleanTarget = target.trim();
  const cleanReason = reason?.trim() || null;

  try {
    switch (type.toLowerCase()) {
      case "service": {
        const service =
          (await dataStore.getServiceBySlug(cleanTarget)) ?? (await dataStore.getServiceById(cleanTarget));
        if (!service) {
          return NextResponse.json(
            { error: "NOT_FOUND", message: `Service '${cleanTarget}' not found` },
            { status: 404 }
          );
        }
        await dataStore.updateServiceStatus(service.id, "REVOKED", cleanReason);
        await recordAudit({
          action: "admin.revoke_service",
          targetType: "SERVICE",
          targetId: service.id,
          request,
          metadata: {
            serviceSlug: service.slug,
            reason: cleanReason,
            ip,
          },
        });
        return NextResponse.json({
          ok: true,
          type: "service",
          serviceSlug: service.slug,
          status: "REVOKED",
          revokedAt: new Date().toISOString(),
        });
      }

      case "key": {
        // cleanTarget is keyId. Find key or revoke across services
        // Revoke signing key and any bound OAuth session families
        await revokeFamiliesForKey(cleanTarget, cleanReason ?? "revoked_by_admin");
        // Also revoke key record in db
        const services = await dataStore.listServices();
        let revokedCount = 0;
        for (const s of services) {
          const res = await revokeSigningKey(s.id, cleanTarget, request);
          if (res.ok) revokedCount++;
        }
        await recordAudit({
          action: "admin.revoke_key",
          targetType: "SIGNING_KEY",
          targetId: cleanTarget,
          request,
          metadata: {
            keyId: cleanTarget,
            reason: cleanReason,
            revokedInServicesCount: revokedCount,
            ip,
          },
        });
        return NextResponse.json({
          ok: true,
          type: "key",
          keyId: cleanTarget,
          status: "REVOKED",
          revokedAt: new Date().toISOString(),
        });
      }

      case "token": {
        const token =
          (await dataStore.getTokenById(cleanTarget)) ??
          (await dataStore.findTokenByHash(cleanTarget));
        if (!token) {
          return NextResponse.json(
            { error: "NOT_FOUND", message: `API Token '${cleanTarget}' not found` },
            { status: 404 }
          );
        }
        await dataStore.revokeToken(token.id);
        await recordAudit({
          action: "admin.revoke_token",
          targetType: "API_TOKEN",
          targetId: token.id,
          request,
          metadata: {
            tokenId: token.id,
            reason: cleanReason,
            ip,
          },
        });
        return NextResponse.json({
          ok: true,
          type: "token",
          tokenId: token.id,
          status: "REVOKED",
          revokedAt: new Date().toISOString(),
        });
      }

      case "domain": {
        const domain = cleanTarget.toLowerCase();
        await dataStore.revokeDomain(domain, cleanReason ?? undefined, adminAuth.user?.email || "admin");
        await recordAudit({
          action: "admin.revoke_domain",
          targetType: "DOMAIN",
          targetId: domain,
          request,
          metadata: {
            domain,
            reason: cleanReason,
            ip,
          },
        });
        return NextResponse.json({
          ok: true,
          type: "domain",
          domain,
          status: "REVOKED",
          revokedAt: new Date().toISOString(),
        });
      }

      default:
        return NextResponse.json(
          { error: "INVALID_REQUEST", message: `Unknown revocation type: '${type}'. Must be service, key, token, or domain.` },
          { status: 400 }
        );
    }
  } catch (err: any) {
    console.error("[Admin Revoke Error]", err);
    return NextResponse.json(
      { error: "INTERNAL_ERROR", message: err?.message || "Failed to process revocation" },
      { status: 500 }
    );
  }
}
