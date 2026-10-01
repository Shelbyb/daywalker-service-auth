import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "credentials:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const { id } = await params;
    const credential = await dataStore.getClientCredentialById(id);
    if (!credential) {
      return NextResponse.json(
        { error: "Not Found", message: "Client credential not found" },
        { status: 404 }
      );
    }

    const logs = await dataStore.getClientCredentialLogs(id);

    return NextResponse.json({
      success: true,
      credential,
      logs: logs.slice(0, 50),
    });
  } catch (err) {
    console.error("[Get Credential Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to fetch client credential" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "credentials:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const { id } = await params;
    const body = await request.json();
    const {
      name,
      description,
      scopes,
      allowedOrigins,
      status,
      rateLimitPerMinute,
      rateLimitPerHour,
      expiresAt,
    } = body;

    const existing = await dataStore.getClientCredentialById(id);
    if (!existing) {
      return NextResponse.json(
        { error: "Not Found", message: "Client credential not found" },
        { status: 404 }
      );
    }

    // Process scopes if provided
    let processedScopes: string[] | undefined = undefined;
    if (scopes !== undefined) {
      if (Array.isArray(scopes)) {
        processedScopes = scopes.map((s) => String(s).trim()).filter(Boolean);
      }
    }

    // Process allowedOrigins if provided
    let processedOrigins: string[] | undefined = undefined;
    if (allowedOrigins !== undefined) {
      if (Array.isArray(allowedOrigins)) {
        processedOrigins = allowedOrigins.map((o) => String(o).trim()).filter(Boolean);
      } else if (typeof allowedOrigins === "string") {
        processedOrigins = allowedOrigins.split(/[\n,]+/).map((o) => o.trim()).filter(Boolean);
      }
    }

    const updated = await dataStore.updateClientCredential(id, {
      name: name ? String(name).trim() : undefined,
      description: description !== undefined ? (description ? String(description).trim() : null) : undefined,
      scopes: processedScopes,
      allowedOrigins: processedOrigins,
      status: status || undefined,
      rateLimitPerMinute: rateLimitPerMinute ? parseInt(String(rateLimitPerMinute), 10) : undefined,
      rateLimitPerHour: rateLimitPerHour ? parseInt(String(rateLimitPerHour), 10) : undefined,
      expiresAt: expiresAt !== undefined ? (expiresAt ? new Date(expiresAt) : null) : undefined,
    });

    await recordAudit({
      action: "credential.update",
      targetType: "credential",
      targetId: id,
      metadata: {
        name: existing.name,
        clientId: existing.clientId,
        changedFields: Object.keys(body ?? {}).filter((k) => body[k] !== undefined),
        ...(status && status !== existing.status ? { status: { from: existing.status, to: status } } : {}),
        ...(processedScopes ? { scopes: processedScopes } : {}),
      },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Client credential updated successfully",
      credential: updated,
    });
  } catch (err) {
    console.error("[Update Credential Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to update client credential" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const adminAuth = await requireAdmin(request, "credentials:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const { id } = await params;
    const existing = await dataStore.getClientCredentialById(id);
    const success = await dataStore.deleteClientCredential(id);
    if (!success) {
      return NextResponse.json(
        { error: "Not Found", message: "Client credential not found" },
        { status: 404 }
      );
    }

    await recordAudit({
      action: "credential.delete",
      targetType: "credential",
      targetId: id,
      metadata: existing ? { name: existing.name, clientId: existing.clientId } : null,
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "Client credential deleted successfully",
    });
  } catch (err) {
    console.error("[Delete Credential Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to delete client credential" },
      { status: 500 }
    );
  }
}
