import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { dataStore } from "@/lib/data-store";

export async function GET(request: Request) {
  const adminAuth = await requireAdmin(request, "analytics:read");
  if (adminAuth.response) {
    return adminAuth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period") || "7d";

    const [logs, services, tokens, credentials, credentialLogs] = await Promise.all([
      dataStore.getLogs(),
      dataStore.listServices(),
      dataStore.listTokens(),
      dataStore.listClientCredentials(),
      dataStore.getClientCredentialLogs(),
    ]);

    const now = Date.now();
    let windowMs = 7 * 24 * 60 * 60 * 1000;
    if (period === "24h") windowMs = 24 * 60 * 60 * 1000;
    else if (period === "30d") windowMs = 30 * 24 * 60 * 60 * 1000;
    else if (period === "all") windowMs = 365 * 24 * 60 * 60 * 1000;

    const filteredLogs = logs.filter(
      (l) => now - new Date(l.timestamp).getTime() <= windowMs
    );
    const filteredCredLogs = credentialLogs.filter(
      (l) => now - new Date(l.timestamp).getTime() <= windowMs
    );

    const totalRequests = filteredLogs.length + filteredCredLogs.length;
    const successfulRequests =
      filteredLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length +
      filteredCredLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length;
    const rateLimitedRequests =
      filteredLogs.filter((l) => l.statusCode === 429).length +
      filteredCredLogs.filter((l) => l.statusCode === 429).length;
    const errorRequests =
      filteredLogs.filter((l) => l.statusCode >= 400 && l.statusCode !== 429).length +
      filteredCredLogs.filter((l) => l.statusCode >= 400 && l.statusCode !== 429).length;

    // Caller Origins Breakdown
    const originMap = new Map<
      string,
      {
        origin: string;
        count: number;
        rateLimitedCount: number;
        errorCount: number;
      }
    >();
    for (const l of filteredLogs) {
      const o = l.origin || l.referer || l.ipAddress || "Direct / Server";
      const entry = originMap.get(o) || {
        origin: o,
        count: 0,
        rateLimitedCount: 0,
        errorCount: 0,
      };
      entry.count += 1;
      if (l.statusCode === 429) entry.rateLimitedCount += 1;
      else if (l.statusCode >= 400) entry.errorCount += 1;
      originMap.set(o, entry);
    }
    for (const l of filteredCredLogs) {
      const o = l.origin || l.referer || l.ipAddress || "Direct / Server";
      const entry = originMap.get(o) || {
        origin: o,
        count: 0,
        rateLimitedCount: 0,
        errorCount: 0,
      };
      entry.count += 1;
      if (l.statusCode === 429) entry.rateLimitedCount += 1;
      else if (l.statusCode >= 400) entry.errorCount += 1;
      originMap.set(o, entry);
    }
    const topOrigins = Array.from(originMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Service Breakdown
    const serviceMap = new Map<
      string,
      {
        serviceId: string;
        name: string;
        slug: string;
        totalCalls: number;
        rateLimitedCalls: number;
        errorCalls: number;
        activeTokens: number;
      }
    >();

    for (const s of services) {
      serviceMap.set(s.id, {
        serviceId: s.id,
        name: s.name,
        slug: s.slug,
        totalCalls: 0,
        rateLimitedCalls: 0,
        errorCalls: 0,
        activeTokens: tokens.filter((t) => t.serviceId === s.id && t.status === "ACTIVE").length,
      });
    }

    for (const l of filteredLogs) {
      const s = serviceMap.get(l.serviceId);
      if (s) {
        s.totalCalls += 1;
        if (l.statusCode === 429) s.rateLimitedCalls += 1;
        else if (l.statusCode >= 400) s.errorCalls += 1;
      }
    }

    const serviceBreakdown = Array.from(serviceMap.values()).sort(
      (a, b) => b.totalCalls - a.totalCalls
    );

    const mostPopularService = serviceBreakdown[0] || null;

    // Token frequency leaderboard
    const tokenMap = new Map<
      string,
      {
        id: string;
        tokenId: string;
        name: string;
        keyPrefix: string;
        serviceName: string;
        userEmail: string;
        totalCalls: number;
        rateLimitedCalls: number;
        errorCalls: number;
        callCount: number;
        lastActive: string | null;
      }
    >();

    for (const t of tokens) {
      const sName = services.find((s) => s.id === t.serviceId)?.name || "Unknown Service";
      tokenMap.set(t.id, {
        id: t.id,
        tokenId: t.id,
        name: t.name,
        keyPrefix: t.keyPrefix || "srv_...",
        serviceName: sName,
        userEmail: t.user?.email || "developer@company.com",
        totalCalls: 0,
        rateLimitedCalls: 0,
        errorCalls: 0,
        callCount: 0,
        lastActive: t.lastUsedAt ? t.lastUsedAt.toISOString() : null,
      });
    }

    for (const l of filteredLogs) {
      const t = tokenMap.get(l.tokenId);
      if (t) {
        t.totalCalls += 1;
        t.callCount += 1;
        if (l.statusCode === 429) t.rateLimitedCalls += 1;
        else if (l.statusCode >= 400) t.errorCalls += 1;
        if (!t.lastActive || new Date(l.timestamp) > new Date(t.lastActive)) {
          t.lastActive = new Date(l.timestamp).toISOString();
        }
      }
    }

    const tokenLeaderboard = Array.from(tokenMap.values())
      .sort((a, b) => b.totalCalls - a.totalCalls)
      .slice(0, 10);

    // Time-series buckets
    const numBuckets = period === "24h" ? 24 : 7;
    const bucketDurationMs = windowMs / numBuckets;
    const timeSeries = [];

    for (let i = numBuckets - 1; i >= 0; i--) {
      const bucketEnd = now - i * bucketDurationMs;
      const bucketStart = bucketEnd - bucketDurationMs;
      const bucketLogs = filteredLogs.filter((l) => {
        const t = new Date(l.timestamp).getTime();
        return t >= bucketStart && t < bucketEnd;
      });

      const total = bucketLogs.length;
      const success = bucketLogs.filter((l) => l.statusCode >= 200 && l.statusCode < 300).length;
      const rateLimited = bucketLogs.filter((l) => l.statusCode === 429).length;
      const error = bucketLogs.filter((l) => l.statusCode >= 400 && l.statusCode !== 429).length;

      const dateObj = new Date(bucketEnd);
      const label =
        period === "24h"
          ? `${dateObj.getHours().toString().padStart(2, "0")}:00`
          : `${dateObj.getMonth() + 1}/${dateObj.getDate()}`;

      timeSeries.push({
        label,
        timestamp: bucketEnd,
        total,
        success,
        rateLimited,
        error,
      });
    }

    return NextResponse.json({
      success: true,
      period,
      metrics: {
        totalRequests,
        successfulRequests,
        rateLimitedRequests,
        errorRequests,
        successRate:
          totalRequests > 0
            ? Math.round((successfulRequests / totalRequests) * 100 * 10) / 10
            : 100,
        totalActiveTokens: tokens.filter((t) => t.status === "ACTIVE").length,
        totalServices: services.length,
        totalClientCredentials: credentials.length,
        activeClientCredentials: credentials.filter((c) => c.status === "ACTIVE").length,
        mostPopularService,
      },
      timeSeries,
      topOrigins,
      serviceBreakdown,
      tokenLeaderboard,
    });
  } catch (err) {
    console.error("[Analytics Overview Error]", err);
    return NextResponse.json(
      { error: "Internal Server Error", message: "Failed to aggregate analytics" },
      { status: 500 }
    );
  }
}
