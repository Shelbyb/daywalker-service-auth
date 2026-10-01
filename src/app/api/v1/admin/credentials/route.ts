import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "credentials:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const credentials = await dataStore.listClientCredentials();
    return NextResponse.json({
      success: true,
      credentials,
    });
  } catch (err) {
    console.error("[List Credentials Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to list client credentials" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const adminAuth = await requireAdmin(request, "credentials:write");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const body = await request.json();
    const {
      name,
      description,
      scopes,
      allowedOrigins,
      rateLimitPerMinute,
      rateLimitPerHour,
      expiresAt,
    } = body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return NextResponse.json(
        { error: "Bad Request", message: "Credential name is required" },
        { status: 400 }
      );
    }

    // Process scopes
    let processedScopes: string[] = ["*"];
    if (Array.isArray(scopes) && scopes.length > 0) {
      processedScopes = scopes.map((s) => String(s).trim()).filter(Boolean);
    }

    // Process allowedOrigins
    let processedOrigins: string[] = [];
    if (Array.isArray(allowedOrigins)) {
      processedOrigins = allowedOrigins.map((o) => String(o).trim()).filter(Boolean);
    } else if (typeof allowedOrigins === "string" && allowedOrigins.trim()) {
      processedOrigins = allowedOrigins.split(/[\n,]+/).map((o) => o.trim()).filter(Boolean);
    }

    const { credential, clientSecret } = await dataStore.createClientCredential({
      name: name.trim(),
      description: description ? String(description).trim() : null,
      scopes: processedScopes,
      allowedOrigins: processedOrigins,
      rateLimitPerMinute: rateLimitPerMinute ? parseInt(String(rateLimitPerMinute), 10) : 120,
      rateLimitPerHour: rateLimitPerHour ? parseInt(String(rateLimitPerHour), 10) : 5000,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
    });

    await recordAudit({
      action: "credential.create",
      targetType: "credential",
      targetId: credential.id,
      metadata: {
        name: credential.name,
        clientId: credential.clientId,
        scopes: processedScopes,
        allowedOrigins: processedOrigins,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      },
      auth: adminAuth.auth,
      request,
    });

    return NextResponse.json(
      {
        success: true,
        message:
          "Client credentials generated successfully. Store the raw Client Secret safely as it will never be displayed again.",
        credential,
        clientSecret, // Single-reveal secret display
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[Create Credential Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to create client credential" },
      { status: 500 }
    );
  }
}
