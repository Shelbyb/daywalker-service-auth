"use client";

import React, { useState, useEffect, useCallback, useTransition } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faFilter,
  faRotate,
  faTriangleExclamation,
  faCircleCheck,
  faCircleXmark,
  faClock,
  faGlobe,
  faKey,
  faServer,
  faEye,
  faCopy,
  faCheck,
  faSearch,
  faXmark,
  faShieldHalved,
  faTerminal,
  faWandMagicSparkles,
  faArrowRight,
  faListCheck,
  faGauge,
  faCircleInfo,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "../ui/Button";
import { Pagination, SearchInput } from "../ui/Pagination";
import { Card } from "../ui/Card";
import { TokenItem } from "./TokenTable";

export interface TokenUsageLogItem {
  id: string;
  tokenId: string;
  serviceId: string;
  statusCode: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  origin: string | null;
  referer: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  timestamp: string;
  apiToken?: {
    id: string;
    name: string;
    keyPrefix: string;
    userId: string;
    allowedOrigins?: string[];
    user?: {
      id: string;
      email: string;
      name: string | null;
    };
  };
  service?: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface TokenLogsViewerProps {
  tokens?: TokenItem[];
  services?: any[];
  initialTokenId?: string;
  initialOrigin?: string;
  initialStatus?: string;
  initialPeriod?: "24h" | "7d" | "30d" | "all";
  onEditToken?: (token: TokenItem) => void;
  showHeader?: boolean;
  className?: string;
}

export function TokenLogsViewer({
  tokens = [],
  services = [],
  initialTokenId,
  initialOrigin,
  initialStatus,
  initialPeriod = "7d",
  onEditToken,
  showHeader = true,
  className = "",
}: TokenLogsViewerProps) {
  const [logs, setLogs] = useState<TokenUsageLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isPending, startTransition] = useTransition();

  // Filters
  const [selectedTokenId, setSelectedTokenId] = useState<string>(initialTokenId || "all");
  const [selectedOrigin, setSelectedOrigin] = useState<string>(initialOrigin || "");
  const [selectedStatus, setSelectedStatus] = useState<string>(initialStatus || "all");
  const [selectedServiceId, setSelectedServiceId] = useState<string>("all");
  const [selectedPeriod, setSelectedPeriod] = useState<"24h" | "7d" | "30d" | "all">(initialPeriod);
  const [search, setSearch] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [autoRefresh, setAutoRefresh] = useState(false);

  // Detail Modal State
  const [inspectingLog, setInspectingLog] = useState<TokenUsageLogItem | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Sync initial props
  useEffect(() => {
    if (initialTokenId !== undefined) setSelectedTokenId(initialTokenId || "all");
  }, [initialTokenId]);

  useEffect(() => {
    if (initialOrigin !== undefined) setSelectedOrigin(initialOrigin || "");
  }, [initialOrigin]);

  useEffect(() => {
    if (initialStatus !== undefined) setSelectedStatus(initialStatus || "all");
  }, [initialStatus]);

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (selectedTokenId && selectedTokenId !== "all") params.set("tokenId", selectedTokenId);
      if (selectedOrigin && selectedOrigin.trim()) params.set("origin", selectedOrigin.trim());
      if (selectedStatus && selectedStatus !== "all") params.set("status", selectedStatus);
      if (selectedServiceId && selectedServiceId !== "all") params.set("serviceId", selectedServiceId);
      if (selectedPeriod) params.set("period", selectedPeriod);
      if (search && search.trim()) params.set("search", search.trim());
      params.set("page", String(page));
      params.set("limit", String(pageSize));

