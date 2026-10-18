"use client";

import { useEffect, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPlus, faKey, faShieldHalved, faListCheck } from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { TokenTable, TokenItem } from "@/components/tokens/TokenTable";
import { CreateTokenModal } from "@/components/tokens/CreateTokenModal";
import { EditTokenModal } from "@/components/tokens/EditTokenModal";
import { ConnectServiceModal } from "@/components/tokens/ConnectServiceModal";
import { TokenRevealDialog } from "@/components/tokens/TokenRevealDialog";
import { TokenLogsModal } from "@/components/tokens/TokenLogsModal";
import { SkeletonTable } from "@/components/ui/Skeleton";

export default function TokensPage() {
  const [user, setUser] = useState<any>(null);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingToken, setEditingToken] = useState<TokenItem | null>(null);
  const [connectingToken, setConnectingToken] = useState<TokenItem | null>(null);
  const [viewingLogsToken, setViewingLogsToken] = useState<TokenItem | null>(null);
  const [isGlobalLogsOpen, setIsGlobalLogsOpen] = useState(false);
  const [revealData, setRevealData] = useState<{
    tokenName: string;
    rawSecret: string;
    serviceSlug: string;
  } | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [resAuth, resTokens, resServices, resEntitlements] = await Promise.all([
        fetch("/api/v1/auth/me").then((r) => r.json()),
        fetch("/api/v1/tokens").then((r) => r.json()),
        fetch("/api/v1/services").then((r) => r.json()),
        fetch("/api/v1/entitlements").then((r) => r.json()),
      ]);

      if (resAuth.user) setUser(resAuth.user);
      const userRole = resAuth.user?.role;
      setIsAdmin(userRole === "ADMIN");

      if (resTokens.tokens) setTokens(resTokens.tokens);

      if (userRole === "ADMIN") {
        if (resServices.services) setServices(resServices.services);
      } else {
        // User only gets entitled services
        const userEntitledServices = (resEntitlements.entitlements || [])
          .map((e: any) => e.service)
          .filter(Boolean);
        setServices(userEntitledServices);
      }
    } catch (err) {
      console.error("Failed to load tokens data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRevokeToken = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to revoke API token "${name}"? Any downstream services using it will be rejected.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/tokens/${id}`, { method: "DELETE" });
      if (res.ok) {
        await loadData();
      }
    } catch (err) {
      console.error("Failed to revoke token:", err);
    }
  };

  const handleTokenCreated = (token: any, rawSecret: string, serviceSlug: string) => {
    setRevealData({
      tokenName: token.name,
      rawSecret,
      serviceSlug,
    });
    loadData();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">API Token Management</h1>
          <p className="text-sm text-slate-400">
            Create, manage, and revoke high-security API tokens for your entitled services.
          </p>
        </div>
        <div className="flex items-center space-x-2">
          <Button
            variant="outline"
            onClick={() => setIsGlobalLogsOpen(true)}
            className="flex items-center space-x-2 text-slate-300 border-slate-700 hover:text-white"
          >
            <FontAwesomeIcon icon={faListCheck} className="h-4 w-4 text-indigo-400" />
            <span>View Token Logs</span>
          </Button>
          <Button
            onClick={() => setIsCreateOpen(true)}
            disabled={services.length === 0}
            className="flex items-center space-x-2"
          >
            <FontAwesomeIcon icon={faPlus} className="h-4 w-4" />
            <span>Generate API Token</span>
          </Button>
        </div>
      </div>

      {services.length === 0 && !loading && (
        <div className="flex items-center space-x-3 rounded-xl bg-amber-950/40 border border-amber-900/60 p-4 text-xs text-amber-200">
          <FontAwesomeIcon icon={faShieldHalved} className="h-5 w-5 text-amber-400 shrink-0" />
          <div>
            <span className="font-semibold text-amber-300">No Service Entitlements Found</span>
            <p className="mt-0.5 text-amber-200/90">
              You currently do not have access to generate tokens for any services. Please request
              an entitlement from the administrator.
            </p>
          </div>
        </div>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="p-6 pb-2 border-b border-slate-800">
          <CardHeader className="mb-0">
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faKey} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Issued API Tokens</CardTitle>
            </div>
            <CardDescription>
              {tokens.length} token{tokens.length === 1 ? "" : "s"} provisioned
            </CardDescription>
          </CardHeader>
        </div>

        {loading ? (
          <div className="p-4">
            <SkeletonTable rows={5} cols={5} />
          </div>
        ) : (
          <TokenTable
            tokens={tokens}
            onRevoke={handleRevokeToken}
            onEdit={(token) => setEditingToken(token)}
            onConnect={(token) => setConnectingToken(token)}
            onViewLogs={(token) => setViewingLogsToken(token)}
            isAdmin={isAdmin}
          />
        )}
      </Card>

      {/* TOKEN LOGS MODAL (FILTERED TO TOKEN) */}
      <TokenLogsModal
        isOpen={!!viewingLogsToken}
        onClose={() => setViewingLogsToken(null)}
        tokens={tokens}
        services={services}
        initialTokenId={viewingLogsToken?.id}
        title={`Request & Error Logs: ${viewingLogsToken?.name || ""}`}
        description={`Live and historical usage logs, rate limiting status, and error telemetry for ${viewingLogsToken?.name || "this token"}.`}
        onEditToken={(token) => {
          setViewingLogsToken(null);
          setEditingToken(token);
        }}
      />

      {/* GLOBAL TOKEN LOGS MODAL */}
      <TokenLogsModal
        isOpen={isGlobalLogsOpen}
        onClose={() => setIsGlobalLogsOpen(false)}
        tokens={tokens}
        services={services}
        title="API Token Error & Request Logs"
        description="Filter and analyze request failures, error codes, and caller telemetry across all your API tokens."
        onEditToken={(token) => {
          setIsGlobalLogsOpen(false);
          setEditingToken(token);
        }}
      />

      {/* CREATE TOKEN MODAL */}
      <CreateTokenModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        services={services.map((s) => {
          const sTokens = tokens.filter((t) => t.serviceId === s.id && t.status === "ACTIVE");
          return {
            ...s,
            activeTokensCount: sTokens.length,
            maxTokensPerUser: s.maxTokensPerUser || user?.tier?.maxTokensPerUser || 5,
          };
        })}
        onTokenCreated={handleTokenCreated}
      />

      {/* EDIT TOKEN MODAL */}
      <EditTokenModal
        isOpen={!!editingToken}
        onClose={() => setEditingToken(null)}
        token={editingToken}
        services={services}
        onTokenUpdated={() => {
          setEditingToken(null);
          loadData();
        }}
      />

      {/* CONNECT A SERVICE (domain-signed callers) */}
      <ConnectServiceModal
        isOpen={!!connectingToken}
        onClose={() => setConnectingToken(null)}
        token={connectingToken}
        onTokenUpdated={(allowedOrigins) =>
          setTokens((prev) => prev.map((t) => (t.id === connectingToken?.id ? { ...t, allowedOrigins } : t)))
        }
      />

      {/* SINGLE-REVEAL DIALOG */}
      {revealData && (
        <TokenRevealDialog
          isOpen={true}
          onClose={() => setRevealData(null)}
          tokenName={revealData.tokenName}
          rawSecret={revealData.rawSecret}
          serviceSlug={revealData.serviceSlug}
        />
      )}
    </div>
  );
}
