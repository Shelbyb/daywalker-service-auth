"use client";

import { useEffect, useState, useMemo } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faUsers,
  faShield,
  faKey,
  faPlus,
  faTrashCan,
  faPaperPlane,
  faCheck,
  faGear,
  faWandMagicSparkles,
  faUserCheck,
  faEnvelopeCircleCheck,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { Pagination, SearchInput } from "@/components/ui/Pagination";

interface TierItem {
  id: string;
  name: string;
  slug: string;
  price: number;
  billingFrequency: string;
}

interface UserItem {
  id: string;
  email: string;
  name: string | null;
  role: "ADMIN" | "USER";
  tierId?: string | null;
  tier?: TierItem | null;
  emailVerifiedAt?: string | null;
  createdAt?: string;
  _count?: {
    entitlements?: number;
    apiTokens?: number;
  };
}

interface ServiceItem {
  id: string;
  name: string;
  slug: string;
}

interface EntitlementItem {
  id: string;
  userId: string;
  serviceId: string;
  service?: ServiceItem;
  user?: UserItem;
  grantedAt: string;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [tiers, setTiers] = useState<TierItem[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & pagination state for Users table
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | "ADMIN" | "USER">("ALL");
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(15);

  // Search & pagination state for Entitlements table
  const [entitlementSearch, setEntitlementSearch] = useState("");
  const [entitlementPage, setEntitlementPage] = useState(1);
  const [entitlementPageSize, setEntitlementPageSize] = useState(15);

  // Modals state
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserItem | null>(null);
  const [inspectUser, setInspectUser] = useState<UserItem | null>(null);
  const [inspectDetails, setInspectDetails] = useState<{
    user: UserItem;
    entitlements: EntitlementItem[];
    tokens: any[];
  } | null>(null);
  const [loadingInspect, setLoadingInspect] = useState(false);
  const [inspectGrantServiceId, setInspectGrantServiceId] = useState("");
  const [inspectActionLoading, setInspectActionLoading] = useState(false);

  // Create User form state
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"ADMIN" | "USER">("USER");
  const [newTierId, setNewTierId] = useState("");

  // Edit User form state
  const [editRole, setEditRole] = useState<"ADMIN" | "USER">("USER");
  const [editTierId, setEditTierId] = useState("");

  // Grant form state
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [isGranting, setIsGranting] = useState(false);
  const [grantSuccess, setGrantSuccess] = useState(false);

  // Webhook tester state
  const [webhookEmail, setWebhookEmail] = useState("");
  const [webhookServiceSlug, setWebhookServiceSlug] = useState("");
  const [webhookAction, setWebhookAction] = useState<"grant" | "revoke">("grant");
  const [webhookResult, setWebhookResult] = useState<string | null>(null);
  const [isSendingWebhook, setIsSendingWebhook] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [sendInvite, setSendInvite] = useState(true);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [resUsers, resServices, resTiers, resEntitlements] = await Promise.all([
        fetch("/api/v1/admin/users").then((r) => r.json()),
        fetch("/api/v1/services").then((r) => r.json()),
        fetch("/api/v1/tiers").then((r) => r.json()),
        fetch("/api/v1/entitlements").then((r) => r.json()),
      ]);

      if (resUsers.users) setUsers(resUsers.users);
      if (resServices.services) setServices(resServices.services);
      if (resTiers.tiers) {
        setTiers(resTiers.tiers);
        if (!newTierId && resTiers.tiers.length > 0) {
          const def = resTiers.tiers.find((t: any) => t.isDefault) || resTiers.tiers[0];
          setNewTierId(def.id);
        }
      }
      if (resEntitlements.entitlements) setEntitlements(resEntitlements.entitlements);

      if (resUsers.users?.length > 0 && !selectedUserId) setSelectedUserId(resUsers.users[0].id);
      if (resServices.services?.length > 0 && !selectedServiceId)
        setSelectedServiceId(resServices.services[0].id);
      if (resServices.services?.length > 0 && !webhookServiceSlug)
        setWebhookServiceSlug(resServices.services[0].slug);
    } catch (err) {
      console.error("Failed to load user access data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenCreateUser = () => {
    setNewEmail("");
    setNewName("");
    setNewPassword("");
    setSendInvite(true);
    setNewRole("USER");
    const def = tiers.find((t) => (t as any).isDefault) || tiers[0];
    setNewTierId(def?.id || "");
    setErrorMsg("");
    setIsCreateUserOpen(true);
  };

  const handleOpenEditUser = (user: UserItem) => {
    setEditingUser(user);
    setEditRole(user.role);
    setEditTierId(user.tierId || (tiers[0]?.id || ""));
    setErrorMsg("");
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/v1/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newEmail,
          name: newName,
          sendInvite,
          ...(sendInvite ? {} : { password: newPassword }),
          role: newRole,
          tierId: newTierId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to create user");
      }

      setIsCreateUserOpen(false);
      setNotice({
        tone: sendInvite && !data.inviteSent ? "error" : "success",
        text: data.message || "User created",
      });
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const res = await fetch(`/api/v1/admin/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: editRole,
          tierId: editTierId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to update user");
      }

      setEditingUser(null);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendResetLink = async (user: UserItem) => {
    if (!confirm(`Email a password set/reset link to '${user.email}'?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "reset" }),
      });
      const data = await res.json();
      setNotice({ tone: res.ok ? "success" : "error", text: data.message || "Request failed" });
    } catch (err: any) {
      setNotice({ tone: "error", text: err.message });
    }
  };

  const handleVerificationAction = async (user: UserItem, action: "resend_verification" | "mark_verified") => {
    const prompt =
      action === "mark_verified"
        ? `Mark '${user.email}' as verified without them clicking the link?`
        : `Email a new verification link to '${user.email}'?`;
    if (!confirm(prompt)) return;
    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      setNotice({ tone: res.ok ? "success" : "error", text: data.message || "Request failed" });
      if (res.ok && action === "mark_verified") await loadData();
    } catch (err: any) {
      setNotice({ tone: "error", text: err.message });
    }
  };

  const handleDeleteUser = async (user: UserItem) => {
    if (!confirm(`Are you sure you want to delete user '${user.email}'?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        alert(data.message || "Failed to delete user");
        return;
      }
      await loadData();
    } catch (err) {
      console.error("Delete user error:", err);
    }
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !selectedServiceId) return;

    setIsGranting(true);
    setGrantSuccess(false);

    try {
      const res = await fetch("/api/v1/entitlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: selectedUserId, serviceId: selectedServiceId }),
      });

      if (res.ok) {
        setGrantSuccess(true);
        setTimeout(() => setGrantSuccess(false), 3000);
        await loadData();
      }
    } catch (err) {
      console.error("Grant failed:", err);
    } finally {
      setIsGranting(false);
    }
  };

  const handleRevoke = async (userId: string, serviceId: string) => {
    try {
      const res = await fetch(
        `/api/v1/entitlements?userId=${encodeURIComponent(userId)}&serviceId=${encodeURIComponent(
          serviceId
        )}`,
        { method: "DELETE" }
      );

      if (res.ok) {
        await loadData();
      }
    } catch (err) {
      console.error("Revoke failed:", err);
    }
  };

  const handleSendWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookEmail || !webhookServiceSlug) return;

    setIsSendingWebhook(true);
    setWebhookResult(null);

    try {
      const res = await fetch("/api/v1/webhooks/provision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: webhookEmail,
          serviceSlug: webhookServiceSlug,
          action: webhookAction,
        }),
      });

      const data = await res.json();
      setWebhookResult(
        res.ok
          ? `✓ 200 OK: ${data.message}`
          : `✗ Error (${res.status}): ${data.message || data.error}`
      );
      if (res.ok) {
        await loadData();
      }
    } catch (err: any) {
      setWebhookResult(`✗ Failed: ${err.message}`);
    } finally {
      setIsSendingWebhook(false);
    }
  };

  const handleOpenInspectUser = async (user: UserItem) => {
    setInspectUser(user);
    setLoadingInspect(true);
    setInspectDetails(null);
    const defService = services[0]?.id || "";
    setInspectGrantServiceId(defService);

    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}/details`);
      const data = await res.json();
      if (res.ok) {
        setInspectDetails(data);
      }
    } catch (err) {
      console.error("Failed to load user access details:", err);
    } finally {
      setLoadingInspect(false);
    }
  };

  const handleInspectRevokeService = async (serviceId: string) => {
    if (!inspectUser) return;
    setInspectActionLoading(true);
    try {
      const res = await fetch(
        `/api/v1/entitlements?userId=${encodeURIComponent(inspectUser.id)}&serviceId=${encodeURIComponent(
          serviceId
        )}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        await handleOpenInspectUser(inspectUser);
        await loadData();
      }
    } catch (err) {
      console.error("Inspect revoke service error:", err);
    } finally {
      setInspectActionLoading(false);
    }
  };

  const handleInspectGrantService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectUser || !inspectGrantServiceId) return;
    setInspectActionLoading(true);
    try {
      const res = await fetch("/api/v1/entitlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: inspectUser.id, serviceId: inspectGrantServiceId }),
      });
      if (res.ok) {
        await handleOpenInspectUser(inspectUser);
        await loadData();
      }
    } catch (err) {
      console.error("Inspect grant service error:", err);
    } finally {
      setInspectActionLoading(false);
    }
  };

  const handleInspectRevokeToken = async (tokenId: string) => {
    if (!inspectUser) return;
    if (!confirm("Are you sure you want to revoke this API key? This action is immediate.")) return;
    setInspectActionLoading(true);
    try {
      const res = await fetch(`/api/v1/tokens/${tokenId}`, { method: "DELETE" });
      if (res.ok) {
        await handleOpenInspectUser(inspectUser);
        await loadData();
      }
    } catch (err) {
      console.error("Inspect revoke token error:", err);
    } finally {
      setInspectActionLoading(false);
    }
  };

  // Filtered and paginated Users
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchesRole = roleFilter === "ALL" || u.role === roleFilter;
      if (!matchesRole) return false;
      if (!userSearch.trim()) return true;
      const q = userSearch.toLowerCase();
      return (
        u.email.toLowerCase().includes(q) ||
        (u.name && u.name.toLowerCase().includes(q)) ||
        (u.tier && u.tier.name.toLowerCase().includes(q)) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, userSearch]);

  const paginatedUsers = useMemo(() => {
    const start = (userPage - 1) * userPageSize;
    return filteredUsers.slice(start, start + userPageSize);
  }, [filteredUsers, userPage, userPageSize]);

  // Filtered and paginated Entitlements
  const filteredEntitlements = useMemo(() => {
    if (!entitlementSearch.trim()) return entitlements;
    const q = entitlementSearch.toLowerCase();
    return entitlements.filter(
      (e) =>
        e.user?.email.toLowerCase().includes(q) ||
        (e.user?.name && e.user.name.toLowerCase().includes(q)) ||
        e.service?.name.toLowerCase().includes(q) ||
        e.service?.slug.toLowerCase().includes(q)
    );
  }, [entitlements, entitlementSearch]);

  const paginatedEntitlements = useMemo(() => {
    const start = (entitlementPage - 1) * entitlementPageSize;
    return filteredEntitlements.slice(start, start + entitlementPageSize);
  }, [filteredEntitlements, entitlementPage, entitlementPageSize]);

  return (
    <div className="space-y-8">
      {/* HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            User Accounts & Entitlements
          </h1>
          <p className="text-sm text-slate-400">
            Create users with custom roles (Admin / User), assign billing tiers, and manage service permissions.
          </p>
        </div>
        <Button onClick={handleOpenCreateUser} className="flex items-center space-x-2">
          <FontAwesomeIcon icon={faPlus} className="h-4 w-4" />
          <span>Create New User</span>
        </Button>
      </div>

      {notice && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-xs ${
            notice.tone === "error"
              ? "border-rose-800 bg-rose-950/80 text-rose-300"
              : "border-emerald-800 bg-emerald-950/80 text-emerald-300"
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100" aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {/* ALL USERS DIRECTORY */}
      <Card className="p-0 overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <CardHeader className="mb-0">
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faUsers} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Registered Users ({users.length})</CardTitle>
            </div>
            <CardDescription>
              View and manage system users, their assigned platform roles, and active billing tiers.
            </CardDescription>
          </CardHeader>

          {/* Search & Role Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
            <div className="w-full sm:w-64">
              <SearchInput
                value={userSearch}
                onChange={(val) => {
                  setUserSearch(val);
                  setUserPage(1);
                }}
                placeholder="Search users..."
              />
            </div>
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs shrink-0">
              {(["ALL", "ADMIN", "USER"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => {
                    setRoleFilter(r);
                    setUserPage(1);
                  }}
                  className={`rounded px-2.5 py-1 font-semibold uppercase tracking-wider transition-colors ${
                    roleFilter === r
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-4">
            <SkeletonTable rows={5} cols={6} />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-sm">
            No users matched your search criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-6 py-3.5 font-semibold">User</th>
                  <th className="px-6 py-3.5 font-semibold">Role</th>
                  <th className="px-6 py-3.5 font-semibold">Billing Tier</th>
                  <th className="px-6 py-3.5 font-semibold text-center">Entitlements</th>
                  <th className="px-6 py-3.5 font-semibold text-center">Active Keys</th>
                  <th className="px-6 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedUsers.map((u) => {
                  const userEntitlementsCount = entitlements.filter((e) => e.userId === u.id).length;
                  const activeTokensCount = u._count?.apiTokens || 0;

                  return (
                    <tr key={u.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-6 py-3.5">
                        <div className="font-medium text-white flex items-center gap-1.5">
                          <span>{u.name || "—"}</span>
                          {!u.emailVerifiedAt && (
                            <span
                              className="rounded-full border border-amber-800 bg-amber-950/80 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300"
                              title="This user hasn't verified their email address and can't sign in yet"
                            >
                              Unverified
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">{u.email}</div>
                      </td>
                      <td className="px-6 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                            u.role === "ADMIN"
                              ? "bg-purple-950/80 text-purple-300 border border-purple-800"
                              : "bg-blue-950/80 text-blue-300 border border-blue-800"
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-6 py-3.5">
                        <span className="inline-flex items-center space-x-1 rounded bg-indigo-950/60 border border-indigo-800/80 px-2 py-0.5 text-[10px] font-medium text-indigo-300">
                          <FontAwesomeIcon icon={faWandMagicSparkles} className="h-3 w-3 mr-1" />
                          <span>{u.tier?.name || "Free Tier"}</span>
                        </span>
                      </td>
                      <td className="px-6 py-3.5 text-center font-semibold text-slate-300">
                        {userEntitlementsCount}
                      </td>
                      <td className="px-6 py-3.5 text-center font-semibold text-slate-300">
                        {activeTokensCount}
                      </td>
                      <td className="px-6 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleOpenInspectUser(u)}
                          className="text-xs text-indigo-300 hover:text-white"
                          title="Manage user service entitlements and active API keys"
                        >
                          <FontAwesomeIcon icon={faKey} className="mr-1 h-3.5 w-3.5" />
                          Inspect Access
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenEditUser(u)}
                          className="text-xs text-slate-300 hover:text-white"
                        >
                          <FontAwesomeIcon icon={faGear} className="mr-1 h-3.5 w-3.5" />
                          Role/Tier
                        </Button>
                        {!u.emailVerifiedAt && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleVerificationAction(u, "resend_verification")}
                              className="text-xs text-amber-300 hover:text-amber-200"
                              title="Resend the email verification link"
                            >
                              Resend verification
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleVerificationAction(u, "mark_verified")}
                              className="text-xs text-emerald-400 hover:text-emerald-300"
                              title="Mark this email as verified"
                            >
                              <FontAwesomeIcon icon={faEnvelopeCircleCheck} className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSendResetLink(u)}
                          className="text-xs text-slate-300 hover:text-white"
                          title="Email a password set/reset link"
                        >
                          <FontAwesomeIcon icon={faPaperPlane} className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteUser(u)}
                          className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/30"
                        >
                          <FontAwesomeIcon icon={faTrashCan} className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredUsers.length > 0 && (
          <div className="border-t border-slate-800 px-4">
            <Pagination
              currentPage={userPage}
              totalItems={filteredUsers.length}
              pageSize={userPageSize}
              onPageChange={setUserPage}
              onPageSizeChange={setUserPageSize}
              pageSizeOptions={[15, 25, 50, 100]}
              itemLabel="users"
            />
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* MANUAL ENTITLEMENT GRANT */}
        <Card>
          <CardHeader>
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faShield} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Grant Service Entitlement</CardTitle>
            </div>
            <CardDescription>
              Assign permissions to a user to generate API tokens for a specific service.
            </CardDescription>
          </CardHeader>

          <form onSubmit={handleGrant} className="space-y-4">
            {grantSuccess && (
              <div className="flex items-center space-x-2 rounded-lg bg-emerald-950/80 border border-emerald-800 p-3 text-xs text-emerald-300">
                <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                <span>Entitlement successfully granted!</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Select User</label>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name ? `${u.name} (${u.email})` : u.email} [{u.role}]
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Select Service
              </label>
              <select
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.slug})
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" isLoading={isGranting} className="w-full">
              Grant Service Access
            </Button>
          </form>
        </Card>

        {/* WEBHOOK SIMULATOR */}
        <Card>
          <CardHeader>
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faPaperPlane} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Billing Webhook Simulator</CardTitle>
            </div>
            <CardDescription>
              Simulate external billing webhooks (e.g. Stripe checkout) provisioning service entitlements.
            </CardDescription>
          </CardHeader>

          <form onSubmit={handleSendWebhook} className="space-y-4">
            {webhookResult && (
              <div
                className={`rounded-lg border p-3 text-xs font-mono ${
                  webhookResult.startsWith("✓")
                    ? "bg-emerald-950/80 border-emerald-800 text-emerald-300"
                    : "bg-rose-950/80 border-rose-800 text-rose-300"
                }`}
              >
                {webhookResult}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Customer Email
              </label>
              <input
                type="email"
                required
                placeholder="customer@company.com"
                value={webhookEmail}
                onChange={(e) => setWebhookEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Service Slug
                </label>
                <select
                  value={webhookServiceSlug}
                  onChange={(e) => setWebhookServiceSlug(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.slug}>
                      {s.slug}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Action</label>
                <select
                  value={webhookAction}
                  onChange={(e) => setWebhookAction(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="grant">Grant Access</option>
                  <option value="revoke">Revoke Access</option>
                </select>
              </div>
            </div>

            <Button type="submit" variant="secondary" isLoading={isSendingWebhook} className="w-full">
              Dispatch Webhook Payload
            </Button>
          </form>
        </Card>
      </div>

      {/* ACTIVE ENTITLEMENTS TABLE */}
      <Card className="p-0 overflow-hidden">
        <div className="p-6 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <CardHeader className="mb-0">
            <div className="flex items-center space-x-2">
              <FontAwesomeIcon icon={faKey} className="h-5 w-5 text-indigo-400" />
              <CardTitle>Active Service Entitlements ({entitlements.length})</CardTitle>
            </div>
            <CardDescription>
              All active permissions allowing users to issue API keys for services.
            </CardDescription>
          </CardHeader>

          <div className="w-full sm:w-64">
            <SearchInput
              value={entitlementSearch}
              onChange={(val) => {
                setEntitlementSearch(val);
                setEntitlementPage(1);
              }}
              placeholder="Search entitlements..."
            />
          </div>
        </div>

        {loading ? (
          <div className="p-4">
            <SkeletonTable rows={4} cols={4} />
          </div>
        ) : filteredEntitlements.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            No active entitlements matched your search.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-6 py-3 font-semibold">User</th>
                  <th className="px-6 py-3 font-semibold">Service</th>
                  <th className="px-6 py-3 font-semibold">Granted Date</th>
                  <th className="px-6 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedEntitlements.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-6 py-3.5">
                      <div className="font-medium text-white">{e.user?.name || e.user?.email}</div>
                      <div className="text-[11px] font-mono text-slate-400">{e.user?.email}</div>
                    </td>
                    <td className="px-6 py-3.5">
                      <div className="font-medium text-slate-200">{e.service?.name}</div>
                      <div className="text-[11px] font-mono text-indigo-400">{e.service?.slug}</div>
                    </td>
                    <td className="px-6 py-3.5 text-slate-400">
                      {new Date(e.grantedAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevoke(e.userId, e.serviceId)}
                        className="text-rose-400 hover:text-rose-300 hover:bg-rose-950/30"
                      >
                        <FontAwesomeIcon icon={faTrashCan} className="mr-1 h-3.5 w-3.5" />
                        Revoke Access
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {filteredEntitlements.length > 0 && (
          <div className="border-t border-slate-800 px-4">
            <Pagination
              currentPage={entitlementPage}
              totalItems={filteredEntitlements.length}
              pageSize={entitlementPageSize}
              onPageChange={setEntitlementPage}
              onPageSizeChange={setEntitlementPageSize}
              pageSizeOptions={[15, 25, 50, 100]}
              itemLabel="entitlements"
            />
          </div>
        )}
      </Card>

      {/* CREATE USER MODAL */}
      <Modal
        isOpen={isCreateUserOpen}
        onClose={() => setIsCreateUserOpen(false)}
        title="Create New User"
        description="Register a new platform user and assign them any role (ADMIN / USER) and billing tier."
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Email Address *</label>
            <input
              type="email"
              required
              placeholder="e.g. engineer@organization.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Full Name</label>
            <input
              type="text"
              placeholder="e.g. John Doe"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={sendInvite}
              onChange={(e) => setSendInvite(e.target.checked)}
              className="mt-0.5 accent-indigo-500"
            />
            <span>
              <span className="font-semibold text-slate-200">Email an invite</span>
              <span className="block text-slate-400">
                The user chooses their own password from a link valid for 7 days. Recommended.
              </span>
            </span>
          </label>

          {!sendInvite && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Initial Password *</label>
              <input
                type="password"
                required
                autoComplete="new-password"
                placeholder="At least 12 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Assigned Role</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as any)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="USER">USER (Standard Member)</option>
                <option value="ADMIN">ADMIN (Full Platform Access)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Billing Tier</label>
              <select
                value={newTierId}
                onChange={(e) => setNewTierId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {tiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.price === 0 ? "Free" : `$${t.price}/${t.billingFrequency.toLowerCase()}`})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-6 flex justify-end space-x-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsCreateUserOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Create User
            </Button>
          </div>
        </form>
      </Modal>

      {/* EDIT USER ROLE & TIER MODAL */}
      {editingUser && (
        <Modal
          isOpen={true}
          onClose={() => setEditingUser(null)}
          title={`Edit User: ${editingUser.name || editingUser.email}`}
          description="Update assigned role or billing tier for this user."
        >
          <form onSubmit={handleUpdateUser} className="space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Email</label>
              <input
                type="text"
                disabled
                value={editingUser.email}
                className="w-full rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-sm text-slate-400 cursor-not-allowed"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Role</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as any)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="USER">USER (Standard Member)</option>
                  <option value="ADMIN">ADMIN (Full Platform Access)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Billing Tier</label>
                <select
                  value={editTierId}
                  onChange={(e) => setEditTierId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  {tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.price === 0 ? "Free" : `$${t.price}/${t.billingFrequency.toLowerCase()}`})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-6 flex justify-end space-x-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingUser(null)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* INSPECT & MANAGE USER ACCESS MODAL */}
      {inspectUser && (
        <Modal
          isOpen={true}
          onClose={() => setInspectUser(null)}
          title={`User Access & Keys: ${inspectUser.name || inspectUser.email}`}
          description={`Manage granted services and active API keys for ${inspectUser.email}.`}
        >
          <div className="space-y-6">
            {/* User Overview */}
            <div className="flex items-center justify-between p-3.5 rounded-lg bg-slate-950 border border-slate-800">
              <div>
                <div className="text-sm font-semibold text-white">{inspectUser.name || "Standard Member"}</div>
                <div className="text-xs font-mono text-slate-400">{inspectUser.email}</div>
              </div>
              <div className="flex items-center space-x-2">
                <span className="rounded bg-indigo-950/80 border border-indigo-800 px-2 py-0.5 text-xs text-indigo-300 font-medium">
                  {inspectUser.tier?.name || "Free Tier"}
                </span>
                <span className="rounded bg-purple-950/80 border border-purple-800 px-2 py-0.5 text-xs text-purple-300 font-medium">
                  {inspectUser.role}
                </span>
              </div>
            </div>

            {loadingInspect ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                Fetching user entitlements and tokens...
              </div>
            ) : (
              <>
                {/* SECTION 1: ENTITLED SERVICES */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
                      <FontAwesomeIcon icon={faShield} className="h-4 w-4 text-emerald-400" />
                      <span>Entitled Services ({inspectDetails?.entitlements?.length || 0})</span>
                    </h4>
                  </div>

                  {inspectDetails?.entitlements && inspectDetails.entitlements.length > 0 ? (
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 divide-y divide-slate-800/60">
                      {inspectDetails.entitlements.map((ent) => (
                        <div key={ent.id} className="flex items-center justify-between p-3 text-xs">
                          <div>
                            <div className="font-semibold text-white">{ent.service?.name || "Service"}</div>
                            <div className="text-[11px] font-mono text-indigo-400">{ent.service?.slug}</div>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={inspectActionLoading}
                            onClick={() => handleInspectRevokeService(ent.serviceId)}
                            className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/40"
                          >
                            Revoke Service
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 text-center rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-500">
                      No service entitlements currently granted to this user.
                    </div>
                  )}

                  {/* Quick Grant in Modal */}
                  <form onSubmit={handleInspectGrantService} className="flex items-center space-x-2 pt-1">
                    <select
                      value={inspectGrantServiceId}
                      onChange={(e) => setInspectGrantServiceId(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    >
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.slug})
                        </option>
                      ))}
                    </select>
                    <Button type="submit" size="sm" isLoading={inspectActionLoading} className="text-xs">
                      Grant Service
                    </Button>
                  </form>
                </div>

                {/* SECTION 2: ACTIVE API KEYS */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
                      <FontAwesomeIcon icon={faKey} className="h-4 w-4 text-amber-400" />
                      <span>
                        Active API Keys (
                        {inspectDetails?.tokens?.filter((t) => t.status === "ACTIVE").length || 0})
                      </span>
                    </h4>
                  </div>

                  {inspectDetails?.tokens &&
                  inspectDetails.tokens.filter((t) => t.status === "ACTIVE").length > 0 ? (
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 divide-y divide-slate-800/60">
                      {inspectDetails.tokens
                        .filter((t) => t.status === "ACTIVE")
                        .map((tok) => (
                          <div key={tok.id} className="flex items-center justify-between p-3 text-xs">
                            <div>
                              <div className="font-semibold text-white">{tok.name}</div>
                              <div className="flex items-center space-x-2 mt-0.5">
                                <code className="text-[10px] font-mono text-slate-400 bg-slate-900 px-1 py-0.5 rounded border border-slate-800">
                                  {tok.keyPrefix}
                                </code>
                                <span className="text-[11px] text-indigo-400">
                                  {tok.service?.name || "Service"}
                                </span>
                              </div>
                            </div>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={inspectActionLoading}
                              onClick={() => handleInspectRevokeToken(tok.id)}
                              className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/40"
                            >
                              Revoke Key
                            </Button>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div className="p-4 text-center rounded-lg border border-slate-800 bg-slate-950 text-xs text-slate-500">
                      No active API keys issued for this user.
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <Button variant="outline" onClick={() => setInspectUser(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
