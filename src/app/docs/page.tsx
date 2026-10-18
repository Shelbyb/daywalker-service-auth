"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import "swagger-ui-react/swagger-ui.css";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowLeft,
  faKey,
  faShield,
  faLock,
  faCheck,
  faTerminal,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Skeleton } from "@/components/ui/Skeleton";

// Dynamically import SwaggerUI to prevent SSR issues in Next.js App Router
const SwaggerUI = dynamic(() => import("swagger-ui-react"), {
  ssr: false,
  loading: () => (
    <div className="space-y-4 p-6">
      <Skeleton className="h-8 w-64 rounded-lg bg-slate-200" />
      <Skeleton className="h-4 w-96 rounded bg-slate-200" />
      <div className="space-y-3 pt-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-lg bg-slate-100" />
        ))}
      </div>
    </div>
  ),
});

export default function ApiDocsPage() {
  const [spec, setSpec] = useState<any>(null);
  const [user, setUser] = useState<any>(null);
  const [view, setView] = useState<"user" | "admin">("user");
  const [loading, setLoading] = useState(true);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);

  useEffect(() => {
    // Fetch authenticated user profile
    fetch("/api/v1/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) {
          setUser(data.user);
          if (data.user.role === "ADMIN") {
            setView("admin");
          }
        }
      })
      .catch((err) => console.warn("Failed to fetch user session:", err));
  }, []);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/docs?view=${view}`)
      .then((res) => res.json())
      .then((data) => {
        setSpec(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load OpenAPI spec:", err);
        setLoading(false);
      });
  }, [view]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSnippet(id);
    setTimeout(() => setCopiedSnippet(null), 2000);
  };

  const appEnv = (process.env.APP_ENV || process.env.NEXT_PUBLIC_APP_ENV || "local").trim().toLowerCase();
  const fallbackUrl =
    appEnv === "local"
      ? "http://localhost:3000"
      : process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SWAGGER_SERVER_URL || "https://auth.daywalker.dev";
  const serverUrl = spec?.servers?.[0]?.url || fallbackUrl;

  const sampleValidateCurl = `curl -X POST ${serverUrl}/api/v1/tokens/validate \\
  -H "Content-Type: application/json" \\
  -d '{
    "token": "srv_live_demo111111111111111111111111111111111111111111111111111111111111",
    "serviceSlug": "fast-geo-ip"
  }'`;

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100">
      {/* Navigation Header */}
      <header className="border-b border-slate-800 bg-slate-950 px-6 py-4 sticky top-0 z-30 shadow-md">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center space-x-3">
            <Link
              href="/"
              className="flex items-center text-xs font-semibold text-slate-400 hover:text-white transition-colors"
            >
              <FontAwesomeIcon icon={faArrowLeft} className="mr-1.5 h-3.5 w-3.5" />
              Back to Dashboard
            </Link>
            <span className="text-slate-700">|</span>
            <div className="flex items-center space-x-2">
              <BrandLogo size={28} />
              <span className="font-bold tracking-tight text-white text-base">
                Service Auth OpenAPI Specification
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            {/* Role indicator */}
            {user ? (
              <span
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                  user.role === "ADMIN"
                    ? "bg-purple-950/80 text-purple-300 border-purple-800"
                    : "bg-indigo-950/80 text-indigo-300 border-indigo-800"
                }`}
              >
                {user.role === "ADMIN" ? (
                  <>
                    <FontAwesomeIcon icon={faLock} className="h-3.5 w-3.5 text-purple-400" />
                    <span>Admin Session</span>
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faKey} className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Developer Session</span>
                  </>
                )}
              </span>
            ) : (
              <span className="inline-flex items-center space-x-1 text-xs text-slate-400">
                <FontAwesomeIcon icon={faShield} className="h-4 w-4 text-emerald-400" />
                <span>Public Documentation</span>
              </span>
            )}

            {/* Spec View Switcher for Admins */}
            {user?.role === "ADMIN" && (
              <div className="flex items-center space-x-1 bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
                <button
                  onClick={() => setView("user")}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    view === "user"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Developer API View
                </button>
                <button
                  onClick={() => setView("admin")}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    view === "admin"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Admin Full View
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        {/* Quick Testing & Auth Guide Card */}
        <div className="rounded-xl border border-indigo-900/60 bg-slate-950 p-5 shadow-lg">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2 text-indigo-400 text-xs font-bold uppercase tracking-wider mb-1">
                <FontAwesomeIcon icon={faWandMagicSparkles} className="h-3.5 w-3.5" />
                <span>Interactive Swagger UI Instructions</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                Use the <strong>Authorize</strong> button below to pre-configure your{" "}
                <code className="text-indigo-300 bg-slate-900 px-1 py-0.5 rounded font-mono">
                  x-api-token
                </code>{" "}
                or <code className="text-indigo-300 bg-slate-900 px-1 py-0.5 rounded font-mono">
                  Bearer &lt;JWT&gt;
                </code>{" "}
                credentials. Token validation responses include real-time rate limit headers for the
                per-minute window (
                <code className="font-mono text-slate-400">X-RateLimit-Limit</code>,{" "}
                <code className="font-mono text-slate-400">X-RateLimit-Remaining</code>,{" "}
                <code className="font-mono text-slate-400">X-RateLimit-Reset</code>) and the per-hour window (
                <code className="font-mono text-slate-400">X-RateLimit-Hourly-Limit</code>,{" "}
                <code className="font-mono text-slate-400">X-RateLimit-Hourly-Remaining</code>,{" "}
                <code className="font-mono text-slate-400">X-RateLimit-Hourly-Reset</code>).
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => handleCopy(sampleValidateCurl, "validate")}
              className="text-xs shrink-0 self-start md:self-auto flex items-center space-x-1.5"
            >
              {copiedSnippet === "validate" ? (
                <>
                  <FontAwesomeIcon icon={faCheck} className="h-3.5 w-3.5 text-emerald-400" />
                  <span>cURL Copied</span>
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faTerminal} className="h-3.5 w-3.5" />
                  <span>Copy cURL Validation Example</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Swagger UI Container */}
        <div className="rounded-xl bg-white p-6 shadow-2xl text-slate-900 overflow-hidden">
          {loading || !spec ? (
            <div className="space-y-4 p-6">
              <Skeleton className="h-8 w-64 rounded-lg bg-slate-200" />
              <Skeleton className="h-4 w-96 rounded bg-slate-200" />
              <div className="space-y-3 pt-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full rounded-lg bg-slate-100" />
                ))}
              </div>
            </div>
          ) : (
            <SwaggerUI spec={spec} />
          )}
        </div>
      </main>
    </div>
  );
}
