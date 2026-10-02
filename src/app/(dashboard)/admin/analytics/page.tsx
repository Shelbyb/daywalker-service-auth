"use client";

import { useEffect, useState, useMemo } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faChartSimple,
  faArrowTrendUp,
  faTriangleExclamation,
  faLayerGroup,
  faCrown,
  faWaveSquare,
  faFire,
  faGlobe,
} from "@fortawesome/free-solid-svg-icons";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { AnalyticsChart } from "@/components/admin/AnalyticsChart";
import {
  Skeleton,
  SkeletonMetricCard,
  SkeletonChart,
  SkeletonTable,
} from "@/components/ui/Skeleton";
import { Pagination, SearchInput } from "@/components/ui/Pagination";

export default function AdminAnalyticsPage() {
  const [period, setPeriod] = useState<"24h" | "7d" | "30d" | "all">("7d");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Pagination and search states for tables
  const [serviceSearch, setServiceSearch] = useState("");
  const [servicePage, setServicePage] = useState(1);
  const [servicePageSize, setServicePageSize] = useState(15);

  const [tokenSearch, setTokenSearch] = useState("");
  const [tokenPage, setTokenPage] = useState(1);
  const [tokenPageSize, setTokenPageSize] = useState(15);

  const [originSearch, setOriginSearch] = useState("");
  const [originPage, setOriginPage] = useState(1);
  const [originPageSize, setOriginPageSize] = useState(15);

  const loadAnalytics = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/v1/admin/analytics/overview?period=${period}`);
      const json = await res.json();
      if (res.ok) {
        setData(json);
      }
    } catch (err) {
      console.error("Failed to load analytics:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [period]);

  const metrics = data?.metrics || {
    totalRequests: 0,
    successfulRequests: 0,
    rateLimitedRequests: 0,
    successRate: 100,
    totalActiveTokens: 0,
    totalServices: 0,
    mostPopularService: null,
  };

  // Filtered and paginated Services
  const filteredServices = useMemo(() => {
    const list = data?.serviceBreakdown || [];
    if (!serviceSearch.trim()) return list;
    const q = serviceSearch.toLowerCase();
    return list.filter(
      (s: any) =>
        s.name?.toLowerCase().includes(q) ||
        s.slug?.toLowerCase().includes(q)
    );
  }, [data?.serviceBreakdown, serviceSearch]);

  const paginatedServices = useMemo(() => {
    const start = (servicePage - 1) * servicePageSize;
    return filteredServices.slice(start, start + servicePageSize);
  }, [filteredServices, servicePage, servicePageSize]);

  // Filtered and paginated Tokens Leaderboard
  const filteredTokens = useMemo(() => {
    const list = data?.tokenLeaderboard || [];
    if (!tokenSearch.trim()) return list;
    const q = tokenSearch.toLowerCase();
    return list.filter(
      (t: any) =>
        t.name?.toLowerCase().includes(q) ||
        t.serviceName?.toLowerCase().includes(q) ||
        t.userEmail?.toLowerCase().includes(q) ||
        t.keyPrefix?.toLowerCase().includes(q)
    );
  }, [data?.tokenLeaderboard, tokenSearch]);

  const paginatedTokens = useMemo(() => {
    const start = (tokenPage - 1) * tokenPageSize;
    return filteredTokens.slice(start, start + tokenPageSize);
  }, [filteredTokens, tokenPage, tokenPageSize]);

  // Filtered and paginated Origins
  const filteredOrigins = useMemo(() => {
    const list = data?.callerOrigins || [];
    if (!originSearch.trim()) return list;
    const q = originSearch.toLowerCase();
    return list.filter((o: any) => o.origin?.toLowerCase().includes(q));
  }, [data?.callerOrigins, originSearch]);

  const paginatedOrigins = useMemo(() => {
    const start = (originPage - 1) * originPageSize;
    return filteredOrigins.slice(start, start + originPageSize);
  }, [filteredOrigins, originPage, originPageSize]);

  return (
    <div className="space-y-8">
      {/* Header and Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Platform Usage & Analytics</h1>
          <p className="text-sm text-slate-400">
            Real-time validation throughput, rate limiting spikes, and token frequency leaderboards.
          </p>
        </div>

        {/* Time Window Buttons */}
        <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/80 p-1">
          {(["24h", "7d", "30d", "all"] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition-colors ${
                period === p
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {p === "all" ? "All Time" : p}
            </button>
          ))}
        </div>
      </div>

      {/* KPI METRIC CARDS */}
      {loading ? (
        <SkeletonMetricCard count={4} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <Card className="border-indigo-900/40 bg-slate-900/90">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Total Validation Calls
              </span>
              <FontAwesomeIcon icon={faWaveSquare} className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-2 flex items-baseline space-x-2">
              <span className="text-2xl font-bold text-white">
                {(metrics.totalRequests ?? 0).toLocaleString()}
              </span>
              <span className="text-xs text-emerald-400">
                {`${metrics.successfulRequests ?? 0} ok`}
              </span>
              {(metrics.errorRequests ?? 0) > 0 && (
                <span className="text-xs text-rose-400">
                  {`${metrics.errorRequests} err`}
                </span>
              )}
            </div>
          </Card>

          <Card className="border-emerald-900/40 bg-slate-900/90">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Success Rate
              </span>
              <FontAwesomeIcon icon={faArrowTrendUp} className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline space-x-2">
              <span className="text-2xl font-bold text-emerald-400">{metrics.successRate}%</span>
              <span className="text-xs text-slate-400">validations</span>
            </div>
          </Card>

          <Card className="border-rose-900/40 bg-slate-900/90">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Rate Limit Hits (429)
              </span>
              <FontAwesomeIcon icon={faTriangleExclamation} className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-2 flex items-baseline space-x-2">
              <span className="text-2xl font-bold text-rose-400">
                {(metrics.rateLimitedRequests ?? 0).toLocaleString()}
              </span>
              <span className="text-xs text-slate-400">throttled</span>
            </div>
          </Card>

          <Card className="border-amber-900/40 bg-slate-900/90">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Most Popular Service
              </span>
              <FontAwesomeIcon icon={faCrown} className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2">
              <div className="text-lg font-bold text-white truncate">
                {metrics.mostPopularService?.name || "None"}
              </div>
              <div className="text-xs text-amber-400/90">
                {metrics.mostPopularService
                  ? `${metrics.mostPopularService.totalCalls} calls`
                  : "No traffic yet"}
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* CALLER ORIGINS BREAKDOWN CARD */}
      <Card className="border-slate-800 bg-slate-900/70">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faGlobe} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Caller Origins & Traffic Sources</CardTitle>
            </div>
            <CardDescription>
              Inspection of whitelisted hostnames, domains, and IP origins calling your APIs
            </CardDescription>
          </div>
          <div className="w-full sm:w-64">
            <SearchInput
              value={originSearch}
              onChange={(val) => {
                setOriginSearch(val);
                setOriginPage(1);
              }}
              placeholder="Search origins..."
            />
          </div>
        </CardHeader>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400 font-semibold uppercase bg-slate-950/40">
              <tr>
                <th className="py-2.5 px-4">Caller Origin / Domain</th>
                <th className="py-2.5 px-4">Total Calls</th>
                <th className="py-2.5 px-4">Status Distribution</th>
                <th className="py-2.5 px-4 text-right">Traffic Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-200">
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-2.5 px-4"><Skeleton className="h-4 w-48 rounded" /></td>
                    <td className="py-2.5 px-4"><Skeleton className="h-4 w-16 rounded" /></td>
                    <td className="py-2.5 px-4"><Skeleton className="h-4 w-28 rounded" /></td>
                    <td className="py-2.5 px-4 text-right"><Skeleton className="h-4 w-12 rounded ml-auto" /></td>
                  </tr>
                ))
              ) : paginatedOrigins.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-400">
                    No caller origins matched your filter.
                  </td>
                </tr>
              ) : (
                paginatedOrigins.map((o: any, idx: number) => {
                  const share = metrics.totalRequests > 0
                    ? Math.round((o.count / metrics.totalRequests) * 1000) / 10
                    : 0;
                  return (
                    <tr key={idx} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-4">
                        <span className="font-mono text-slate-100">{o.origin}</span>
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-white">
                        {(o.count ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center space-x-2">
                          <span className="text-emerald-400 font-medium">
                            {((o.count ?? 0) - (o.rateLimitedCount ?? 0) - (o.errorCount ?? 0)).toLocaleString()} ok
                          </span>
                          {(o.rateLimitedCount ?? 0) > 0 && (
                            <span className="text-amber-400 font-medium">
                              {o.rateLimitedCount.toLocaleString()} throttled
                            </span>
                          )}
                          {(o.errorCount ?? 0) > 0 && (
                            <span className="text-rose-400 font-medium">
                              {o.errorCount.toLocaleString()} err
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-medium text-indigo-400">
                        {share}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredOrigins.length > 0 && (
          <div className="border-t border-slate-800/80 px-4">
            <Pagination
              currentPage={originPage}
              totalItems={filteredOrigins.length}
              pageSize={originPageSize}
              onPageChange={setOriginPage}
              onPageSizeChange={setOriginPageSize}
              pageSizeOptions={[15, 25, 50, 100]}
              itemLabel="origins"
            />
          </div>
        )}
      </Card>

      {/* INTERACTIVE CALL VOLUME CHART */}
      {loading ? (
        <SkeletonChart height="h-72" />
      ) : (
        <Card>
          <CardHeader>
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faChartSimple} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Validation Call Frequency Trend</CardTitle>
            </div>
            <CardDescription>
              Showing call volume distribution across {period === "24h" ? "the last 24 hours" : period}
            </CardDescription>
          </CardHeader>

          <AnalyticsChart data={data?.timeSeries || []} />
        </Card>
      )}

      {/* SERVICE BREAKDOWN & TOKEN LEADERBOARD */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Service Activity Breakdown */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center space-x-2">
                <FontAwesomeIcon icon={faLayerGroup} className="h-5 w-5 text-indigo-400" />
                <CardTitle>Service Adoption & Traffic</CardTitle>
              </div>
              <CardDescription>Request counts and rate-limiting per service</CardDescription>
            </div>
            <div className="w-full sm:w-48">
              <SearchInput
                value={serviceSearch}
                onChange={(val) => {
                  setServiceSearch(val);
                  setServicePage(1);
                }}
                placeholder="Search services..."
              />
            </div>
          </CardHeader>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400 font-semibold uppercase bg-slate-950/40">
                <tr>
                  <th className="py-2.5 px-3">Service</th>
                  <th className="py-2.5 px-3">Total Calls</th>
                  <th className="py-2.5 px-3">Throttled (429)</th>
                  <th className="py-2.5 px-3">Errors</th>
                  <th className="py-2.5 px-3 text-right">Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                {loading ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-28 rounded mb-1" />
                        <Skeleton className="h-3 w-16 rounded" />
                      </td>
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-12 rounded" />
                      </td>
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-8 rounded" />
                      </td>
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-8 rounded" />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Skeleton className="h-4 w-6 rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                ) : paginatedServices.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No services match your search query.
                    </td>
                  </tr>
                ) : (
                  paginatedServices.map((s: any) => (
                    <tr key={s.serviceId || s.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-white">{s.name}</div>
                        <div className="text-[10px] text-indigo-400 font-mono">{s.slug}</div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-200">
                        {(s.totalCalls ?? s.callCount ?? 0).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3">
                        {(s.rateLimitedCalls ?? 0) > 0 ? (
                          <span className="text-amber-400 font-semibold">{s.rateLimitedCalls}</span>
                        ) : (
                          <span className="text-slate-500">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {(s.errorCalls ?? 0) > 0 ? (
                          <span className="text-rose-400 font-semibold">{s.errorCalls}</span>
                        ) : (
                          <span className="text-slate-500">0</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium text-slate-400">
                        {s.activeTokens ?? 0}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredServices.length > 0 && (
            <div className="border-t border-slate-800/80 px-3">
              <Pagination
                currentPage={servicePage}
                totalItems={filteredServices.length}
                pageSize={servicePageSize}
                onPageChange={setServicePage}
                onPageSizeChange={setServicePageSize}
                pageSizeOptions={[15, 25, 50, 100]}
                itemLabel="services"
              />
            </div>
          )}
        </Card>

        {/* Token Leaderboard */}
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center space-x-2">
                <FontAwesomeIcon icon={faFire} className="h-5 w-5 text-amber-400" />
                <CardTitle>Token Frequency Leaderboard</CardTitle>
              </div>
              <CardDescription>Top utilized API tokens in this time window</CardDescription>
            </div>
            <div className="w-full sm:w-48">
              <SearchInput
                value={tokenSearch}
                onChange={(val) => {
                  setTokenSearch(val);
                  setTokenPage(1);
                }}
                placeholder="Search tokens..."
              />
            </div>
          </CardHeader>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400 font-semibold uppercase bg-slate-950/40">
                <tr>
                  <th className="py-2.5 px-3">Token Name</th>
                  <th className="py-2.5 px-3">Target Service</th>
                  <th className="py-2.5 px-3">Owner</th>
                  <th className="py-2.5 px-3 text-right">Requests</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                {loading ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-32 rounded mb-1" />
                        <Skeleton className="h-3 w-16 rounded" />
                      </td>
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-20 rounded" />
                      </td>
                      <td className="py-2.5 px-3">
                        <Skeleton className="h-4 w-24 rounded" />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <Skeleton className="h-4 w-8 rounded ml-auto" />
                      </td>
                    </tr>
                  ))
                ) : paginatedTokens.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      No tokens match your search query.
                    </td>
                  </tr>
                ) : (
                  paginatedTokens.map((t: any, idx: number) => (
                    <tr key={t.id || t.tokenId || idx} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-white">{t.name || "Unnamed Token"}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {t.keyPrefix || (t.key ? t.key.substring(0, 12) + "..." : "srv_...")}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-indigo-300">
                          {t.serviceName || "Service"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 truncate max-w-[120px]">
                        {t.userEmail || "—"}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <span className="font-bold text-amber-400">
                          {(t.totalCalls ?? t.callCount ?? 0).toLocaleString()}
                        </span>
                        {((t.rateLimitedCalls ?? 0) > 0 || (t.errorCalls ?? 0) > 0) && (
                          <div className="flex items-center justify-end space-x-1.5 text-[9px] mt-0.5">
                            {(t.rateLimitedCalls ?? 0) > 0 && (
                              <span className="text-amber-400">
                                {t.rateLimitedCalls} throttled
                              </span>
                            )}
                            {(t.errorCalls ?? 0) > 0 && (
                              <span className="text-rose-400">
                                {t.errorCalls} err
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {filteredTokens.length > 0 && (
            <div className="border-t border-slate-800/80 px-3">
              <Pagination
                currentPage={tokenPage}
                totalItems={filteredTokens.length}
                pageSize={tokenPageSize}
                onPageChange={setTokenPage}
                onPageSizeChange={setTokenPageSize}
                pageSizeOptions={[15, 25, 50, 100]}
                itemLabel="tokens"
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
