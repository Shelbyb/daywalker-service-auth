"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faKey,
  faLayerGroup,
  faShield,
  faPlus,
  faBookOpen,
  faArrowRight,
  faCode,
  faCopy,
  faCheck,
  faCircleCheck,
  faWaveSquare,
  faWandMagicSparkles,
  faGauge,
  faGlobe,
  faFilter,
  faRotate,
  faTriangleExclamation,
  faArrowTrendUp,
  faCreditCard,
  faListCheck,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { CreateTokenModal } from "@/components/tokens/CreateTokenModal";
import { TokenRevealDialog } from "@/components/tokens/TokenRevealDialog";
import { TokenLogsModal } from "@/components/tokens/TokenLogsModal";
import { TokenLogsViewer } from "@/components/tokens/TokenLogsViewer";
import { AnalyticsChart } from "@/components/admin/AnalyticsChart";
import { Modal } from "@/components/ui/Modal";
import {
  Skeleton,
  SkeletonMetricCard,
  SkeletonChart,
  SkeletonServiceGrid,
} from "@/components/ui/Skeleton";
import { Pagination, SearchInput } from "@/components/ui/Pagination";
import { useDashboardStore } from "@/lib/stores/useDashboardStore";

export default function DashboardHomePage() {
  const [user, setUser] = useState<any>(null);
  const [services, setServices] = useState<any[]>([]);
  const [tokens, setTokens] = useState<any[]>([]);
  const [availableTiers, setAvailableTiers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Zustand Persisted Dashboard Telemetry State
  const {
    selectedServiceId,
    selectedPeriod,
    isTransitioning,
    analyticsData,
    entitledSearch,
    entitledPage,
    entitledPageSize,
    setSelectedServiceId,
    setSelectedPeriod,
    setIsTransitioning,
    setAnalyticsData,
    setEntitledSearch,
    setEntitledPage,
    setEntitledPageSize,
  } = useDashboardStore();

  const [initialLoadingAnalytics, setInitialLoadingAnalytics] = useState(true);

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [preSelectedServiceId, setPreSelectedServiceId] = useState<string | null>(null);
  const [revealData, setRevealData] = useState<{
    tokenName: string;
    rawSecret: string;
  } | null>(null);

  // Upgrade Tier Modal
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [upgradingTierId, setUpgradingTierId] = useState<string | null>(null);
  const [upgradeSuccessMsg, setUpgradeSuccessMsg] = useState<string | null>(null);
  const [upgradeErrorMsg, setUpgradeErrorMsg] = useState<string | null>(null);

  // Logs Modal State
  const [logsModalConfig, setLogsModalConfig] = useState<{
    isOpen: boolean;
    tokenId?: string;
    origin?: string;
    status?: string;
    title?: string;
  }>({ isOpen: false });

  const openLogs = (config?: { tokenId?: string; origin?: string; status?: string; title?: string }) => {
    setLogsModalConfig({
      isOpen: true,
      tokenId: config?.tokenId,
      origin: config?.origin,
      status: config?.status,
      title: config?.title || "API Token Logs & Error Diagnostics",
    });
  };

  // Integration tab state
  const [activeSnippetTab, setActiveSnippetTab] = useState<
    "node" | "next" | "clientCreds" | "curl"
  >("node");
  const [copiedCode, setCopiedCode] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [resAuth, resServices, resTokens, resEntitlements, resTiers] = await Promise.all([
        fetch("/api/v1/auth/me").then((r) => r.json()),
        fetch("/api/v1/services").then((r) => r.json()),
        fetch("/api/v1/tokens").then((r) => r.json()),
        fetch("/api/v1/entitlements").then((r) => r.json()),
        fetch("/api/v1/tiers").then((r) => r.json()),
      ]);

      if (resAuth.user) setUser(resAuth.user);
      if (resTokens.tokens) setTokens(resTokens.tokens);
      if (resTiers.tiers) setAvailableTiers(resTiers.tiers);

      const userRole = resAuth.user?.role;
      if (userRole === "ADMIN") {
        if (resServices.services) setServices(resServices.services);
      } else {
        const entitled = (resEntitlements.entitlements || [])
          .map((e: any) => e.service)
          .filter(Boolean);
        setServices(entitled);
      }
    } catch (err) {
      console.error("Dashboard error:", err);
    } finally {
      setLoading(false);
    }
  };

  const loadAnalytics = async () => {
    try {
      setIsTransitioning(true);
      const query = new URLSearchParams({
        period: selectedPeriod,
        ...(selectedServiceId && selectedServiceId !== "all"
          ? { serviceId: selectedServiceId }
          : {}),
      });
      const res = await fetch(`/api/v1/user/analytics?${query.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setAnalyticsData(data.analytics);
      }
    } catch (err) {
      console.error("Failed to load user analytics:", err);
    } finally {
      setIsTransitioning(false);
      setInitialLoadingAnalytics(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [selectedServiceId, selectedPeriod]);

  // Returning from Stripe Checkout
  const [checkoutNotice, setCheckoutNotice] = useState<{ tone: "success" | "info"; text: string } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("checkout");
    if (!result) return;
    setCheckoutNotice(
      result === "success"
        ? { tone: "success", text: "Payment received. Your plan will update within a few seconds." }
        : { tone: "info", text: "Checkout was cancelled. You have not been charged." }
    );
    window.history.replaceState(null, "", window.location.pathname);
    if (result === "success") {
      // The Stripe webhook may land a moment after the redirect
      const t = setTimeout(() => {
        loadData();
        loadAnalytics();
      }, 4000);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleOpenCreateForService = (serviceId: string) => {
    setPreSelectedServiceId(serviceId);
    setIsCreateOpen(true);
  };

  const handleTokenCreated = (reveal: {
    tokenName: string;
    rawSecret: string;
  }) => {
    setIsCreateOpen(false);
    setPreSelectedServiceId(null);
    setRevealData(reveal);
    loadData();
    loadAnalytics();
  };

  const handleCheckoutTier = async (tier: any) => {
    setUpgradingTierId(tier.id);
    setUpgradeErrorMsg(null);
    setUpgradeSuccessMsg(null);

    try {
      const res = await fetch("/api/v1/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tierId: tier.id }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Checkout failed");
      }

      // Paid plans: hand off to Stripe Checkout; access is granted after payment is confirmed
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }

      setUpgradeSuccessMsg(`Successfully upgraded to ${tier.name}!`);
      await loadData();
      await loadAnalytics();
      setTimeout(() => {
        setIsUpgradeModalOpen(false);
        setUpgradeSuccessMsg(null);
      }, 2000);
    } catch (err: any) {
      setUpgradeErrorMsg(err.message);
    } finally {
      setUpgradingTierId(null);
    }
  };

  const codeSnippets = {
    node: `// Domain-signed token validation with the Daywalker SDK (works on any host)
// Setup once in your service's repo:
//   npm install @shelbyb/daywalker-sdk
//   npx daywalker init --domain YOUR_DOMAIN
// Env: DAYWALKER_API_KEY, DAYWALKER_DOMAIN, DAYWALKER_SIGNING_KEY
// Your client credentials (API key + signing key) are exchanged for a refreshable access token
// (POST /api/v1/oauth/token); no service slug is sent anywhere.
// Then click "Connect" on the token to add YOUR_DOMAIN to its allowed callers.
import { daywalker } from '@shelbyb/daywalker-sdk';

export async function checkAccess() {
  const result = await daywalker().validateToken();
  if (!result.ok) throw new Error(\`Access denied: \${result.message}\`);
  // result.data.rateLimit (per minute) and result.data.rateLimitHourly (per hour)
  return result.data;
}`,
    next: `// middleware.ts: Next.js middleware with the Daywalker SDK
// \`npx daywalker init\` registers your public key with Daywalker (no route handler needed)
import { NextResponse } from 'next/server';
import { daywalker } from '@shelbyb/daywalker-sdk';

export const config = { runtime: 'nodejs', matcher: '/api/:path*' };

export async function middleware(request: Request) {
  const token = request.headers.get('x-api-token');
  if (!token) {
    return NextResponse.json({ error: 'Missing x-api-token' }, { status: 401 });
  }

  const result = await daywalker().validateToken({ token });
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }
  return NextResponse.next();
}`,
    clientCreds: `// Server-to-Server M2M Authentication (Client Credentials)
import axios from 'axios';

const CLIENT_ID = process.env.SERVICE_CLIENT_ID;
const CLIENT_SECRET = process.env.SERVICE_CLIENT_SECRET;

export async function invokeServiceApi(endpoint) {
  const response = await axios.get(\`https://auth.daywalker.dev\${endpoint}\`, {
    headers: {
      'X-Client-Id': CLIENT_ID,
      'X-Client-Secret': CLIENT_SECRET,
      'Origin': 'https://myapp.com', // Enforced when URL whitelisting is active
    },
  });

  return response.data;
}`,
    curl: `# Token validation via CLI. Add "Authorization: Bearer <access_token>" (from POST /api/v1/oauth/token)
# to prove which client is calling; unsigned calls only pass tokens whose allowlist is empty,
# or lists this machine's IP / a domain whose DNS points at it)
curl -X POST https://auth.daywalker.dev/api/v1/tokens/validate \\
  -H "Content-Type: application/json" \\
  -d '{
    "token": "srv_live_demo111111111111111111111111111111111111111111111111111111111111"
  }'`,
  };

  const copyCurrentSnippet = () => {
    navigator.clipboard.writeText(codeSnippets[activeSnippetTab]);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const serviceOptions = services.map((s) => {
    const sTokens = tokens.filter((t) => t.serviceId === s.id && t.status === "ACTIVE");
    return {
      ...s,
      activeTokensCount: sTokens.length,
      maxTokensPerUser: s.maxTokensPerUser || user?.tier?.maxTokensPerUser || 5,
    };
  });

  const summary = analyticsData?.summary || {
    totalCalls: 0,
    successfulCalls: 0,
    rateLimitedCalls: 0,
    errorCalls: 0,
    activeTokensCount: 0,
    totalTokensCount: 0,
    entitledServicesCount: 0,
    successRatePercentage: 100,
  };

  const successRate =
    (summary as any).successRate ?? (summary as any).successRatePercentage ?? 100;
  const throttleRate =
    (summary as any).throttleRate ?? (summary as any).throttleRatePercentage ?? 0;

  const limitComparison = analyticsData?.limitComparison || {
    effectiveLimitPerMinute: 60,
    averageRequestsPerMinute: 0,
    utilizationPercentage: 0,
    headroomPercentage: 100,
    throttleRatePercentage: 0,
    isThrottled: false,
  };

  // Filtered & Paginated Entitled Services
  const filteredServices = useMemo(() => {
    if (!entitledSearch.trim()) return services;
    const q = entitledSearch.toLowerCase();
    return services.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        (s.description && s.description.toLowerCase().includes(q))
    );
  }, [services, entitledSearch]);

  const paginatedServices = useMemo(() => {
    const start = (entitledPage - 1) * entitledPageSize;
    return filteredServices.slice(start, start + entitledPageSize);
  }, [filteredServices, entitledPage, entitledPageSize]);

  return (
    <div className="space-y-8">
      <Link
        href="/pages"
        className="flex items-center justify-between gap-4 rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-4 hover:bg-indigo-500/20"
      >
        <div>
          <div className="font-medium text-white">Applications and pages</div>
          <div className="text-sm text-slate-300">Preview and customize your storefront, set its logo and features, and connect your own domain.</div>
        </div>
        <span className="shrink-0 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white">Open</span>
      </Link>
      <Link
        href="/pages?new=1"
        className="shrink-0 rounded-lg border border-indigo-500/60 px-3 py-2 text-sm font-medium text-indigo-200 hover:bg-indigo-500/20"
      >
        New application
      </Link>
      {checkoutNotice && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-xs ${
            checkoutNotice.tone === "success"
              ? "border-emerald-800 bg-emerald-950/80 text-emerald-300"
              : "border-slate-700 bg-slate-900 text-slate-300"
          }`}
        >
          <span>{checkoutNotice.text}</span>
          <button onClick={() => setCheckoutNotice(null)} className="opacity-70 hover:opacity-100" aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {/* Welcome Banner & Tier Badge */}
      <div className="relative overflow-hidden rounded-2xl border border-indigo-900/50 bg-gradient-to-r from-indigo-950/70 via-slate-900 to-slate-950 p-6 sm:p-8">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6 relative z-10">
          <div className="max-w-2xl">
            <div className="inline-flex items-center space-x-2 rounded-full bg-indigo-900/80 px-3 py-1 text-xs font-semibold text-indigo-300 border border-indigo-700/60 mb-3">
              <FontAwesomeIcon icon={faShield} className="h-3.5 w-3.5" />
              <span>Multi-Tenant Service Authorization Engine</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Welcome back, {user?.name || user?.email || "Developer"}
            </h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Manage your service authorization tokens, check sliding-window rate limits, and inspect
              real-time caller consumption analytics.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button onClick={() => setIsCreateOpen(true)} className="flex items-center space-x-2">
                <FontAwesomeIcon icon={faPlus} className="h-4 w-4" />
                <span>Create API Token</span>
              </Button>
              <Link href="/docs">
                <Button variant="outline" className="flex items-center space-x-2">
                  <FontAwesomeIcon icon={faBookOpen} className="h-4 w-4" />
                  <span>Explore API Docs</span>
                </Button>
              </Link>
            </div>
          </div>

          {/* Active Billing Tier Summary Card */}
          <div className="bg-slate-900/80 border border-indigo-900/60 rounded-xl p-4 md:w-72 shrink-0 flex flex-col justify-between">
            {loading ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3 w-20 rounded" />
                  <Skeleton className="h-4 w-16 rounded-full" />
                </div>
                <Skeleton className="h-6 w-24 rounded" />
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <Skeleton className="h-3 w-full rounded" />
                  <Skeleton className="h-3 w-full rounded" />
                </div>
              </div>
            ) : (
              <>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                      Your Billing Tier
                    </span>
                    <span className="inline-flex items-center space-x-1 rounded-full bg-indigo-950 border border-indigo-800 px-2 py-0.5 text-[10px] font-bold text-indigo-300">
                      <FontAwesomeIcon icon={faWandMagicSparkles} className="h-3 w-3 mr-0.5" />
                      {user?.tier?.name || "Free Tier"}
                    </span>
                  </div>
                  <div className="text-lg font-bold text-white">
                    {user?.tier?.price ? `$${user.tier.price.toFixed(2)}` : "Free"}
                    {user?.tier?.price > 0 && (
                      <span className="text-xs text-slate-400 font-normal">
                        {" "}
                        /{user.tier.billingFrequency?.toLowerCase()}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 space-y-1.5 text-xs text-slate-300 border-t border-slate-800/80 pt-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Default Rate Cap:</span>
                      <span className="font-semibold text-slate-200">
                        {user?.tier?.rateLimitPerMinute || 60} RPM
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Max API Keys/Service:</span>
                      <span className="font-semibold text-slate-200">
                        {user?.tier?.maxTokensPerUser || 5} Keys
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Active Issued Tokens:</span>
                      <span className="font-semibold text-indigo-400">
                        {tokens.filter((t) => t.status === "ACTIVE").length} Keys
                      </span>
                    </div>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsUpgradeModalOpen(true)}
                  className="mt-4 w-full text-xs text-indigo-300 border-indigo-900/60 hover:bg-indigo-950/40 flex items-center justify-center space-x-1"
                >
                  <FontAwesomeIcon icon={faCreditCard} className="h-3.5 w-3.5" />
                  <span>Change Plan / Tiers</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* DEVELOPER USAGE TELEMETRY & ANALYTICS SECTION */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-800">
          <div>
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faWaveSquare} className="h-5 w-5 text-indigo-400" />
              <h2 className="text-lg font-bold text-white">Usage & Telemetry Dashboard</h2>
              {isTransitioning && (
                <span className="inline-flex items-center space-x-1 text-[10px] text-indigo-400 bg-indigo-950/80 px-2 py-0.5 rounded-full border border-indigo-800 animate-pulse">
                  <FontAwesomeIcon icon={faRotate} className="h-2.5 w-2.5 animate-spin" />
                  <span>Updating...</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Real-time monitoring of validation volume, rate limit headroom, and caller origins
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Service Filter */}
            <div className="flex items-center space-x-1.5 bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1">
              <FontAwesomeIcon icon={faFilter} className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={selectedServiceId || "all"}
                onChange={(e) => setSelectedServiceId(e.target.value === "all" ? "" : e.target.value)}
                className="bg-transparent text-xs text-slate-200 focus:outline-none"
              >
                <option value="all" className="bg-slate-900 text-slate-200">
                  All Entitled Services
                </option>
                {services.map((svc) => (
                  <option key={svc.id} value={svc.id} className="bg-slate-900 text-slate-200">
                    {svc.name} ({svc.slug})
                  </option>
                ))}
              </select>
            </div>

            {/* Time Window Buttons */}
            <div className="flex items-center space-x-1 bg-slate-900 border border-slate-700/80 rounded-lg p-0.5 text-xs">
              {(["24h", "7d", "30d"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setSelectedPeriod(p)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    selectedPeriod === p
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {p === "24h" ? "24 Hours" : p === "7d" ? "7 Days" : "30 Days"}
                </button>
              ))}
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => openLogs({ title: "API Token Logs & Error Diagnostics" })}
              className="h-8 px-2.5 text-xs text-indigo-300 border-indigo-900/60 hover:bg-indigo-950/40 flex items-center space-x-1.5"
            >
              <FontAwesomeIcon icon={faListCheck} className="h-3.5 w-3.5" />
              <span>Inspect Logs</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={loadAnalytics}
              className="h-8 px-2 text-slate-400 hover:text-white"
              title="Refresh Analytics"
            >
              <FontAwesomeIcon
                icon={faRotate}
                className={`h-3.5 w-3.5 ${isTransitioning ? "animate-spin text-indigo-400" : ""}`}
              />
            </Button>
          </div>
        </div>

        {/* Telemetry Metric Cards with Smooth Opacity Transition */}
        {initialLoadingAnalytics && !analyticsData ? (
          <SkeletonMetricCard count={4} />
        ) : (
          <div
            className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 transition-opacity duration-200 ${
              isTransitioning ? "opacity-75" : "opacity-100"
            }`}
          >
            {/* Total Invocations */}
            <Card className="p-4 bg-slate-900/60 border-slate-800">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-400">Total Invocations</p>
                  <p className="text-2xl font-bold text-white mt-1">
                    {(summary.totalCalls ?? 0).toLocaleString()}
                  </p>
                  <div className="mt-1 flex items-center space-x-1.5 text-[11px]">
                    <span className="flex items-center text-emerald-400">
                      <FontAwesomeIcon icon={faCircleCheck} className="h-3 w-3 mr-1" />
                      {successRate}% Success Rate
                    </span>
                    {(summary.errorCalls ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => openLogs({ status: "errors", title: "API Token Error Logs (4xx & 5xx)" })}
                        className="text-rose-400 font-medium hover:underline flex items-center space-x-0.5 cursor-pointer"
                        title="Click to inspect error logs"
                      >
                        <span>• {summary.errorCalls} err</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  <FontAwesomeIcon icon={faWaveSquare} className="h-5 w-5" />
                </div>
              </div>
            </Card>

            {/* Rate Limit Utilization Gauge */}
            <Card className="p-4 bg-slate-900/60 border-slate-800">
              <div className="flex items-center justify-between">
                <div className="w-full pr-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-400">Limit Utilization</p>
                    <span className="text-xs font-bold text-slate-200">
                      {limitComparison.utilizationPercentage}%
                    </span>
                  </div>
                  <div className="mt-2 w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        limitComparison.utilizationPercentage > 85
                          ? "bg-rose-500"
                          : limitComparison.utilizationPercentage > 60
                          ? "bg-amber-500"
                          : "bg-indigo-500"
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(5, limitComparison.utilizationPercentage))}%`,
                      }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                    <span>Avg: {limitComparison.averageRequestsPerMinute} rpm</span>
                    <span>Cap: {limitComparison.effectiveLimitPerMinute} rpm</span>
                  </div>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  <FontAwesomeIcon icon={faGauge} className="h-5 w-5" />
                </div>
              </div>
            </Card>

            {/* Rate Limit & Throttling Status */}
            <Card className="p-4 bg-slate-900/60 border-slate-800">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-400">Throttled Requests (429)</p>
                  <p
                    className={`text-2xl font-bold mt-1 ${
                      (summary.rateLimitedCalls ?? 0) > 0 ? "text-amber-400" : "text-slate-200"
                    }`}
                  >
                    {(summary.rateLimitedCalls ?? 0).toLocaleString()}
                  </p>
                  <div className="mt-1 flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">
                      Throttle Rate:{" "}
                      <span
                        className={
                          throttleRate > 0 ? "text-amber-400 font-medium" : "text-slate-400"
                        }
                      >
                        {throttleRate}%
                      </span>
                    </span>
                    {(summary.rateLimitedCalls ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => openLogs({ status: "rate_limited", title: "Throttled Requests (429 Logs)" })}
                        className="text-amber-400 hover:text-amber-300 hover:underline font-medium cursor-pointer text-[10px]"
                      >
                        Inspect 429s &rarr;
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <FontAwesomeIcon icon={faTriangleExclamation} className="h-5 w-5" />
                </div>
              </div>
            </Card>

            {/* Active API Keys Headroom */}
            <Card className="p-4 bg-slate-900/60 border-slate-800">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-400">Provisioned API Keys</p>
                  <p className="text-2xl font-bold text-white mt-1">
                    {tokens.filter((t) => t.status === "ACTIVE").length}
                  </p>
                  <div className="mt-1 text-[11px] text-slate-400">
                    Across {services.length} Entitled Service{services.length === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <FontAwesomeIcon icon={faKey} className="h-5 w-5" />
                </div>
              </div>
            </Card>
          </div>
        )}

        {/* Traffic Chart & Telemetry Details */}
        <div
          className={`grid grid-cols-1 lg:grid-cols-3 gap-6 transition-opacity duration-200 ${
            isTransitioning ? "opacity-80" : "opacity-100"
          }`}
        >
          {/* Main Visual Time-Series Chart */}
          <Card className="p-5 border-slate-800 bg-slate-900/60 lg:col-span-2">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-4">
              <div className="flex items-center space-x-2">
                <FontAwesomeIcon icon={faArrowTrendUp} className="h-4 w-4 text-indigo-400" />
                <h3 className="font-bold text-sm text-white">Validation Request Traffic</h3>
              </div>
              <span className="text-[10px] text-slate-400 font-mono">
                Window: {selectedPeriod.toUpperCase()}
              </span>
            </div>

            {initialLoadingAnalytics && !analyticsData ? (
              <SkeletonChart />
            ) : (
              <AnalyticsChart
                data={analyticsData?.timeSeries || []}
                period={selectedPeriod}
              />
            )}
          </Card>

          {/* Caller Origins Telemetry */}
          <Card className="p-5 border-slate-800 bg-slate-900/60 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-800 mb-3">
                <div className="flex items-center space-x-2">
                  <FontAwesomeIcon icon={faGlobe} className="h-4 w-4 text-cyan-400" />
                  <h3 className="font-bold text-sm text-white">Top Caller Origins</h3>
                </div>
                <span className="text-[10px] text-slate-400 font-mono">
                  {analyticsData?.topOrigins?.length || 0} origins recorded
                </span>
              </div>

              {!analyticsData?.topOrigins || analyticsData.topOrigins.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No caller origins recorded for this window.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/60 text-xs">
                  {analyticsData.topOrigins.slice(0, 5).map((o: any, idx: number) => (
                    <div
                      key={idx}
                      className="py-2.5 flex items-center justify-between hover:bg-slate-800/30 px-1 rounded transition-colors"
                    >
                      <div className="flex items-center space-x-2 max-w-[65%]">
                        <span
                          className={`inline-block h-2 w-2 rounded-full shrink-0 ${
                            o.isWhitelisted ? "bg-emerald-400" : "bg-slate-500"
                          }`}
                        />
                        <div className="truncate">
                          <span className="font-mono text-slate-200 text-xs block truncate" title={o.origin}>
                            {o.origin}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {o.isWhitelisted ? "Whitelisted Origin" : "Direct / Server Client"}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2">
                        <div className="text-right">
                          <span className="font-semibold text-white">{o.totalCalls} calls</span>
                          <div className="flex items-center justify-end space-x-1.5 text-[10px]">
                            {(o.rateLimitedCalls ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => openLogs({ origin: o.origin, status: "rate_limited", title: `429 Throttled Logs: ${o.origin}` })}
                                className="text-amber-400 font-medium hover:underline cursor-pointer"
                              >
                                {o.rateLimitedCalls} throttled
                              </button>
                            )}
                            {(o.errorCalls ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => openLogs({ origin: o.origin, status: "errors", title: `Error Logs: ${o.origin}` })}
                                className="text-rose-400 font-medium hover:underline cursor-pointer"
                              >
                                {o.errorCalls} err
                              </button>
                            )}
                            <span className="text-slate-400">{o.percentage}%</span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openLogs({ origin: o.origin, title: `Request & Error Logs: ${o.origin}` })}
                          className="h-7 w-7 p-0 text-slate-400 hover:text-cyan-400 hover:bg-slate-800"
                          title={`View logs for ${o.origin}`}
                        >
                          <FontAwesomeIcon icon={faListCheck} className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* INLINE TOKEN ERROR & REQUEST LOGS SECTION */}
        <div className="pt-2">
          <TokenLogsViewer
            tokens={tokens}
            services={services}
            initialPeriod={selectedPeriod}
          />
        </div>
      </div>

      {/* MY ENTITLED SERVICES - PAGINATED */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">My Entitled Services</h2>
            <p className="text-xs text-slate-400">
              Services you are authorized to provision tokens for ({services.length} total)
            </p>
          </div>
          <div className="flex items-center space-x-3">
            <div className="w-64">
              <SearchInput
                value={entitledSearch}
                onChange={(val) => setEntitledSearch(val)}
                placeholder="Search entitled services..."
              />
            </div>
            <Link
              href="/tokens"
              className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center whitespace-nowrap"
            >
              <span>View All Tokens</span>
              <FontAwesomeIcon icon={faArrowRight} className="ml-1 h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {loading ? (
          <SkeletonServiceGrid count={3} />
        ) : services.length === 0 ? (
          <Card className="text-center py-8">
            <FontAwesomeIcon icon={faLayerGroup} className="mx-auto h-10 w-10 text-slate-600 mb-2" />
            <CardTitle className="text-base">No Services Entitled Yet</CardTitle>
            <CardDescription className="text-xs mt-1">
              Contact your administrator or upgrade your tier plan to unlock service tokens.
            </CardDescription>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsUpgradeModalOpen(true)}
              className="mt-4 text-xs text-indigo-300"
            >
              <FontAwesomeIcon icon={faWandMagicSparkles} className="mr-1 h-3.5 w-3.5" />
              Explore Service Plans
            </Button>
          </Card>
        ) : filteredServices.length === 0 ? (
          <Card className="text-center py-8 text-slate-400 text-xs">
            No entitled services matched your search filter.
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {paginatedServices.map((service) => {
                const serviceTokens = tokens.filter((t) => t.serviceId === service.id);
                const activeCount = serviceTokens.filter((t) => t.status === "ACTIVE").length;
                const maxKeyLimit =
                  service.maxTokensPerUser || user?.tier?.maxTokensPerUser || 5;

                return (
                  <Card
                    key={service.id}
                    className="flex flex-col justify-between hover:border-slate-700 transition-colors bg-slate-900/60"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="font-bold text-white text-base">{service.name}</h3>
                          <code className="text-[11px] text-indigo-400 font-mono bg-indigo-950/60 px-1.5 py-0.5 rounded">
                            {service.slug}
                          </code>
                        </div>
                        <span className="flex items-center space-x-1 text-[11px] font-semibold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-800">
                          <FontAwesomeIcon icon={faCircleCheck} className="h-3 w-3" />
                          <span>Entitled</span>
                        </span>
                      </div>

                      <p className="mt-3 text-xs text-slate-300 min-h-[36px]">
                        {service.description || "Monetized API & utility service."}
                      </p>

                      <div className="mt-4 pt-3 border-y border-slate-800/80 grid grid-cols-2 gap-2 text-xs text-slate-400 py-2.5">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                            Rate Limit
                          </span>
                          <span className="font-bold text-slate-200">
                            {service.rateLimitPerMinute} req/m
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-slate-500 block">
                            Token Quota
                          </span>
                          <span className="font-bold text-indigo-300">
                            {activeCount} / {maxKeyLimit} used
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenCreateForService(service.id)}
                        className="w-full text-xs"
                      >
                        <FontAwesomeIcon icon={faPlus} className="mr-1 h-3.5 w-3.5" />
                        Generate Token
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* Entitled Services Pagination */}
            {filteredServices.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 px-4 py-2">
                <Pagination
                  currentPage={entitledPage}
                  totalItems={filteredServices.length}
                  pageSize={entitledPageSize}
                  onPageChange={setEntitledPage}
                  onPageSizeChange={setEntitledPageSize}
                  pageSizeOptions={[6, 12, 24, 48]}
                  itemLabel="services"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* DEVELOPER INTEGRATION GUIDES */}
      <Card className="border-slate-800 bg-slate-900/90">
        <CardHeader className="border-b border-slate-800 pb-4">
          <div className="flex items-center space-x-2">
            <FontAwesomeIcon icon={faCode} className="h-5 w-5 text-indigo-400" />
            <CardTitle>Developer Integration Guide</CardTitle>
          </div>
          <CardDescription>
            Validate tokens in milliseconds with Valkey-backed rate limiting in your downstream services.
          </CardDescription>
        </CardHeader>

        <div className="pt-2">
          {/* Tabs */}
          <div className="flex border-b border-slate-800 px-6 space-x-4">
            <button
              onClick={() => setActiveSnippetTab("node")}
              className={`py-3 text-xs font-semibold border-b-2 transition-colors ${
                activeSnippetTab === "node"
                  ? "border-indigo-500 text-indigo-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              Node.js SDK
            </button>
            <button
              onClick={() => setActiveSnippetTab("next")}
              className={`py-3 text-xs font-semibold border-b-2 transition-colors ${
                activeSnippetTab === "next"
                  ? "border-indigo-500 text-indigo-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              Next.js 15 Middleware
            </button>
            <button
              onClick={() => setActiveSnippetTab("clientCreds")}
              className={`py-3 text-xs font-semibold border-b-2 transition-colors ${
                activeSnippetTab === "clientCreds"
                  ? "border-indigo-500 text-indigo-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              M2M Client Credentials
            </button>
            <button
              onClick={() => setActiveSnippetTab("curl")}
              className={`py-3 text-xs font-semibold border-b-2 transition-colors ${
                activeSnippetTab === "curl"
                  ? "border-indigo-500 text-indigo-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              cURL CLI
            </button>
          </div>

          <div className="p-6 relative">
            <div className="absolute top-8 right-8">
              <Button
                variant="ghost"
                size="sm"
                onClick={copyCurrentSnippet}
                className="text-xs text-slate-400 hover:text-white"
              >
                {copiedCode ? (
                  <>
                    <FontAwesomeIcon icon={faCheck} className="mr-1.5 h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied!</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faCopy} className="mr-1.5 h-3.5 w-3.5" />
                    <span>Copy Code</span>
                  </>
                )}
              </Button>
            </div>

            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-5 font-mono text-xs text-slate-300 leading-relaxed border border-slate-800">
              <code>{codeSnippets[activeSnippetTab]}</code>
            </pre>
          </div>
        </div>
      </Card>

      {/* CREATE TOKEN MODAL */}
      <CreateTokenModal
        isOpen={isCreateOpen}
        onClose={() => {
          setIsCreateOpen(false);
          setPreSelectedServiceId(null);
        }}
        onTokenCreated={(token: any, rawSecret: string) => {
          handleTokenCreated({
            tokenName: token.name,
            rawSecret,
          });
        }}
        services={serviceOptions}
        preSelectedServiceId={preSelectedServiceId}
      />

      {/* SINGLE REVEAL SECRET MODAL */}
      {revealData && (
        <TokenRevealDialog
          isOpen={true}
          onClose={() => setRevealData(null)}
          tokenName={revealData.tokenName}
          rawSecret={revealData.rawSecret}
        />
      )}

      {/* UPGRADE / CHANGE TIER MODAL */}
      {isUpgradeModalOpen && (
        <Modal
          isOpen={true}
          onClose={() => {
            setIsUpgradeModalOpen(false);
            setUpgradeErrorMsg(null);
            setUpgradeSuccessMsg(null);
          }}
          title="Explore Billing Tiers"
          description="Switch your subscription plan with Stripe payment gateway integration."
        >
          <div className="space-y-4">
            {upgradeSuccessMsg && (
              <div className="flex items-center space-x-2 rounded-lg bg-emerald-950/80 border border-emerald-800 p-3 text-xs text-emerald-300">
                <FontAwesomeIcon icon={faCircleCheck} className="h-4 w-4" />
                <span>{upgradeSuccessMsg}</span>
              </div>
            )}

            {upgradeErrorMsg && (
              <div className="flex items-center space-x-2 rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
                <FontAwesomeIcon icon={faTriangleExclamation} className="h-4 w-4" />
                <span>{upgradeErrorMsg}</span>
              </div>
            )}

            <div className="space-y-3 max-h-96 overflow-y-auto">
              {availableTiers
                .filter((t) => t.isActive && !t.isArchived)
                .map((tier) => {
                  const isCurrent = user?.tier?.id === tier.id;
                  const isProcessing = upgradingTierId === tier.id;

                  return (
                    <div
                      key={tier.id}
                      className={`p-4 rounded-xl border transition-colors flex items-center justify-between ${
                        isCurrent
                          ? "bg-indigo-950/40 border-indigo-700"
                          : "bg-slate-950 border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="font-bold text-white text-sm">{tier.name}</span>
                          {tier.isDefault && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.2 text-[9px] text-slate-300">
                              DEFAULT
                            </span>
                          )}
                          {isCurrent && (
                            <span className="rounded bg-indigo-900/80 border border-indigo-700 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                              ACTIVE PLAN
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {tier.description || "API subscription plan."}
                        </p>
                        <div className="text-[11px] text-slate-500 mt-1 flex items-center space-x-3">
                          <span>Rate: {tier.rateLimitPerMinute} RPM</span>
                          <span>•</span>
                          <span>Keys: {tier.maxTokensPerUser}/service</span>
                        </div>
                      </div>

                      <div className="text-right pl-4">
                        <div className="text-base font-bold text-white mb-2">
                          {tier.price === 0 ? "Free" : `$${tier.price}/mo`}
                        </div>
                        {isCurrent ? (
                          <Button variant="outline" size="sm" disabled className="text-xs">
                            Current
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={isProcessing}
                            isLoading={isProcessing}
                            onClick={() => handleCheckoutTier(tier)}
                            className="text-xs"
                          >
                            <FontAwesomeIcon icon={faCreditCard} className="mr-1 h-3 w-3" />
                            {tier.price === 0 ? "Switch" : "Subscribe"}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <Button variant="outline" onClick={() => setIsUpgradeModalOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* GLOBAL TOKEN LOGS MODAL */}
      <TokenLogsModal
        isOpen={logsModalConfig.isOpen}
        onClose={() => setLogsModalConfig({ isOpen: false })}
        tokens={tokens}
        services={services}
        initialTokenId={logsModalConfig.tokenId}
        initialOrigin={logsModalConfig.origin}
        initialStatus={logsModalConfig.status}
        title={logsModalConfig.title}
      />
    </div>
  );
}
