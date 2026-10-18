import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const auth = await requireAuth(request, "tokens:read");
  if (auth.response) {
    return auth.response;
  }

  try {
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
        { error: "Forbidden", message: "Unauthorized to view logs for this token" },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const origin = url.searchParams.get("origin") || undefined;
    const statusParam = url.searchParams.get("status") || undefined;
    const search = url.searchParams.get("search") || undefined;
    const periodParam = url.searchParams.get("period") || "7d";
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get("limit") || "50", 10) || 50));
    const offset = (page - 1) * limit;

    let statusCode: number | "errors" | "rate_limited" | "success" | undefined = undefined;
    if (statusParam === "errors") {
      statusCode = "errors";
    } else if (statusParam === "rate_limited" || statusParam === "429") {
      statusCode = "rate_limited";
    } else if (statusParam === "success" || statusParam === "200") {
      statusCode = "success";
    } else if (statusParam && !isNaN(parseInt(statusParam, 10))) {
      statusCode = parseInt(statusParam, 10);
    }

    const period = (["24h", "7d", "30d", "all"].includes(periodParam)
      ? periodParam
      : "7d") as "24h" | "7d" | "30d" | "all";

    const result = await dataStore.getTokenUsageLogs({
      tokenId: id,
      origin,
      statusCode,
      search,
      period,
      limit,
      offset,
    });

    const totalPages = Math.ceil(result.total / limit) || 1;

    return NextResponse.json({
      success: true,
      token,
      logs: result.logs,
      total: result.total,
      page,
      pageSize: limit,
      totalPages,
    });
  } catch (err) {
    console.error("[Get Token Id Logs Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to fetch token logs" },
      { status: 500 }
    );
  }
}
