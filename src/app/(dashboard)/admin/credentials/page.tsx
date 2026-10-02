"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faLock,
  faPlus,
  faMagnifyingGlass,
  faCopy,
  faCheck,
  faShieldHalved,
  faShield,
  faGlobe,
  faWaveSquare,
  faLayerGroup,
  faWandMagicSparkles,
  faUsers,
  faEye,
  faEyeSlash,
  faTrashCan,
  faTerminal,
  faArrowUpRightFromSquare,
  faFilter,
  faRotate,
  faClock,
  faTowerBroadcast,
  faBolt,
} from "@fortawesome/free-solid-svg-icons";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { AVAILABLE_SCOPES, ApiScopeDefinition } from "@/lib/credential";
import { Skeleton, SkeletonMetricCard } from "@/components/ui/Skeleton";
import { Pagination, SearchInput } from "@/components/ui/Pagination";

interface ClientCredential {
  id: string;
  clientId: string;
  secretPrefix: string;
  name: string;
  description: string | null;
  scopes: string[];
  allowedOrigins: string[];
  status: "ACTIVE" | "REVOKED" | "EXPIRED";
  rateLimitPerMinute: number;
  rateLimitPerHour: number;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  _count?: {
    usageLogs?: number;
  };
}

interface CredentialLog {
  id: string;
  credentialId: string;
  endpoint: string;
  method: string;
  statusCode: number;
  origin: string | null;
  referer: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  latencyMs: number;
  timestamp: string;
}

