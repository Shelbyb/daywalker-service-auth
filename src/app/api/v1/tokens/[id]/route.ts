import { NextResponse } from "next/server";
import { normalizeAllowlist } from "@/lib/caller-allowlist";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";
import { recordAudit } from "@/lib/audit";
import { checkAdditionalServices } from "@/lib/token-services";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tokens:read");
  if (auth.response) {
    return auth.response;
  }

  const { id } = await params;
  const token = await dataStore.getTokenById(id);

  if (!token) {
    return NextResponse.json(
      { error: "Not Found", message: "Token not found" },
      { status: 404 }
    );
  }

  if (auth.user.role !== "ADMIN" && token.userId !== auth.user.id) {
    return NextResponse.json(
      { error: "Forbidden", message: "Unauthorized to view this token" },
      { status: 403 }
    );
  }

  return NextResponse.json({
    success: true,
    token,
  });
}

export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tokens:write");
  if (auth.response) {
    return auth.response;
  }

  try {
    const { id } = await params;
    const body = await request.json();
    const { name, allowedOrigins, additionalServiceIds } = body;

    const existing = await dataStore.getTokenById(id);
    if (!existing) {
      return NextResponse.json(
        { error: "Not Found", message: "Token not found" },
        { status: 404 }
      );
    }

    // Admin can update any token; Regular user can only update their own
    if (auth.user.role !== "ADMIN" && existing.userId !== auth.user.id) {
      return NextResponse.json(
        { error: "Forbidden", message: "Unauthorized to update this token" },
        { status: 403 }
      );
    }

    if (existing.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Bad Request", message: `Cannot update a ${existing.status.toLowerCase()} token` },
        { status: 400 }
      );
    }

    // Allowed callers: IPs, CIDR ranges, or domains (verified against the connecting IP)
    let processedOrigins: string[] | undefined = undefined;
    if (allowedOrigins !== undefined) {
      const allowlist = normalizeAllowlist(allowedOrigins);
      if (!allowlist.ok) {
        return NextResponse.json({ error: "Bad Request", message: allowlist.message }, { status: 400 });
      }
      processedOrigins = allowlist.entries;
    }

    // Services this token covers besides its primary one (replaces the current list)
    let extraServiceIds: string[] | undefined = undefined;
    if (additionalServiceIds !== undefined) {
      const extras = await checkAdditionalServices(additionalServiceIds, existing.serviceId, auth.user);
      if (!extras.ok) {
        return NextResponse.json({ error: extras.error, message: extras.message }, { status: extras.status });
      }
      extraServiceIds = extras.serviceIds;
    }

    const updated = await dataStore.updateToken(
      id,
      {
        name: name !== undefined ? String(name).trim() : undefined,
        allowedOrigins: processedOrigins,
        additionalServiceIds: extraServiceIds,
      },
      auth.user.role === "ADMIN" ? undefined : auth.user.id
    );

    if (!updated) {
      return NextResponse.json(
        { error: "Not Found", message: "Token not found or unauthorized to update" },
        { status: 404 }
      );
    }

    await recordAudit({
      action: "token.update",
      targetType: "token",
      targetId: id,
      metadata: {
        name: updated.name,
        serviceId: updated.serviceId,
        changedFields: Object.keys(body ?? {}).filter((k) => body[k] !== undefined),
        ...(processedOrigins !== undefined ? { allowedOrigins: processedOrigins } : {}),
        ...(extraServiceIds !== undefined ? { additionalServiceIds: extraServiceIds } : {}),
      },
      auth: auth.auth,
      request,
    });

    return NextResponse.json({
      success: true,
      message: "API token updated successfully",
      token: updated,
    });
  } catch (err) {
    console.error("[Update Token Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to update API token" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tokens:write");
  if (auth.response) {
    return auth.response;
  }

  const { id } = await params;

  // Admin can revoke any token; Regular user can only revoke their own
  const userIdFilter = auth.user.role === "ADMIN" ? undefined : auth.user.id;
  const success = await dataStore.revokeToken(id, userIdFilter);

  if (!success) {
    return NextResponse.json(
      { error: "Not Found", message: "Token not found or unauthorized to revoke" },
      { status: 404 }
    );
  }

  await recordAudit({
    action: "token.revoke",
    targetType: "token",
    targetId: id,
    auth: auth.auth,
    request,
  });

  return NextResponse.json({
    success: true,
    message: "API token revoked successfully",
  });
}
