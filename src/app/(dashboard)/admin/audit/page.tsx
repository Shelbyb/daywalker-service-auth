"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faScroll,
  faChevronDown,
  faChevronRight,
  faRotate,
} from "@fortawesome/free-solid-svg-icons";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Pagination, SearchInput } from "@/components/ui/Pagination";
import { SkeletonTable } from "@/components/ui/Skeleton";

interface AuditLog {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorType: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

const ACTION_FILTERS = [
  { label: "All actions", value: "" },
  { label: "Authentication", value: "auth." },
  { label: "Users", value: "user." },
  { label: "Services", value: "service." },
  { label: "Tiers", value: "tier." },
  { label: "Credentials", value: "credential." },
  { label: "Entitlements", value: "entitlement." },
  { label: "Settings", value: "settings." },
  { label: "Billing", value: "billing." },
];

function actionClass(action: string): string {
  if (/\.(delete|revoke|failed|rate_limited)$/.test(action) || action.endsWith(".disable")) {
    return "bg-rose-950/60 text-rose-300 border-rose-800";
  }
  if (action.startsWith("auth.")) return "bg-blue-950/60 text-blue-300 border-blue-800";
  if (action.startsWith("user.")) return "bg-purple-950/60 text-purple-300 border-purple-800";
  if (action.startsWith("billing.")) return "bg-emerald-950/60 text-emerald-300 border-emerald-800";
  return "bg-slate-800/60 text-slate-300 border-slate-700";
}

function actorBadgeClass(type: string): string {
  switch (type) {
    case "USER":
      return "text-indigo-300";
    case "CLIENT_CREDENTIAL":
      return "text-amber-300";
    case "SYSTEM":
      return "text-emerald-300";
    default:
      return "text-slate-500";
  }
}

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [debouncedActor, setDebouncedActor] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedActor(actor);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [actor]);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (action) params.set("action", action);
      if (debouncedActor) params.set("actor", debouncedActor);
      const res = await fetch(`/api/v1/admin/audit?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load audit log");
      setLogs(data.logs);
      setTotal(data.total);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, action, debouncedActor]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-white">
            <FontAwesomeIcon icon={faScroll} className="h-6 w-6 text-indigo-400" />
            Audit Log
          </h1>
          <p className="text-sm text-slate-400">
            Sign-ins, account security changes, and administrative actions across the platform.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={isLoading}>
          <FontAwesomeIcon icon={faRotate} className={`mr-1.5 h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <select
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
        >
          {ACTION_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <SearchInput
          value={actor}
          onChange={setActor}
          placeholder="Filter by actor email…"
          className="sm:w-72"
        />
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-800 bg-rose-950/80 p-3 text-xs text-rose-300">{errorMsg}</div>
      )}

      {isLoading && logs.length === 0 ? (
        <SkeletonTable rows={10} cols={6} />
      ) : (
        <Card className="p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="w-6 px-3 py-3" />
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">Actor</th>
                  <th className="px-3 py-3">Action</th>
                  <th className="px-3 py-3">Target</th>
                  <th className="px-3 py-3">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-slate-500">
                      No audit events match these filters.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => {
                    const isOpen = expanded.has(log.id);
                    const hasDetails = Boolean(log.metadata) || Boolean(log.userAgent);
                    return (
                      <Fragment key={log.id}>
                        <tr
                          className={`hover:bg-slate-900/60 ${hasDetails ? "cursor-pointer" : ""}`}
                          onClick={() => hasDetails && toggle(log.id)}
                        >
                          <td className="px-3 py-2.5 text-slate-500">
                            {hasDetails &&
                              (isOpen ? <FontAwesomeIcon icon={faChevronDown} className="h-3 w-3" /> : <FontAwesomeIcon icon={faChevronRight} className="h-3 w-3" />)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-300">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="text-slate-200">{log.actorEmail || "—"}</div>
                            <div className={`text-[10px] font-semibold uppercase tracking-wider ${actorBadgeClass(log.actorType)}`}>
                              {log.actorType.replace("_", " ")}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[11px] ${actionClass(log.action)}`}>
                              {log.action}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-400">
                            {log.targetType ? (
                              <>
                                <span className="text-slate-300">{log.targetType}</span>{" "}
                                <span className="font-mono text-[10px] text-slate-500">{log.targetId}</span>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-400">{log.ipAddress || "—"}</td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-950/50">
                            <td />
                            <td colSpan={5} className="px-3 py-3">
                              {log.userAgent && (
                                <div className="mb-2 text-[11px] text-slate-500">
                                  <span className="font-semibold text-slate-400">User agent:</span> {log.userAgent}
                                </div>
                              )}
                              {log.metadata && (
                                <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
                                  {JSON.stringify(log.metadata, null, 2)}
                                </pre>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-800 px-3">
            <Pagination
              currentPage={page}
              totalItems={total}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[25, 50, 100]}
              itemLabel="events"
            />
          </div>
        </Card>
      )}
    </div>
  );
}
