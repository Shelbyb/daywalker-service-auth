"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faHeartPulse,
  faRotate,
  faDatabase,
  faBolt,
  faCreditCard,
  faEnvelope,
  faCommentSms,
  faArrowRight,
} from "@fortawesome/free-solid-svg-icons";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import type { IntegrationState, IntegrationStatus, StatusReport } from "@/lib/integrations/status";

const AUTO_REFRESH_MS = 60_000;

const STATE_STYLES: Record<IntegrationState, { label: string; pill: string; dot: string }> = {
  operational: {
    label: "Operational",
    pill: "border-emerald-800 bg-emerald-950/80 text-emerald-400",
    dot: "bg-emerald-400",
  },
  degraded: { label: "Degraded", pill: "border-amber-800 bg-amber-950/80 text-amber-300", dot: "bg-amber-400" },
  down: { label: "Down", pill: "border-rose-800 bg-rose-950/80 text-rose-300", dot: "bg-rose-400" },
  not_configured: {
    label: "Not configured",
    pill: "border-slate-700 bg-slate-800/80 text-slate-300",
    dot: "bg-slate-500",
  },
};

const ICONS: Record<IntegrationStatus["id"], IconDefinition> = {
  database: faDatabase,
  valkey: faBolt,
  stripe: faCreditCard,
  email: faEnvelope,
  twilio: faCommentSms,
};

// Integrations whose credentials are managed on the Settings page
const CONFIGURABLE = new Set<IntegrationStatus["id"]>(["stripe", "email", "twilio"]);

const OVERALL_MESSAGE: Record<IntegrationState, string> = {
  operational: "All systems operational",
  degraded: "Some integrations are degraded",
  down: "One or more integrations are down",
  not_configured: "Nothing configured yet",
};

function formatDetailKey(key: string): string {
  return key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
}

function formatDetailValue(value: string | number | boolean | null): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function StatePill({ state }: { state: IntegrationState }) {
  const style = STATE_STYLES[state];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold ${style.pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

function IntegrationCard({ integration }: { integration: IntegrationStatus }) {
  const details = Object.entries(integration.details);
  const mode = integration.id === "stripe" ? integration.details.mode : null;

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <FontAwesomeIcon icon={ICONS[integration.id]} className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-white">{integration.name}</h2>
          {mode && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                mode === "live"
                  ? "border-emerald-800 bg-emerald-950/60 text-emerald-300"
                  : "border-amber-800 bg-amber-950/60 text-amber-300"
              }`}
            >
              {String(mode)}
            </span>
          )}
        </div>
        <StatePill state={integration.state} />
      </div>

      <p className="text-xs leading-relaxed text-slate-300">{integration.message}</p>

      {details.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-[11px]">
          {details.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-slate-500">{formatDetailKey(key)}</dt>
              <dd className="truncate text-right font-mono text-slate-300">{formatDetailValue(value)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-auto flex items-center justify-between pt-1 text-[11px] text-slate-500">
        <span>
          {integration.latencyMs !== null ? `${integration.latencyMs} ms · ` : ""}
          {new Date(integration.checkedAt).toLocaleTimeString()}
        </span>
        {CONFIGURABLE.has(integration.id) && (
          <Link href="/admin/settings" className="text-indigo-400 hover:text-indigo-300">
            Configure <FontAwesomeIcon icon={faArrowRight} className="ml-0.5 h-2.5 w-2.5" />
          </Link>
        )}
      </div>
    </Card>
  );
}

export default function AdminStatusPage() {
  const [report, setReport] = useState<StatusReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh: boolean) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/status${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load status");
      setReport(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const timer = setInterval(() => load(false), AUTO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const twilio = report?.integrations.find((i) => i.id === "twilio");
  const smsUsersAtRisk =
    twilio && twilio.state !== "operational" && Number(twilio.details.smsEnrolledUsers ?? 0) > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <FontAwesomeIcon icon={faHeartPulse} className="h-6 w-6 text-indigo-400" />
            System Status
          </h1>
          <p className="text-sm text-slate-400">
            Live checks against third-party integrations and backing services. Refreshes every minute.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => load(true)} disabled={isLoading}>
          <FontAwesomeIcon icon={faRotate} className={`mr-1.5 h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-800 bg-rose-950/80 p-3 text-xs text-rose-300">{error}</div>
      )}

      {report && (
        <Card className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <StatePill state={report.overall} />
            <span className="text-sm font-semibold text-white">{OVERALL_MESSAGE[report.overall]}</span>
          </div>
          <span className="text-xs text-slate-500">
            Checked {new Date(report.checkedAt).toLocaleTimeString()}
            {report.cached ? " (cached)" : ""}
          </span>
        </Card>
      )}

      {smsUsersAtRisk && (
        <div className="rounded-lg border border-amber-800 bg-amber-950/60 p-3 text-xs leading-relaxed text-amber-200">
          <span className="font-semibold">SMS sign-in is unavailable.</span> Users who only have SMS two-factor can
          still sign in with one of their recovery codes. Users with an authenticator app aren&apos;t affected.
        </div>
      )}

      {report && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {report.integrations.map((integration) => (
            <IntegrationCard key={integration.id} integration={integration} />
          ))}
        </div>
      )}
    </div>
  );
}
