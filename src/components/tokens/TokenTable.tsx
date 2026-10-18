"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faKey,
  faTrashCan,
  faCircleCheck,
  faCircleXmark,
  faClock,
  faCopy,
  faCheck,
  faGlobe,
  faFilter,
  faPenToSquare,
  faPlug,
  faListCheck,
} from "@fortawesome/free-solid-svg-icons";
import { useState } from "react";
import { Button } from "../ui/Button";
import { Pagination, SearchInput } from "../ui/Pagination";

export interface TokenItem {
  id: string;
  name: string;
  keyPrefix: string;
  serviceId: string;
  allowedOrigins?: string[];
  service?: {
    id: string;
    name: string;
    slug: string;
  };
  /** Other services this same token also covers. */
  additionalServices?: { serviceId: string; service?: { id: string; name: string; slug: string } }[];
  user?: {
    id: string;
    email: string;
    name: string | null;
  };
  status: "ACTIVE" | "REVOKED" | "EXPIRED";
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

interface TokenTableProps {
  tokens: TokenItem[];
  onRevoke: (id: string, name: string) => void;
  onEdit?: (token: TokenItem) => void;
  onConnect?: (token: TokenItem) => void;
  onViewLogs?: (token: TokenItem) => void;
  isAdmin?: boolean;
}

export function TokenTable({ tokens, onRevoke, onEdit, onConnect, onViewLogs, isAdmin = false }: TokenTableProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const handleCopyPrefix = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (tokens.length === 0) {
    return (
      <div className="py-12 text-center">
        <FontAwesomeIcon icon={faKey} className="mx-auto h-12 w-12 text-slate-600 mb-3" />
        <h4 className="text-base font-medium text-white">No API Tokens Found</h4>
        <p className="mt-1 text-xs text-slate-400">
          Create a new API token above to integrate with your client applications.
        </p>
      </div>
    );
  }

  // Filter tokens
  const filteredTokens = tokens.filter((token) => {
    const q = search.toLowerCase().trim();
    const matchesSearch =
      !q ||
      token.name.toLowerCase().includes(q) ||
      token.keyPrefix.toLowerCase().includes(q) ||
      (token.service?.name && token.service.name.toLowerCase().includes(q)) ||
      (token.service?.slug && token.service.slug.toLowerCase().includes(q)) ||
      (token.user?.email && token.user.email.toLowerCase().includes(q)) ||
      (token.user?.name && token.user.name.toLowerCase().includes(q)) ||
      (token.allowedOrigins && token.allowedOrigins.some((o) => o.toLowerCase().includes(q)));

    const matchesStatus =
      statusFilter === "ALL" || token.status === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const paginatedTokens = filteredTokens.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  return (
    <div className="space-y-0">
      {/* Search and Filter Controls */}
      <div className="p-4 border-b border-slate-800 bg-slate-900/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <SearchInput
            value={search}
            onChange={(val) => {
              setSearch(val);
              setPage(1);
            }}
            placeholder="Search by token name, key prefix, or service..."
            className="w-full"
          />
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
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400 font-semibold uppercase tracking-wider">
            <tr>
              <th className="py-3 px-4">Token Name & Prefix</th>
              <th className="py-3 px-4">Target Service</th>
              {isAdmin && <th className="py-3 px-4">Owner</th>}
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Last Used</th>
              <th className="py-3 px-4">Created</th>
              <th className="py-3 px-4">Expires</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 text-slate-200">
            {filteredTokens.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 8 : 7} className="py-12 text-center text-slate-400">
                  <FontAwesomeIcon icon={faKey} className="mx-auto h-8 w-8 text-slate-600 mb-2" />
                  <p className="text-sm font-medium text-white">No Matching Tokens</p>
                  <p className="text-xs text-slate-400 mt-1">
                    No API tokens matched your search query or filter.
                  </p>
                  {(search || statusFilter !== "ALL") && (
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
                  )}
                </td>
              </tr>
            ) : (
              paginatedTokens.map((token) => (
                <tr key={token.id} className="hover:bg-slate-900/50 transition-colors">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-white">{token.name}</div>
                    <div className="flex items-center space-x-1.5 mt-0.5">
                      <code className="text-[11px] text-slate-400 font-mono bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">
                        {token.keyPrefix}
                      </code>
                      <button
                        onClick={() => handleCopyPrefix(token.id, token.keyPrefix)}
                        className="text-slate-500 hover:text-slate-300 transition-colors"
                        title="Copy prefix"
                      >
                        {copiedId === token.id ? (
                          <FontAwesomeIcon icon={faCheck} className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <FontAwesomeIcon icon={faCopy} className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                    {token.allowedOrigins && token.allowedOrigins.length > 0 && (
                      <div className="mt-1 flex items-center space-x-1 text-[10px] text-purple-400">
                        <FontAwesomeIcon icon={faGlobe} className="h-3 w-3" />
                        <span>Allowed callers: {token.allowedOrigins.join(", ")}</span>
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-medium text-slate-300">
                      {token.service?.name || "Service"}
                    </span>
                    <span className="block text-[10px] text-indigo-400 font-mono">
                      {token.service?.slug}
                    </span>
                    {token.additionalServices && token.additionalServices.length > 0 && (
                      <span
                        className="mt-1 block text-[10px] text-cyan-400 font-mono"
                        title="This token also covers these services"
                      >
                        + {token.additionalServices.map((a) => a.service?.slug ?? a.serviceId).join(", ")}
                      </span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="py-3.5 px-4">
                      <div className="text-slate-300">{token.user?.name || token.user?.email || "User"}</div>
                      <div className="text-[10px] text-slate-500">{token.user?.email}</div>
                    </td>
                  )}
                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        token.status === "ACTIVE"
                          ? "bg-emerald-950/80 text-emerald-400 border border-emerald-800"
                          : "bg-rose-950/80 text-rose-400 border border-rose-800"
                      }`}
                    >
                      {token.status === "ACTIVE" ? (
                        <>
                          <FontAwesomeIcon icon={faCircleCheck} className="h-3 w-3" />
                          <span>Active</span>
                        </>
                      ) : (
                        <>
                          <FontAwesomeIcon icon={faCircleXmark} className="h-3 w-3" />
                          <span>Revoked</span>
                        </>
                      )}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-slate-400">
                    {token.lastUsedAt ? (
                      <div className="flex items-center space-x-1 text-slate-300">
                        <FontAwesomeIcon icon={faClock} className="h-3 w-3 text-slate-500" />
                        <span>{new Date(token.lastUsedAt).toLocaleDateString()}</span>
                      </div>
                    ) : (
                      <span className="text-slate-600 italic">Never used</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-slate-400">
                    {new Date(token.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-3.5 px-4">
                    {token.expiresAt ? (
                      (() => {
                        const ms = new Date(token.expiresAt).getTime() - Date.now();
                        const cls =
                          ms <= 0 ? "text-rose-400" : ms < 7 * 24 * 60 * 60 * 1000 ? "text-amber-400" : "text-slate-300";
                        return (
                          <span className={cls} title={new Date(token.expiresAt).toLocaleString()}>
                            {ms <= 0 ? "Expired " : ""}
                            {new Date(token.expiresAt).toLocaleDateString()}
                          </span>
                        );
                      })()
                    ) : (
                      <span className="text-slate-600 italic">Never</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="flex items-center justify-end space-x-1">
                      {onViewLogs && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onViewLogs(token)}
                          className="text-slate-400 hover:text-cyan-400 text-xs px-2 py-1"
                          title="View Token Logs & Diagnostics"
                        >
                          <FontAwesomeIcon icon={faListCheck} className="h-3.5 w-3.5 mr-1" />
                          Logs
                        </Button>
                      )}
                      {token.status === "ACTIVE" && (
                        <>
                          {onConnect && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onConnect(token)}
                              className="text-slate-400 hover:text-emerald-400 text-xs px-2 py-1"
                            >
                              <FontAwesomeIcon icon={faPlug} className="h-3.5 w-3.5 mr-1" />
                              Connect
                            </Button>
                          )}
                          {onEdit && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => onEdit(token)}
                              className="text-slate-400 hover:text-indigo-400 text-xs px-2 py-1"
                            >
                              <FontAwesomeIcon icon={faPenToSquare} className="h-3.5 w-3.5 mr-1" />
                              Edit
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onRevoke(token.id, token.name)}
                            className="text-slate-400 hover:text-rose-400 text-xs px-2 py-1"
                          >
                            <FontAwesomeIcon icon={faTrashCan} className="h-3.5 w-3.5 mr-1" />
                            Revoke
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      {filteredTokens.length > 0 && (
        <div className="border-t border-slate-800 px-4 py-3 bg-slate-950/40">
          <Pagination
            currentPage={page}
            totalItems={filteredTokens.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[15, 25, 50, 100]}
            itemLabel="tokens"
          />
        </div>
      )}
    </div>
  );
}