export default function AdminCredentialsPage() {
  const [credentials, setCredentials] = useState<ClientCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Inspector modal search & pagination state
  const [logSearch, setLogSearch] = useState("");
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(15);

  // Create Modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<string[]>(["*"]);
  const [createAllowedOrigins, setCreateAllowedOrigins] = useState("");
  const [createRpm, setCreateRpm] = useState(120);
  const [createRph, setCreateRph] = useState(5000);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createError, setCreateError] = useState("");

  // Secret Reveal Dialog
  const [revealModal, setRevealModal] = useState<{
    isOpen: boolean;
    credential: ClientCredential | null;
    clientSecret: string;
  }>({ isOpen: false, credential: null, clientSecret: "" });

  const [copiedClientId, setCopiedClientId] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [showSecret, setShowSecret] = useState(false);

  // Inspector / Logs Modal
  const [inspectModal, setInspectModal] = useState<{
    isOpen: boolean;
    credential: ClientCredential | null;
    logs: CredentialLog[];
    loadingLogs: boolean;
  }>({ isOpen: false, credential: null, logs: [], loadingLogs: false });

  // Edit Scopes/Origins Modal
  const [editModal, setEditModal] = useState<{
    isOpen: boolean;
    credential: ClientCredential | null;
    name: string;
    description: string;
    scopes: string[];
    allowedOrigins: string;
    rateLimitPerMinute: number;
    status: "ACTIVE" | "REVOKED";
  }>({
    isOpen: false,
    credential: null,
    name: "",
    description: "",
    scopes: [],
    allowedOrigins: "",
    rateLimitPerMinute: 120,
    status: "ACTIVE",
  });

  const fetchCredentials = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/v1/admin/credentials");
      if (!res.ok) throw new Error("Failed to load credentials");
      const data = await res.json();
      setCredentials(data.credentials || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCredentials();
  }, []);

  const handleCreateCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) {
      setCreateError("Credential name is required");
      return;
    }

    try {
      setIsSubmitting(true);
      setCreateError("");

      const originsList = createAllowedOrigins
        .split(/[\n,]+/)
        .map((o) => o.trim())
        .filter(Boolean);

      const res = await fetch("/api/v1/admin/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: createName.trim(),
          description: createDescription.trim() || null,
          scopes: selectedScopes.length > 0 ? selectedScopes : ["*"],
          allowedOrigins: originsList,
          rateLimitPerMinute: createRpm,
          rateLimitPerHour: createRph,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to create client credential");
      }

      setIsCreateOpen(false);
      setCreateName("");
      setCreateDescription("");
      setSelectedScopes(["*"]);
      setCreateAllowedOrigins("");

      // Open single-reveal dialog
      setRevealModal({
        isOpen: true,
        credential: data.credential,
        clientSecret: data.clientSecret,
      });

      fetchCredentials();
    } catch (err: any) {
      setCreateError(err.message || "Error creating credential");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevokeCredential = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to permanently revoke client credentials for '${name}'? All applications using this client will immediately lose access.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/admin/credentials/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "REVOKED" }),
      });
      if (res.ok) {
        fetchCredentials();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const openInspector = async (credential: ClientCredential) => {
    setInspectModal({
      isOpen: true,
      credential,
      logs: [],
      loadingLogs: true,
    });
    setLogSearch("");
    setLogPage(1);

    try {
      const res = await fetch(`/api/v1/admin/credentials/${credential.id}`);
      if (res.ok) {
        const data = await res.json();
        setInspectModal((prev) => ({
          ...prev,
          logs: data.logs || [],
          loadingLogs: false,
        }));
      }
    } catch (err) {
      console.error(err);
      setInspectModal((prev) => ({ ...prev, loadingLogs: false }));
    }
  };

  const openEditModal = (c: ClientCredential) => {
    setEditModal({
      isOpen: true,
      credential: c,
      name: c.name,
      description: c.description || "",
      scopes: [...c.scopes],
      allowedOrigins: (c.allowedOrigins || []).join(", "),
      rateLimitPerMinute: c.rateLimitPerMinute,
      status: c.status === "ACTIVE" ? "ACTIVE" : "REVOKED",
    });
  };

  const handleUpdateCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal.credential) return;

    try {
      setIsSubmitting(true);
      const originsList = editModal.allowedOrigins
        .split(/[\n,]+/)
        .map((o) => o.trim())
        .filter(Boolean);

      const res = await fetch(`/api/v1/admin/credentials/${editModal.credential.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editModal.name.trim(),
          description: editModal.description.trim() || null,
          scopes: editModal.scopes,
          allowedOrigins: originsList,
          rateLimitPerMinute: editModal.rateLimitPerMinute,
          status: editModal.status,
        }),
      });

      if (res.ok) {
        setEditModal((prev) => ({ ...prev, isOpen: false }));
        fetchCredentials();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleScope = (scope: string) => {
    if (scope === "*") {
      setSelectedScopes(["*"]);
      return;
    }

    let next = selectedScopes.filter((s) => s !== "*");
    if (next.includes(scope)) {
      next = next.filter((s) => s !== scope);
      if (next.length === 0) next = ["*"];
    } else {
      next.push(scope);
    }
    setSelectedScopes(next);
  };

  const toggleEditScope = (scope: string) => {
    if (scope === "*") {
      setEditModal((prev) => ({ ...prev, scopes: ["*"] }));
      return;
    }

    let next = editModal.scopes.filter((s) => s !== "*");
    if (next.includes(scope)) {
      next = next.filter((s) => s !== scope);
      if (next.length === 0) next = ["*"];
    } else {
      next.push(scope);
    }
    setEditModal((prev) => ({ ...prev, scopes: next }));
  };

  const copyToClipboard = (text: string, setter: (val: boolean) => void) => {
    navigator.clipboard.writeText(text);
    setter(true);
    setTimeout(() => setter(false), 2000);
  };

  // Filter credentials
  const filteredCredentials = credentials.filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.clientId.toLowerCase().includes(search.toLowerCase()) ||
      (c.description && c.description.toLowerCase().includes(search.toLowerCase())) ||
      c.scopes.some((s) => s.toLowerCase().includes(search.toLowerCase()));

    const matchesStatus =
      statusFilter === "ALL" || c.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const paginatedCredentials = filteredCredentials.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  // Filter & paginate inspect logs
  const filteredLogs = inspectModal.logs.filter((log) => {
    if (!logSearch.trim()) return true;
    const q = logSearch.toLowerCase();
    return (
      log.endpoint.toLowerCase().includes(q) ||
      log.method.toLowerCase().includes(q) ||
      String(log.statusCode).includes(q) ||
      (log.origin && log.origin.toLowerCase().includes(q)) ||
      (log.referer && log.referer.toLowerCase().includes(q)) ||
      (log.ipAddress && log.ipAddress.toLowerCase().includes(q)) ||
      (log.userAgent && log.userAgent.toLowerCase().includes(q))
    );
  });

  const paginatedLogs = filteredLogs.slice(
    (logPage - 1) * logPageSize,
    logPage * logPageSize
  );

  const totalCalls = credentials.reduce((acc, c) => acc + (c._count?.usageLogs || 0), 0);
  const activeCount = credentials.filter((c) => c.status === "ACTIVE").length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center space-x-2.5">
            <FontAwesomeIcon icon={faLock} className="h-6 w-6 text-indigo-400" />
            <span>Client Credentials & API Scopes</span>
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Issue and secure programmatic access for external microservices, CI/CD, and partner SDKs with granular permissions and URL whitelisting.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setCreateError("");
            setIsCreateOpen(true);
          }}
          className="shadow-lg shadow-indigo-500/20"
        >
          <FontAwesomeIcon icon={faPlus} className="mr-2 h-4 w-4" />
          Issue Client Credentials
        </Button>
      </div>

      {/* KPI Stats */}
      {loading ? (
        <SkeletonMetricCard count={4} />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-4 bg-slate-900/60 border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-400">Total Credentials</p>
                <p className="text-2xl font-bold text-white mt-1">{credentials.length}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                <FontAwesomeIcon icon={faLock} className="h-5 w-5" />
              </div>
            </div>
          </Card>

          <Card className="p-4 bg-slate-900/60 border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-400">Active Clients</p>
                <p className="text-2xl font-bold text-emerald-400 mt-1">{activeCount}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <FontAwesomeIcon icon={faShield} className="h-5 w-5" />
              </div>
            </div>
          </Card>

          <Card className="p-4 bg-slate-900/60 border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-400">API Calls Handled</p>
                <p className="text-2xl font-bold text-cyan-400 mt-1">{totalCalls}</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                <FontAwesomeIcon icon={faWaveSquare} className="h-5 w-5" />
              </div>
            </div>
          </Card>

          <Card className="p-4 bg-slate-900/60 border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-slate-400">Origin Security</p>
                <p className="text-2xl font-bold text-purple-400 mt-1">Whitelisting</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20">
                <FontAwesomeIcon icon={faGlobe} className="h-5 w-5" />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Filter and Search Bar */}
      <Card className="p-4 bg-slate-900/40 border-slate-800">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <FontAwesomeIcon icon={faMagnifyingGlass} className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by client name, client ID, or scope..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-8 py-2 text-xs text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            {search && (
              <button
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-200 text-xs"
                title="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <FontAwesomeIcon icon={faFilter} className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Only</option>
              <option value="REVOKED">Revoked Only</option>
            </select>

            <Button variant="ghost" size="sm" onClick={fetchCredentials} title="Refresh">
              <FontAwesomeIcon icon={faRotate} className={`h-3.5 w-3.5 text-slate-400 ${loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
      </Card>

      {/* Credentials Table */}
      <Card className="overflow-hidden border-slate-800 bg-slate-900/40">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="border-b border-slate-800 bg-slate-950/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-3.5">Client Identity</th>
                <th className="px-5 py-3.5">Allowed Scopes</th>
                <th className="px-5 py-3.5">Whitelisted Origins</th>
                <th className="px-5 py-3.5">Rate Limit</th>
                <th className="px-5 py-3.5">Activity</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-5 py-4">
                      <Skeleton className="h-4 w-36 rounded mb-1" />
                      <Skeleton className="h-3 w-48 rounded mb-1" />
                      <Skeleton className="h-3 w-28 rounded font-mono" />
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex gap-1">
                        <Skeleton className="h-4 w-16 rounded" />
                        <Skeleton className="h-4 w-16 rounded" />
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-4 w-28 rounded" />
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-3.5 w-16 rounded mb-1" />
                      <Skeleton className="h-3 w-12 rounded" />
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-3.5 w-14 rounded mb-1" />
                      <Skeleton className="h-3 w-16 rounded" />
                    </td>
                    <td className="px-5 py-4">
                      <Skeleton className="h-5 w-14 rounded-full" />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="flex justify-end space-x-1">
                        <Skeleton className="h-7 w-7 rounded" />
                        <Skeleton className="h-7 w-7 rounded" />
                        <Skeleton className="h-7 w-7 rounded" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : filteredCredentials.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    <FontAwesomeIcon icon={faLock} className="mx-auto h-8 w-8 text-slate-600 mb-2" />
                    {credentials.length === 0 ? (
                      <>
                        <p className="text-sm font-medium text-white">No Client Credentials Created</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Click &quot;Issue Client Credentials&quot; to provision automated access for your services.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-white">No Matching Credentials</p>
                        <p className="text-xs text-slate-400 mt-1">
                          No credentials matched your search or status filter.
                        </p>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setSearch("");
                            setStatusFilter("ALL");
                            setPage(1);
                          }}
                          className="mt-3 text-xs text-indigo-400 hover:text-indigo-300"
                        >
                          Clear Filters
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedCredentials.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-800/30 transition-colors">
                    {/* Identity */}
                    <td className="px-5 py-4">
                      <div className="font-semibold text-white">{c.name}</div>
                      {c.description && (
                        <div className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                          {c.description}
                        </div>
                      )}
                      <div className="mt-1 flex items-center space-x-1.5 font-mono text-[11px] text-slate-400">
                        <span className="text-indigo-400">{c.clientId}</span>
                        <button
                          onClick={() => copyToClipboard(c.clientId, setCopiedClientId)}
                          className="hover:text-white"
                          title="Copy Client ID"
                        >
                          <FontAwesomeIcon icon={faCopy} className="h-3 w-3" />
                        </button>
                      </div>
                    </td>

                    {/* Scopes */}
                    <td className="px-5 py-4 max-w-xs">
                      <div className="flex flex-wrap gap-1">
                        {c.scopes.includes("*") ? (
                          <span className="inline-flex items-center rounded-md bg-purple-950/80 px-2 py-0.5 text-[10px] font-semibold text-purple-300 border border-purple-800">
                            ★ Full Admin Access (*)
                          </span>
                        ) : (
                          c.scopes.slice(0, 3).map((scope) => (
                            <span
                              key={scope}
                              className="inline-flex items-center rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300 border border-slate-700"
                            >
                              {scope}
                            </span>
                          ))
                        )}
                        {!c.scopes.includes("*") && c.scopes.length > 3 && (
                          <span className="inline-flex items-center rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            +{c.scopes.length - 3} more
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Whitelisted Origins */}
                    <td className="px-5 py-4">
                      {c.allowedOrigins && c.allowedOrigins.length > 0 ? (
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {c.allowedOrigins.slice(0, 2).map((origin) => (
                            <span
                              key={origin}
                              className="inline-flex items-center rounded bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300 border border-emerald-800"
                            >
                              <FontAwesomeIcon icon={faGlobe} className="mr-1 h-2.5 w-2.5" />
                              {origin}
                            </span>
                          ))}
                          {c.allowedOrigins.length > 2 && (
                            <span className="text-[10px] text-slate-400">
                              +{c.allowedOrigins.length - 2} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center rounded bg-slate-800/80 px-2 py-0.5 text-[10px] text-slate-400">
                          Any Origin (*)
                        </span>
                      )}
                    </td>

                    {/* Rate Limit */}
                    <td className="px-5 py-4 font-mono text-slate-300">
                      <div>{c.rateLimitPerMinute} rpm</div>
                      <div className="text-[10px] text-slate-500">{c.rateLimitPerHour} rph</div>
                    </td>

                    {/* Activity */}
                    <td className="px-5 py-4 text-slate-400">
                      <div className="text-slate-200 font-medium">
                        {c._count?.usageLogs ?? 0} calls
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5 flex items-center">
                        <FontAwesomeIcon icon={faClock} className="mr-1 h-2.5 w-2.5" />
                        {c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleDateString() : "Never"}
                      </div>
                    </td>

                    {/* Status */}
                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                          c.status === "ACTIVE"
                            ? "bg-emerald-950/80 text-emerald-300 border border-emerald-800"
                            : "bg-rose-950/80 text-rose-300 border border-rose-800"
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-right">
                      <div className="flex items-center justify-end space-x-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openInspector(c)}
                          className="text-xs text-indigo-400 hover:text-indigo-300 hover:bg-slate-800"
                          title="View Usage & Logs"
                        >
                          <FontAwesomeIcon icon={faWaveSquare} className="h-3.5 w-3.5 mr-1" />
                          Logs
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(c)}
                          className="text-xs text-slate-300 hover:text-white hover:bg-slate-800"
                        >
                          Edit
                        </Button>
                        {c.status === "ACTIVE" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRevokeCredential(c.id, c.name)}
                            className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/30"
                          >
                            Revoke
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Credentials Pagination */}
        {filteredCredentials.length > 0 && (
          <div className="border-t border-slate-800 px-4 py-3 bg-slate-950/40">
            <Pagination
              currentPage={page}
              totalItems={filteredCredentials.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[15, 25, 50, 100]}
              itemLabel="credentials"
            />
          </div>
        )}
      </Card>

      {/* CREATE CREDENTIAL MODAL */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Issue Programmatic Client Credentials"
        description="Generate an API client identity and secret with tailored permission scopes and origin whitelisting."
      >
        <form onSubmit={handleCreateCredential} className="space-y-4 text-xs">
          {createError && (
            <div className="rounded-lg bg-rose-950/50 p-3 text-rose-300 border border-rose-800 flex items-start space-x-2">
              <FontAwesomeIcon icon={faShieldHalved} className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{createError}</span>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-200 mb-1">
              Client Name <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Production Billing Microservice"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-200 mb-1">Description (Optional)</label>
            <input
              type="text"
              placeholder="e.g. Microservice used for issuing customer tokens and querying metrics"
              value={createDescription}
              onChange={(e) => setCreateDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Scopes Selection */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-medium text-slate-200">
                Allowed API Scopes <span className="text-rose-400">*</span>
              </label>
              <div className="space-x-2">
                <button
                  type="button"
                  onClick={() => setSelectedScopes(["*"])}
                  className="text-[11px] text-indigo-400 hover:underline"
                >
                  Full Admin (*)
                </button>
                <span className="text-slate-600">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedScopes(["services:read", "tokens:read", "analytics:read"])}
                  className="text-[11px] text-indigo-400 hover:underline"
                >
                  Read-Only Preset
                </button>
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/90 p-2.5 divide-y divide-slate-800/60">
              {AVAILABLE_SCOPES.map((scopeDef) => {
                const isChecked = selectedScopes.includes(scopeDef.scope);
                return (
                  <label
                    key={scopeDef.scope}
                    className="flex items-start space-x-2.5 py-1.5 cursor-pointer hover:bg-slate-900/60 rounded px-1.5 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleScope(scopeDef.scope)}
                      className="mt-0.5 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-0"
                    />
                    <div className="flex-1">
                      <div className="flex items-center space-x-2">
                        <span className="font-mono font-semibold text-slate-200">
                          {scopeDef.scope}
                        </span>
                        <span className="text-[10px] text-slate-400">({scopeDef.name})</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5 leading-tight">
                        {scopeDef.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* URL / Origin Whitelisting */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-slate-200 flex items-center space-x-1.5">
                <FontAwesomeIcon icon={faGlobe} className="h-3.5 w-3.5 text-indigo-400" />
                <span>Whitelisted URLs / Allowed Origins (Optional)</span>
              </label>
              <span className="text-[10px] text-slate-500">Leave blank to allow any origin</span>
            </div>
            <textarea
              rows={2}
              placeholder="e.g. https://api.mysite.com, http://localhost:3000, *.partner.org"
              value={createAllowedOrigins}
              onChange={(e) => setCreateAllowedOrigins(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none font-mono text-[11px]"
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Specify comma or newline separated domains, URLs, or wildcard hostnames. Calls with matching Origin/Referer headers will be permitted.
            </p>
          </div>

          {/* Rate Limits */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-200 mb-1">
                Limit (Requests / Min)
              </label>
              <input
                type="number"
                min={1}
                value={createRpm}
                onChange={(e) => setCreateRpm(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-200 mb-1">
                Limit (Requests / Hour)
              </label>
              <input
                type="number"
                min={1}
                value={createRph}
                onChange={(e) => setCreateRph(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSubmitting}>
              Generate Credentials
            </Button>
          </div>
        </form>
      </Modal>

      {/* SINGLE-REVEAL SECRET MODAL */}
      <Modal
        isOpen={revealModal.isOpen}
        onClose={() => setRevealModal({ isOpen: false, credential: null, clientSecret: "" })}
        title="Client Credentials Generated"
        description="Please copy and securely store your Client ID and Client Secret now."
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-lg bg-amber-950/40 border border-amber-800/80 p-3 text-amber-300 flex items-start space-x-2.5">
            <FontAwesomeIcon icon={faShieldHalved} className="h-5 w-5 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <div className="font-semibold text-amber-200">Single Reveal Secret</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-amber-300/90">
                This Client Secret will <strong>never be displayed again</strong>. If lost, you will need to revoke and generate new credentials.
              </p>
            </div>
          </div>

          {/* Client ID */}
          <div>
            <label className="block font-medium text-slate-300 mb-1">Client ID</label>
            <div className="flex items-center space-x-2">
              <input
                type="text"
                readOnly
                value={revealModal.credential?.clientId || ""}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-200"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  copyToClipboard(revealModal.credential?.clientId || "", setCopiedClientId)
                }
              >
                {copiedClientId ? <FontAwesomeIcon icon={faCheck} className="h-4 w-4 text-emerald-400" /> : <FontAwesomeIcon icon={faCopy} className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {/* Client Secret */}
          <div>
            <label className="block font-medium text-slate-300 mb-1">Client Secret</label>
            <div className="flex items-center space-x-2">
              <input
                type={showSecret ? "text" : "password"}
                readOnly
                value={revealModal.clientSecret}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-200 tracking-wide"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowSecret(!showSecret)}
                className="text-slate-400"
              >
                {showSecret ? <FontAwesomeIcon icon={faEyeSlash} className="h-4 w-4" /> : <FontAwesomeIcon icon={faEye} className="h-4 w-4" />}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => copyToClipboard(revealModal.clientSecret, setCopiedSecret)}
              >
                {copiedSecret ? <FontAwesomeIcon icon={faCheck} className="h-4 w-4 text-emerald-400" /> : <FontAwesomeIcon icon={faCopy} className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {/* cURL Usage Snippet */}
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center justify-between text-slate-400 mb-1.5">
              <span className="flex items-center font-mono text-[10px]">
                <FontAwesomeIcon icon={faTerminal} className="mr-1 h-3.5 w-3.5 text-indigo-400" />
                cURL Example
              </span>
              <button
                onClick={() => {
                  const cmd = `curl -X GET "https://api.platform.local/api/v1/services" \\\n  -H "X-Client-Id: ${revealModal.credential?.clientId}" \\\n  -H "X-Client-Secret: ${revealModal.clientSecret}"`;
                  copyToClipboard(cmd, setCopiedCurl);
                }}
                className="text-[10px] text-indigo-400 hover:underline flex items-center"
              >
                {copiedCurl ? "Copied!" : "Copy Command"}
              </button>
            </div>
            <pre className="overflow-x-auto text-[11px] font-mono text-indigo-300">
{`curl -X GET "https://api.platform.local/api/v1/services" \\
  -H "X-Client-Id: ${revealModal.credential?.clientId}" \\
  -H "X-Client-Secret: ${revealModal.clientSecret}"`}
            </pre>
          </div>

          <div className="flex justify-end pt-2">
            <Button
              variant="primary"
              onClick={() => setRevealModal({ isOpen: false, credential: null, clientSecret: "" })}
            >
              I Have Saved My Secret
            </Button>
          </div>
        </div>
      </Modal>

      {/* CREDENTIAL LOGS & INSPECTOR MODAL */}
      <Modal
        isOpen={inspectModal.isOpen}
        onClose={() => setInspectModal({ isOpen: false, credential: null, logs: [], loadingLogs: false })}
        title={`Invocation Logs: ${inspectModal.credential?.name || ""}`}
        description="Real-time audit log of programmatic API requests made with this client credential."
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-3 gap-2 p-3 bg-slate-950 rounded-lg border border-slate-800">
            <div>
              <div className="text-[10px] text-slate-400">Client ID</div>
              <div className="font-mono text-slate-200 mt-0.5 truncate">
                {inspectModal.credential?.clientId}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Total Invocations</div>
              <div className="font-bold text-white mt-0.5">
                {inspectModal.credential?._count?.usageLogs ?? inspectModal.logs.length}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Rate Limit Policy</div>
              <div className="font-mono text-indigo-400 mt-0.5">
                {inspectModal.credential?.rateLimitPerMinute} rpm
              </div>
            </div>
          </div>

          {/* Log search & count bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <SearchInput
              value={logSearch}
              onChange={(val) => {
                setLogSearch(val);
                setLogPage(1);
              }}
              placeholder="Search logs by path, method, status, origin, IP..."
              className="flex-1"
            />
          </div>

          <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950">
            {inspectModal.loadingLogs ? (
              <div className="p-8 text-center text-slate-400">
                <FontAwesomeIcon icon={faRotate} className="mx-auto h-5 w-5 animate-spin text-indigo-400 mb-1.5" />
                Fetching usage logs...
              </div>
            ) : filteredLogs.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                {inspectModal.logs.length === 0
                  ? "No recorded API calls for this credential yet."
                  : "No logs matched your search filter."}
              </div>
            ) : (
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-slate-800 bg-slate-900/90 text-slate-400 font-semibold sticky top-0 z-10 backdrop-blur-sm">
                  <tr>
                    <th className="px-3 py-2">Timestamp</th>
                    <th className="px-3 py-2">Method & Path</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Caller Origin</th>
                    <th className="px-3 py-2 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40 text-slate-300">
                  {paginatedLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-900/40">
                      <td className="px-3 py-2 text-slate-400 font-mono whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-200">
                        <span className="text-indigo-400 font-bold mr-1.5">{log.method}</span>
                        {log.endpoint}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono ${
                            log.statusCode === 200
                              ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                              : log.statusCode === 429
                              ? "bg-amber-950 text-amber-400 border border-amber-800"
                              : "bg-rose-950 text-rose-400 border border-rose-800"
                          }`}
                        >
                          {log.statusCode}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px] text-slate-400 truncate max-w-xs">
                        {log.origin || log.referer || log.ipAddress || "Direct"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-400">
                        {log.latencyMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {filteredLogs.length > 0 && (
            <Pagination
              currentPage={logPage}
              totalItems={filteredLogs.length}
              pageSize={logPageSize}
              onPageChange={setLogPage}
              onPageSizeChange={setLogPageSize}
              pageSizeOptions={[10, 15, 25, 50]}
              itemLabel="logs"
              className="py-1 px-0"
            />
          )}

          <div className="flex justify-end pt-2">
            <Button
              variant="secondary"
              onClick={() => setInspectModal({ isOpen: false, credential: null, logs: [], loadingLogs: false })}
            >
              Close Inspector
            </Button>
          </div>
        </div>
      </Modal>

      {/* EDIT MODAL */}
      <Modal
        isOpen={editModal.isOpen}
        onClose={() => setEditModal((prev) => ({ ...prev, isOpen: false }))}
        title="Edit Client Credential Policy"
        description="Update allowed API scopes, URL whitelist, and active status."
      >
        <form onSubmit={handleUpdateCredential} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-200 mb-1">Client Name</label>
            <input
              type="text"
              required
              value={editModal.name}
              onChange={(e) => setEditModal({ ...editModal, name: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-200 mb-1">Description</label>
            <input
              type="text"
              value={editModal.description}
              onChange={(e) => setEditModal({ ...editModal, description: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {/* Edit Scopes */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-medium text-slate-200">Scopes</label>
              <button
                type="button"
                onClick={() => setEditModal((prev) => ({ ...prev, scopes: ["*"] }))}
                className="text-[11px] text-indigo-400 hover:underline"
              >
                Set Full Admin (*)
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-2 space-y-1">
              {AVAILABLE_SCOPES.map((scopeDef) => (
                <label
                  key={scopeDef.scope}
                  className="flex items-center space-x-2 py-1 px-1.5 hover:bg-slate-900 rounded cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={editModal.scopes.includes(scopeDef.scope)}
                    onChange={() => toggleEditScope(scopeDef.scope)}
                    className="rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-0"
                  />
                  <span className="font-mono text-slate-300">{scopeDef.scope}</span>
                  <span className="text-[10px] text-slate-500">({scopeDef.name})</span>
                </label>
              ))}
            </div>
          </div>

          {/* Edit Allowed Origins */}
          <div>
            <label className="block font-medium text-slate-200 mb-1">
              Allowed Origins (Comma separated)
            </label>
            <input
              type="text"
              value={editModal.allowedOrigins}
              onChange={(e) => setEditModal({ ...editModal, allowedOrigins: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-200 text-[11px]"
              placeholder="e.g. https://api.mysite.com, *.partner.org"
            />
          </div>

          {/* Status */}
          <div>
            <label className="block font-medium text-slate-200 mb-1">Credential Status</label>
            <select
              value={editModal.status}
              onChange={(e) =>
                setEditModal({ ...editModal, status: e.target.value as "ACTIVE" | "REVOKED" })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="REVOKED">REVOKED</option>
            </select>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEditModal((prev) => ({ ...prev, isOpen: false }))}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isSubmitting}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