      const res = await fetch(`/api/v1/tokens/logs?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setLogs(data.logs || []);
        setTotal(data.total || 0);
      }
    } catch (err) {
      console.error("Failed to fetch token usage logs:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedTokenId, selectedOrigin, selectedStatus, selectedServiceId, selectedPeriod, search, page, pageSize]);

  useEffect(() => {
    startTransition(() => {
      fetchLogs();
    });
  }, [fetchLogs]);

  // Auto-refresh interval
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      fetchLogs();
    }, 10000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchLogs]);

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(key);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const hasActiveFilters =
    selectedTokenId !== "all" ||
    Boolean(selectedOrigin) ||
    selectedStatus !== "all" ||
    selectedServiceId !== "all" ||
    Boolean(search);

  const clearAllFilters = () => {
    setSelectedTokenId("all");
    setSelectedOrigin("");
    setSelectedStatus("all");
    setSelectedServiceId("all");
    setSearch("");
    setPage(1);
  };

  // Metrics for current logs view
  const errorLogsCount = logs.filter((l) => l.statusCode >= 400).length;
  const throttledLogsCount = logs.filter((l) => l.statusCode === 429).length;

  const getStatusBadge = (statusCode: number, errorCode?: string | null) => {
    if (statusCode >= 200 && statusCode < 300) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-950/80 text-emerald-400 border border-emerald-800">
          <FontAwesomeIcon icon={faCircleCheck} className="h-2.5 w-2.5" />
          <span>200 OK</span>
        </span>
      );
    }
    if (statusCode === 429) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-950/80 text-amber-400 border border-amber-800">
          <FontAwesomeIcon icon={faTriangleExclamation} className="h-2.5 w-2.5" />
          <span>429 {errorCode || "RATE_LIMITED"}</span>
        </span>
      );
    }
    if (statusCode === 403) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-950/80 text-rose-400 border border-rose-800">
          <FontAwesomeIcon icon={faCircleXmark} className="h-2.5 w-2.5" />
          <span>403 {errorCode || "FORBIDDEN"}</span>
        </span>
      );
    }
    if (statusCode === 401) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-950/80 text-red-400 border border-red-800">
          <FontAwesomeIcon icon={faKey} className="h-2.5 w-2.5" />
          <span>401 {errorCode || "UNAUTHORIZED"}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-950/80 text-rose-400 border border-rose-800">
        <FontAwesomeIcon icon={faTriangleExclamation} className="h-2.5 w-2.5" />
        <span>{statusCode} {errorCode || "ERROR"}</span>
      </span>
    );
  };

  const getRemediationAdvice = (log: TokenUsageLogItem) => {
    if (log.statusCode === 429) {
      return {
        title: "Rate Limit Exceeded (429)",
        description:
          "This token has surpassed the maximum request volume configured for its service or tier. Requests will be permitted once the current sliding rate limit window resets.",
        recommendation:
          "Consider batching requests, adding client-side caching / backoff, or upgrading your billing tier to increase your RPM limit.",
      };
    }
    if (log.statusCode === 403 && log.errorCode === "DOMAIN_MISMATCH") {
      const caller = log.origin || log.referer || log.ipAddress || "the caller";
      return {
        title: "Caller Origin / IP Not Allowed (403)",
        description: `Requests from '${caller}' are rejected because this hostname or IP is not included in the token's allowed callers list.`,
        recommendation:
          "Add this domain, IP, or CIDR range to your API token's Allowed Origins list in the Token settings, or verify requests using RFC 9421 domain signatures.",
        canFixAllowlist: true,
      };
    }
    if (log.statusCode === 403 && log.errorCode === "STAGE_REJECTION") {
      return {
        title: "Service Stage Access Restricted (403)",
        description:
          log.errorMessage || "This service is currently in Draft or Testing stage and rejects standard API tokens.",
        recommendation:
          "Contact the platform administrator to advance the service stage to Live or grant test stage authorization.",
      };
    }
    if (log.statusCode === 401) {
      return {
        title: "Authentication / Signature Failure (401)",
        description:
          log.errorMessage || "The API token secret is invalid, expired, revoked, or signature verification failed.",
        recommendation:
          "Verify that DAYWALKER_API_KEY is correctly set in your environment variables, and ensure the token has not been revoked in the dashboard.",
      };
    }
    return {
      title: `HTTP ${log.statusCode} Response`,
      description: log.errorMessage || "Request completed with an error status.",
      recommendation: "Review the request payload and headers for potential misconfigurations.",
    };
  };

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Header and Controls */}
      {showHeader && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div>
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faListCheck} className="h-5 w-5 text-indigo-400" />
              <h3 className="text-base font-bold text-white">API Token Error & Request Logs</h3>
              <span className="text-xs text-slate-400 font-mono bg-slate-800/80 px-2 py-0.5 rounded-full">
                {total} log{total === 1 ? "" : "s"}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Filter and diagnose request errors, throttling events, and caller origins across your API tokens.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <label className="flex items-center space-x-1.5 text-xs text-slate-400 cursor-pointer bg-slate-900 border border-slate-800 px-2.5 py-1.5 rounded-lg hover:border-slate-700">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-0"
              />
              <span>Live (10s)</span>
            </label>

            <Button
              variant="outline"
              size="sm"
              onClick={fetchLogs}
              isLoading={loading}
              className="text-xs text-slate-300 border-slate-700 hover:text-white"
            >
              <FontAwesomeIcon icon={faRotate} className={`mr-1.5 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          {/* API Token Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1 flex items-center space-x-1">
              <FontAwesomeIcon icon={faKey} className="h-3 w-3 text-indigo-400" />
              <span>Filter by Token</span>
            </label>
            <select
              value={selectedTokenId}
              onChange={(e) => {
                setSelectedTokenId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All API Tokens</option>
              {tokens.map((tok) => (
                <option key={tok.id} value={tok.id}>
                  {tok.name} ({tok.keyPrefix}...)
                </option>
              ))}
            </select>
          </div>

          {/* Caller Origin Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1 flex items-center space-x-1">
              <FontAwesomeIcon icon={faGlobe} className="h-3 w-3 text-cyan-400" />
              <span>Filter by Origin / Host</span>
            </label>
            <input
              type="text"
              value={selectedOrigin}
              onChange={(e) => {
                setSelectedOrigin(e.target.value);
                setPage(1);
              }}
              placeholder="e.g. localhost, domain.com"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Status Code Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1 flex items-center space-x-1">
              <FontAwesomeIcon icon={faTriangleExclamation} className="h-3 w-3 text-amber-400" />
              <span>Status & Errors</span>
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => {
                setSelectedStatus(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Statuses (2xx, 4xx, 5xx)</option>
              <option value="errors">⚠️ All Errors (4xx & 5xx)</option>
              <option value="rate_limited">🚫 Throttled (429 Rate Limit)</option>
              <option value="403">⛔ Domain Mismatch / Forbidden (403)</option>
              <option value="401">🔑 Invalid Token / Signature (401)</option>
              <option value="success">✅ Successful Requests (200 OK)</option>
            </select>
          </div>

          {/* Service Filter */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1 flex items-center space-x-1">
              <FontAwesomeIcon icon={faServer} className="h-3 w-3 text-emerald-400" />
              <span>Entitled Service</span>
            </label>
            <select
              value={selectedServiceId}
              onChange={(e) => {
                setSelectedServiceId(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">All Services</option>
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name} ({svc.slug})
                </option>
              ))}
            </select>
          </div>

          {/* Time Window */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1 flex items-center space-x-1">
              <FontAwesomeIcon icon={faClock} className="h-3 w-3 text-purple-400" />
              <span>Time Window</span>
            </label>
            <select
              value={selectedPeriod}
              onChange={(e) => {
                setSelectedPeriod(e.target.value as any);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="24h">Past 24 Hours</option>
              <option value="7d">Past 7 Days</option>
              <option value="30d">Past 30 Days</option>
              <option value="all">All History</option>
            </select>
          </div>
        </div>

        {/* Text Search & Filter Badges */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <SearchInput
              value={search}
              onChange={(val) => {
                setSearch(val);
                setPage(1);
              }}
              placeholder="Search error messages, IPs, user agents, token names..."
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearAllFilters}
                className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 px-2 py-1"
              >
                <FontAwesomeIcon icon={faXmark} className="mr-1 h-3 w-3" />
                <span>Clear All Filters</span>
              </Button>
            )}

            <div className="flex items-center space-x-2 text-[11px] text-slate-400 bg-slate-950/80 px-2.5 py-1 rounded-lg border border-slate-800">
              <span>Found: <strong className="text-white">{total}</strong></span>
              <span>•</span>
              <span className={errorLogsCount > 0 ? "text-rose-400 font-medium" : "text-slate-400"}>
                Errors: {errorLogsCount}
              </span>
              <span>•</span>
              <span className={throttledLogsCount > 0 ? "text-amber-400 font-medium" : "text-slate-400"}>
                Throttled: {throttledLogsCount}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Logs Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-900/90 text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Status / Code</th>
                <th className="py-3 px-4">API Token</th>
                <th className="py-3 px-4">Service</th>
                <th className="py-3 px-4">Caller Origin & IP</th>
                <th className="py-3 px-4">Error Reason / Diagnostics</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 font-sans">
                    <FontAwesomeIcon icon={faRotate} className="h-6 w-6 animate-spin mx-auto text-indigo-400 mb-2" />
                    <p className="text-xs">Loading token request logs...</p>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 font-sans">
                    <FontAwesomeIcon icon={faCircleCheck} className="h-8 w-8 text-emerald-500/40 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-300">No Logs Found</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {hasActiveFilters
                        ? "No request logs match the selected filter criteria. Try broadening your filters."
                        : "No token validation requests have been recorded yet."}
                    </p>
                    {hasActiveFilters && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={clearAllFilters}
                        className="mt-3 text-xs text-indigo-300"
                      >
                        Reset Filters
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const tokenName = log.apiToken?.name || "Unknown Token";
                  const keyPrefix = log.apiToken?.keyPrefix || "dw_live_...";
                  const serviceName = log.service?.name || "Unknown Service";
                  const serviceSlug = log.service?.slug || "";
                  const originStr = log.origin || log.referer || "Direct / Server Client";
                  const ipStr = log.ipAddress || "Unknown IP";
                  const hasError = log.statusCode >= 400;

                  return (
                    <tr
                      key={log.id}
                      onClick={() => setInspectingLog(log)}
                      className={`hover:bg-slate-800/40 cursor-pointer transition-colors ${
                        hasError ? "bg-rose-950/5 hover:bg-rose-950/15" : ""
                      }`}
                    >
                      {/* Timestamp */}
                      <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                        <div className="font-sans text-xs text-slate-300">
                          {new Date(log.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(log.timestamp).toLocaleDateString()}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {getStatusBadge(log.statusCode, log.errorCode)}
                      </td>

                      {/* Token */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-sans font-medium text-white text-xs truncate max-w-[140px]">
                          {tokenName}
                        </div>
                        <span className="text-[10px] text-indigo-400 bg-indigo-950/60 px-1 rounded">
                          {keyPrefix}...
                        </span>
                      </td>

                      {/* Service */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-sans text-xs text-slate-300">{serviceName}</div>
                        {serviceSlug && (
                          <span className="text-[10px] text-slate-500 font-mono">{serviceSlug}</span>
                        )}
                      </td>

                      {/* Origin & IP */}
                      <td className="py-3 px-4 max-w-[200px]">
                        <div className="text-xs text-slate-200 truncate font-mono" title={originStr}>
                          {originStr}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">{ipStr}</div>
                      </td>

                      {/* Error Reason / Diagnostics */}
                      <td className="py-3 px-4 max-w-[260px]">
                        {log.errorMessage ? (
                          <div
                            className={`text-xs truncate font-sans ${
                              log.statusCode === 429
                                ? "text-amber-300"
                                : log.statusCode >= 400
                                ? "text-rose-300"
                                : "text-slate-400"
                            }`}
                            title={log.errorMessage}
                          >
                            {log.errorMessage}
                          </div>
                        ) : log.statusCode === 200 ? (
                          <span className="text-[11px] text-emerald-400/80 font-sans">
                            Validation succeeded
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500 italic font-sans">
                            Status {log.statusCode} recorded
                          </span>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-right whitespace-nowrap font-sans">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectingLog(log);
                          }}
                          className="text-xs text-slate-400 hover:text-white px-2 py-1"
                        >
                          <FontAwesomeIcon icon={faEye} className="h-3.5 w-3.5 mr-1" />
                          <span>Inspect</span>
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {total > 0 && (
          <div className="p-3 border-t border-slate-800 bg-slate-900/30">
            <Pagination
              currentPage={page}
              totalItems={total}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[10, 20, 50, 100]}
              itemLabel="logs"
            />
          </div>
        )}
      </div>

      {/* DETAILED LOG INSPECTION MODAL */}
      {inspectingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
            onClick={() => setInspectingLog(null)}
          />

          <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-slate-800">
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-lg font-bold text-white">Log Event Diagnostic</h3>
                  {getStatusBadge(inspectingLog.statusCode, inspectingLog.errorCode)}
                </div>
                <p className="text-xs text-slate-400 mt-1 font-mono">
                  Recorded at {new Date(inspectingLog.timestamp).toISOString()} (
                  {new Date(inspectingLog.timestamp).toLocaleString()})
                </p>
              </div>
              <button
                onClick={() => setInspectingLog(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <FontAwesomeIcon icon={faXmark} className="h-5 w-5" />
              </button>
            </div>

            {/* Diagnostic & Remediation Card */}
            {(() => {
              const advice = getRemediationAdvice(inspectingLog);
              const isError = inspectingLog.statusCode >= 400;

              return (
                <div
                  className={`rounded-xl border p-4 space-y-2 ${
                    inspectingLog.statusCode === 429
                      ? "border-amber-800 bg-amber-950/30 text-amber-200"
                      : isError
                      ? "border-rose-800 bg-rose-950/30 text-rose-200"
                      : "border-emerald-800 bg-emerald-950/30 text-emerald-200"
                  }`}
                >
                  <div className="flex items-center space-x-2 font-bold text-sm">
                    <FontAwesomeIcon
                      icon={isError ? faTriangleExclamation : faCircleCheck}
                      className="h-4 w-4"
                    />
                    <span>{advice.title}</span>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{advice.description}</p>

                  <div className="pt-2 border-t border-slate-800/60 mt-2">
                    <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                      Remediation & Recommendation:
                    </p>
                    <p className="text-xs text-slate-200">{advice.recommendation}</p>
                  </div>

                  {advice.canFixAllowlist && onEditToken && inspectingLog.apiToken && (
                    <div className="pt-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          const tok = inspectingLog.apiToken as any;
                          setInspectingLog(null);
                          if (tok) onEditToken(tok);
                        }}
                        className="text-xs"
                      >
                        <FontAwesomeIcon icon={faShieldHalved} className="mr-1.5 h-3.5 w-3.5 text-indigo-400" />
                        <span>Edit Token Allowed Callers</span>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Request Breakdown Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              {/* Token Info */}
              <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block flex items-center space-x-1">
                  <FontAwesomeIcon icon={faKey} className="h-3 w-3 text-indigo-400" />
                  <span>API Token Information</span>
                </span>
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Name:</span>
                    <span className="font-semibold text-white">{inspectingLog.apiToken?.name || "N/A"}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-400 font-sans">Key Prefix:</span>
                    <span className="text-indigo-400">{inspectingLog.apiToken?.keyPrefix || "N/A"}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-400 font-sans">Token ID:</span>
                    <span className="text-slate-300 truncate max-w-[140px]">{inspectingLog.tokenId}</span>
                  </div>
                  {inspectingLog.apiToken?.allowedOrigins && (
                    <div className="pt-1 border-t border-slate-800">
                      <span className="text-[10px] text-slate-500 block mb-0.5">Configured Allowed Callers:</span>
                      <span className="font-mono text-[11px] text-purple-300">
                        {inspectingLog.apiToken.allowedOrigins.length > 0
                          ? inspectingLog.apiToken.allowedOrigins.join(", ")
                          : "Any (*) - No restrictions"}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Service Info */}
              <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block flex items-center space-x-1">
                  <FontAwesomeIcon icon={faServer} className="h-3 w-3 text-emerald-400" />
                  <span>Target Service</span>
                </span>
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Service Name:</span>
                    <span className="font-semibold text-white">{inspectingLog.service?.name || "N/A"}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-400 font-sans">Slug:</span>
                    <span className="text-indigo-400">{inspectingLog.service?.slug || "N/A"}</span>
                  </div>
                  <div className="flex justify-between font-mono">
                    <span className="text-slate-400 font-sans">Service ID:</span>
                    <span className="text-slate-300 truncate max-w-[140px]">{inspectingLog.serviceId}</span>
                  </div>
                </div>
              </div>

              {/* Caller Origin & IP */}
              <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block flex items-center space-x-1">
                  <FontAwesomeIcon icon={faGlobe} className="h-3 w-3 text-cyan-400" />
                  <span>Caller Identity</span>
                </span>
                <div className="space-y-1 font-mono">
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">Origin Header:</span>
                    <span className="text-slate-200 truncate max-w-[160px]">{inspectingLog.origin || "None"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">Referer:</span>
                    <span className="text-slate-200 truncate max-w-[160px]">{inspectingLog.referer || "None"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-sans">Client IP:</span>
                    <span className="text-emerald-400">{inspectingLog.ipAddress || "Unknown"}</span>
                  </div>
                </div>
              </div>

              {/* User Agent */}
              <div className="p-3.5 rounded-xl border border-slate-800 bg-slate-950 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block flex items-center space-x-1">
                  <FontAwesomeIcon icon={faTerminal} className="h-3 w-3 text-slate-400" />
                  <span>Client Environment</span>
                </span>
                <div className="space-y-1">
                  <span className="text-slate-400 block text-[11px]">User-Agent:</span>
                  <p className="font-mono text-[11px] text-slate-300 break-all bg-slate-900 p-1.5 rounded">
                    {inspectingLog.userAgent || "Unknown User-Agent"}
                  </p>
                </div>
              </div>
            </div>

            {/* Quick Actions / Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
              <div className="flex items-center space-x-2">
                {inspectingLog.tokenId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedTokenId(inspectingLog.tokenId);
                      setInspectingLog(null);
                      setPage(1);
                    }}
                    className="text-xs text-indigo-300 border-indigo-900/60"
                  >
                    <FontAwesomeIcon icon={faKey} className="mr-1 h-3 w-3" />
                    <span>Filter by this Token</span>
                  </Button>
                )}
                {inspectingLog.origin && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedOrigin(inspectingLog.origin || "");
                      setInspectingLog(null);
                      setPage(1);
                    }}
                    className="text-xs text-cyan-300 border-cyan-900/60"
                  >
                    <FontAwesomeIcon icon={faGlobe} className="mr-1 h-3 w-3" />
                    <span>Filter by this Origin</span>
                  </Button>
                )}
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleCopy("raw-json", JSON.stringify(inspectingLog, null, 2))}
                className="text-xs text-slate-400 hover:text-white"
              >
                <FontAwesomeIcon icon={copiedCode === "raw-json" ? faCheck : faCopy} className="mr-1.5 h-3.5 w-3.5" />
                <span>{copiedCode === "raw-json" ? "Copied JSON" : "Copy Raw JSON"}</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
