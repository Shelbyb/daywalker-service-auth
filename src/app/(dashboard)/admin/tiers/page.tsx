"use client";

import { useEffect, useState, useMemo } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faWandMagicSparkles,
  faPlus,
  faGear,
  faTrashCan,
  faLayerGroup,
  faKey,
  faGauge,
  faUsers,
  faRotate,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Pagination, SearchInput } from "@/components/ui/Pagination";

interface ServiceItem {
  id: string;
  name: string;
  slug: string;
  isActive?: boolean;
  isArchived?: boolean;
  status?: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  isExclusiveTier?: boolean;
}

interface TierItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  billingFrequency: string;
  rateLimitPerMinute: number;
  rateLimitPerHour: number;
  maxTokensPerUser: number;
  isDefault: boolean;
  isActive?: boolean;
  isArchived?: boolean;
  status?: "ACTIVE" | "INACTIVE" | "ARCHIVED";
  services?: ServiceItem[];
  _count?: {
    users?: number;
    services?: number;
  };
}

export default function AdminTiersPage() {
  const [tiers, setTiers] = useState<TierItem[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Tab & Sorting state
  const [activeTab, setActiveTab] = useState<"ALL" | "ACTIVE" | "INACTIVE" | "ARCHIVED">("ALL");
  const [sortBy, setSortBy] = useState<"price" | "status" | "name" | "createdAt">("price");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  // Search and pagination state
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingTier, setEditingTier] = useState<TierItem | null>(null);
  const [bulkTier, setBulkTier] = useState<TierItem | null>(null);

  // Create form state
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(0);
  const [billingFrequency, setBillingFrequency] = useState("FREE");
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState(60);
  const [rateLimitPerHour, setRateLimitPerHour] = useState(1000);
  const [maxTokensPerUser, setMaxTokensPerUser] = useState(5);
  const [isDefault, setIsDefault] = useState(false);
  const [tierStatus, setTierStatus] = useState<"ACTIVE" | "INACTIVE" | "ARCHIVED">("ACTIVE");
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);

  // Bulk form state
  const [bulkSelectedServiceIds, setBulkSelectedServiceIds] = useState<string[]>([]);
  const [bulkAction, setBulkAction] = useState<"set" | "add" | "remove">("set");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const loadData = async () => {
    try {
      setLoading(true);
      const [resTiers, resServices] = await Promise.all([
        fetch("/api/v1/tiers?includeArchived=true").then((r) => r.json()),
        fetch("/api/v1/services?includeArchived=true").then((r) => r.json()),
      ]);

      if (resTiers.tiers) setTiers(resTiers.tiers);
      if (resServices.services) setServices(resServices.services);
    } catch (err) {
      console.error("Failed to load tiers data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slug || slug === name.toLowerCase().replace(/[^a-z0-9]/g, "-")) {
      setSlug(
        val
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
      );
    }
  };

  const handleOpenCreate = () => {
    setName("");
    setSlug("");
    setDescription("");
    setPrice(0);
    setBillingFrequency("FREE");
    setRateLimitPerMinute(60);
    setRateLimitPerHour(1000);
    setMaxTokensPerUser(5);
    setIsDefault(false);
    setTierStatus("ACTIVE");
    // Only select active services by default
    setSelectedServiceIds(
      services.filter((s) => s.isActive !== false && !s.isArchived).map((s) => s.id)
    );
    setErrorMsg("");
    setIsCreateOpen(true);
  };

  const handleOpenEdit = (tier: TierItem) => {
    setEditingTier(tier);
    setName(tier.name);
    setSlug(tier.slug);
    setDescription(tier.description || "");
    setPrice(tier.price);
    setBillingFrequency(tier.billingFrequency);
    setRateLimitPerMinute(tier.rateLimitPerMinute);
    setRateLimitPerHour(tier.rateLimitPerHour);
    setMaxTokensPerUser(tier.maxTokensPerUser);
    setIsDefault(tier.isDefault);
    setTierStatus(tier.status || (tier.isArchived ? "ARCHIVED" : tier.isActive ? "ACTIVE" : "INACTIVE"));
    setSelectedServiceIds((tier.services || []).map((s) => s.id));
    setErrorMsg("");
  };

  const handleOpenBulk = (tier: TierItem) => {
    setBulkTier(tier);
    setBulkSelectedServiceIds((tier.services || []).map((s) => s.id));
    setBulkAction("set");
    setErrorMsg("");
  };

  const toggleServiceSelection = (serviceId: string) => {
    setSelectedServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const toggleBulkServiceSelection = (serviceId: string) => {
    setBulkSelectedServiceIds((prev) =>
      prev.includes(serviceId) ? prev.filter((id) => id !== serviceId) : [...prev, serviceId]
    );
  };

  const handleCreateTier = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/v1/tiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          description,
          price: Number(price),
          billingFrequency,
          rateLimitPerMinute: Number(rateLimitPerMinute),
          rateLimitPerHour: Number(rateLimitPerHour),
          maxTokensPerUser: Number(maxTokensPerUser),
          isDefault,
          status: tierStatus,
          serviceIds: selectedServiceIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to create tier");
      }

      setIsCreateOpen(false);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTier) return;
    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const res = await fetch(`/api/v1/tiers/${editingTier.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          description,
          price: Number(price),
          billingFrequency,
          rateLimitPerMinute: Number(rateLimitPerMinute),
          rateLimitPerHour: Number(rateLimitPerHour),
          maxTokensPerUser: Number(maxTokensPerUser),
          isDefault,
          status: tierStatus,
          serviceIds: selectedServiceIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to update tier");
      }

      setEditingTier(null);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleTierStatus = async (
    tier: TierItem,
    newStatus: "ACTIVE" | "INACTIVE" | "ARCHIVED"
  ) => {
    try {
      const res = await fetch(`/api/v1/tiers/${tier.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        await loadData();
      } else {
        const data = await res.json();
        alert(data.message || "Failed to update tier status");
      }
    } catch (err) {
      console.error("Toggle tier status error:", err);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkTier) return;
    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/v1/tiers/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tierId: bulkTier.id,
          serviceIds: bulkSelectedServiceIds,
          action: bulkAction,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to bulk update services for tier");
      }

      setBulkTier(null);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteTier = async (tier: TierItem) => {
    if (tier.isDefault) {
      alert("The default tier cannot be deleted.");
      return;
    }
    if (!confirm(`Are you sure you want to delete tier '${tier.name}'?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/v1/tiers/${tier.id}`, { method: "DELETE" });
      if (res.ok) {
        await loadData();
      }
    } catch (err) {
      console.error("Failed to delete tier:", err);
    }
  };

  // Filtered and paginated Tiers
  const filteredTiers = useMemo(() => {
    let result = [...tiers];

    // Filter by Tab
    if (activeTab === "ACTIVE") {
      result = result.filter((t) => t.status === "ACTIVE" || (t.isActive && !t.isArchived));
    } else if (activeTab === "INACTIVE") {
      result = result.filter((t) => t.status === "INACTIVE" || (!t.isActive && !t.isArchived));
    } else if (activeTab === "ARCHIVED") {
      result = result.filter((t) => t.status === "ARCHIVED" || t.isArchived);
    }

    // Filter by Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.slug.toLowerCase().includes(q) ||
          (t.description && t.description.toLowerCase().includes(q))
      );
    }

    // Sort by price, status, name
    result.sort((a, b) => {
      if (sortBy === "price") {
        return sortOrder === "desc" ? b.price - a.price : a.price - b.price;
      }
      if (sortBy === "name") {
        return sortOrder === "desc" ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      }
      if (sortBy === "status") {
        const order = { ACTIVE: 1, INACTIVE: 2, ARCHIVED: 3 };
        const statusA = a.status || (a.isArchived ? "ARCHIVED" : a.isActive ? "ACTIVE" : "INACTIVE");
        const statusB = b.status || (b.isArchived ? "ARCHIVED" : b.isActive ? "ACTIVE" : "INACTIVE");
        const valA = order[statusA] || 1;
        const valB = order[statusB] || 1;
        return sortOrder === "desc" ? valB - valA : valA - valB;
      }
      return 0;
    });

    return result;
  }, [tiers, activeTab, searchQuery, sortBy, sortOrder]);

  const activeCount = useMemo(
    () => tiers.filter((t) => t.status === "ACTIVE" || (t.isActive && !t.isArchived)).length,
    [tiers]
  );
  const inactiveCount = useMemo(
    () => tiers.filter((t) => t.status === "INACTIVE" || (!t.isActive && !t.isArchived)).length,
    [tiers]
  );
  const archivedCount = useMemo(
    () => tiers.filter((t) => t.status === "ARCHIVED" || t.isArchived).length,
    [tiers]
  );

  const paginatedTiers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTiers.slice(start, start + pageSize);
  }, [filteredTiers, currentPage, pageSize]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Billing Tiers Management</h1>
          <p className="text-sm text-slate-400">
            Define pricing, API key quotas, custom rate limits, and service bundles for users and subscribers.
          </p>
        </div>
        <Button onClick={handleOpenCreate} className="flex items-center space-x-2">
          <FontAwesomeIcon icon={faPlus} className="h-4 w-4" />
          <span>Create New Tier</span>
        </Button>
      </div>

      {/* View Tabs & Search / Sort Filter Bar */}
      <div className="space-y-3">
        {/* View Tabs */}
        <div className="flex items-center space-x-1 border-b border-slate-800 pb-2 overflow-x-auto">
          <button
            onClick={() => {
              setActiveTab("ALL");
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1.5 ${
              activeTab === "ALL"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-400 hover:text-white hover:bg-slate-800/50"
            }`}
          >
            <span>All Tiers</span>
            <span className="rounded-full bg-slate-950/60 px-1.5 py-0.2 text-[10px] font-mono">
              {tiers.length}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab("ACTIVE");
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1.5 ${
              activeTab === "ACTIVE"
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-slate-400 hover:text-white hover:bg-slate-800/50"
            }`}
          >
            <span>Active</span>
            <span className="rounded-full bg-slate-950/60 px-1.5 py-0.2 text-[10px] font-mono">
              {activeCount}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab("INACTIVE");
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1.5 ${
              activeTab === "INACTIVE"
                ? "bg-amber-600 text-white shadow-sm"
                : "text-slate-400 hover:text-white hover:bg-slate-800/50"
            }`}
          >
            <span>Inactive / Deactivated</span>
            <span className="rounded-full bg-slate-950/60 px-1.5 py-0.2 text-[10px] font-mono">
              {inactiveCount}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab("ARCHIVED");
              setCurrentPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1.5 ${
              activeTab === "ARCHIVED"
                ? "bg-purple-600 text-white shadow-sm"
                : "text-slate-400 hover:text-white hover:bg-slate-800/50"
            }`}
          >
            <span>Archived</span>
            <span className="rounded-full bg-slate-950/60 px-1.5 py-0.2 text-[10px] font-mono">
              {archivedCount}
            </span>
          </button>
        </div>

        {/* Search & Sort Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/60 border border-slate-800 p-3 rounded-xl">
          <div className="flex-1 max-w-md">
            <SearchInput
              value={searchQuery}
              onChange={(val) => {
                setSearchQuery(val);
                setCurrentPage(1);
              }}
              placeholder="Search tiers by name, slug, or description..."
            />
          </div>

          <div className="flex items-center space-x-3">
            <div className="flex items-center space-x-2">
              <span className="text-xs text-slate-400 font-medium">Sort By:</span>
              <select
                value={`${sortBy}_${sortOrder}`}
                onChange={(e) => {
                  const [field, order] = e.target.value.split("_");
                  setSortBy(field as any);
                  setSortOrder(order as any);
                  setCurrentPage(1);
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="status_asc">Status: Active First</option>
                <option value="status_desc">Status: Archived First</option>
                <option value="name_asc">Name: A to Z</option>
                <option value="name_desc">Name: Z to A</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 space-y-4 animate-pulse"
            >
              <div className="flex items-center justify-between">
                <Skeleton className="h-6 w-28 rounded" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
              <Skeleton className="h-8 w-24 rounded-lg" />
              <Skeleton className="h-12 w-full rounded" />
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <Skeleton className="h-4 w-full rounded" />
                <Skeleton className="h-4 w-3/4 rounded" />
                <Skeleton className="h-4 w-1/2 rounded" />
              </div>
              <div className="pt-2 flex justify-end space-x-2">
                <Skeleton className="h-8 w-16 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredTiers.length === 0 ? (
        <Card className="text-center py-12">
          <FontAwesomeIcon icon={faWandMagicSparkles} className="mx-auto h-12 w-12 text-slate-600 mb-3" />
          <CardTitle>No Matching Tiers</CardTitle>
          <CardDescription className="mt-1">
            Try adjusting your search query or create a new tier.
          </CardDescription>
          <Button
            variant="secondary"
            onClick={() => setSearchQuery("")}
            className="mt-4"
          >
            Clear Search
          </Button>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedTiers.map((tier) => {
              const serviceCount = tier.services?.length || tier._count?.services || 0;
              const userCount = tier._count?.users || 0;

              return (
                <Card key={tier.id} className="flex flex-col justify-between border-slate-800 bg-slate-900/60 hover:border-slate-700 transition-colors">
                  <div>
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="text-base font-bold text-white">{tier.name}</span>
                          {tier.isDefault && (
                            <span className="rounded-full bg-emerald-950/80 border border-emerald-800 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              DEFAULT
                            </span>
                          )}
                          {tier.isArchived || tier.status === "ARCHIVED" ? (
                            <span className="rounded-full bg-purple-950/80 border border-purple-800 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                              ARCHIVED
                            </span>
                          ) : !tier.isActive || tier.status === "INACTIVE" ? (
                            <span className="rounded-full bg-amber-950/80 border border-amber-800 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              INACTIVE
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-950/60 border border-emerald-900 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-mono text-indigo-400">{tier.slug}</span>
                      </div>

                      <div className="text-right">
                        <div className="text-lg font-bold text-white">
                          {tier.price === 0 ? "Free" : `$${tier.price.toFixed(2)}`}
                        </div>
                        {tier.price > 0 && (
                          <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                            /{tier.billingFrequency.toLowerCase()}
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="mt-3 text-xs text-slate-400 leading-relaxed min-h-[36px]">
                      {tier.description || "No description provided."}
                    </p>

                    <div className="mt-4 grid grid-cols-2 gap-2 text-xs border-y border-slate-800/80 py-3">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">
                          Max Keys / Service
                        </span>
                        <span className="font-semibold text-slate-200 mt-0.5 flex items-center space-x-1">
                          <FontAwesomeIcon icon={faKey} className="h-3.5 w-3.5 text-indigo-400" />
                          <span>{tier.maxTokensPerUser} keys</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">
                          Rate Limit
                        </span>
                        <span className="font-semibold text-slate-200 mt-0.5 flex items-center space-x-1">
                          <FontAwesomeIcon icon={faGauge} className="h-3.5 w-3.5 text-indigo-400" />
                          <span>{tier.rateLimitPerMinute} req/min · {tier.rateLimitPerHour} req/hr</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">
                          Included Services
                        </span>
                        <span className="font-semibold text-slate-200 mt-0.5 flex items-center space-x-1">
                          <FontAwesomeIcon icon={faLayerGroup} className="h-3.5 w-3.5 text-indigo-400" />
                          <span>{serviceCount} service{serviceCount === 1 ? "" : "s"}</span>
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">
                          Subscribers
                        </span>
                        <span className="font-semibold text-slate-200 mt-0.5 flex items-center space-x-1">
                          <FontAwesomeIcon icon={faUsers} className="h-3.5 w-3.5 text-indigo-400" />
                          <span>{userCount} user{userCount === 1 ? "" : "s"}</span>
                        </span>
                      </div>
                    </div>

                    {/* Included Services Tags */}
                    <div className="mt-3">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold mb-1.5">
                        Included Services
                      </span>
                      <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                        {(tier.services && tier.services.length > 0) ? (
                          tier.services.map((s) => (
                            <span
                              key={s.id}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium border ${
                                s.isExclusiveTier
                                  ? "bg-amber-950/60 border-amber-800 text-amber-300"
                                  : "bg-slate-800 border-slate-700 text-slate-300"
                              }`}
                            >
                              {s.name} {s.isExclusiveTier && "⭐"}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-500 italic">No services attached</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center space-x-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenBulk(tier)}
                        className="text-xs text-indigo-300 border-indigo-900/60 hover:bg-indigo-950/40"
                      >
                        <FontAwesomeIcon icon={faRotate} className="mr-1.5 h-3 w-3" />
                        Bulk Services
                      </Button>

                      {/* Quick Status Toggles */}
                      {tier.isArchived || tier.status === "ARCHIVED" ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleTierStatus(tier, "ACTIVE")}
                          className="text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/40"
                          title="Restore this archived tier"
                        >
                          Restore
                        </Button>
                      ) : !tier.isActive || tier.status === "INACTIVE" ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleTierStatus(tier, "ACTIVE")}
                            className="text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/40"
                            title="Activate this tier"
                          >
                            Activate
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleTierStatus(tier, "ARCHIVED")}
                            className="text-xs text-purple-400 hover:text-purple-300 hover:bg-purple-950/40"
                            title="Archive this tier"
                          >
                            Archive
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleTierStatus(tier, "INACTIVE")}
                            className="text-xs text-amber-400 hover:text-amber-300 hover:bg-amber-950/40"
                            title="Deactivate this tier (cannot be purchased)"
                          >
                            Deactivate
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleTierStatus(tier, "ARCHIVED")}
                            className="text-xs text-purple-400 hover:text-purple-300 hover:bg-purple-950/40"
                            title="Archive this tier (hidden from standard views)"
                          >
                            Archive
                          </Button>
                        </>
                      )}
                    </div>

                    <div className="flex items-center space-x-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleOpenEdit(tier)}
                        className="text-xs text-slate-300"
                      >
                        <FontAwesomeIcon icon={faGear} className="mr-1 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      {!tier.isDefault && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteTier(tier)}
                          className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/30"
                          title="Soft delete tier"
                        >
                          <FontAwesomeIcon icon={faTrashCan} className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Pagination Controls */}
          {filteredTiers.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4">
              <Pagination
                currentPage={currentPage}
                totalItems={filteredTiers.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                pageSizeOptions={[15, 30, 50, 100]}
                itemLabel="tiers"
              />
            </div>
          )}
        </div>
      )}

      {/* CREATE TIER MODAL */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create New Billing Tier"
        description="Configure pricing, rate limits, API key caps, and service inclusions."
      >
        <form onSubmit={handleCreateTier} className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Tier Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Turbo User"
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Slug</label>
              <input
                type="text"
                required
                placeholder="e.g. turbo-user"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "-"))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Description</label>
            <textarea
              rows={2}
              placeholder="Highlight the benefits and limitations of this tier..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Price (USD)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={price}
                onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Billing Frequency</label>
              <select
                value={billingFrequency}
                onChange={(e) => setBillingFrequency(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="FREE">Free (No Billing)</option>
                <option value="MONTHLY">Monthly</option>
                <option value="YEARLY">Yearly</option>
                <option value="ONE_TIME">One-Time / Lifetime</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Tier Lifecycle Status</label>
            <select
              value={tierStatus}
              onChange={(e) => setTierStatus(e.target.value as any)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              <option value="ACTIVE">ACTIVE (Available for purchases & assignment)</option>
              <option value="INACTIVE">INACTIVE / DEACTIVATED (Viewable, cannot be purchased)</option>
              <option value="ARCHIVED">ARCHIVED (Restricted to admin archives view)</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Rate Limit (RPM)</label>
              <input
                type="number"
                min="1"
                required
                value={rateLimitPerMinute}
                onChange={(e) => setRateLimitPerMinute(parseInt(e.target.value, 10) || 60)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Rate Limit (RPH)</label>
              <input
                type="number"
                min="1"
                required
                value={rateLimitPerHour}
                onChange={(e) => setRateLimitPerHour(parseInt(e.target.value, 10) || 1000)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Max Keys / Service</label>
              <input
                type="number"
                min="1"
                required
                value={maxTokensPerUser}
                onChange={(e) => setMaxTokensPerUser(parseInt(e.target.value, 10) || 5)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Included Services in this Tier ({selectedServiceIds.length} selected)
            </label>
            <div className="max-h-36 overflow-y-auto space-y-1 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
              {services.map((s) => {
                const isSelected = selectedServiceIds.includes(s.id);
                const isDeactivated = s.isActive === false || s.isArchived === true;
                return (
                  <label
                    key={s.id}
                    className={`flex items-center justify-between p-1.5 rounded text-xs transition-colors ${
                      isDeactivated
                        ? "opacity-50 cursor-not-allowed bg-slate-900/30 text-slate-500"
                        : isSelected
                        ? "bg-indigo-950/40 text-indigo-200 cursor-pointer"
                        : "hover:bg-slate-900 text-slate-300 cursor-pointer"
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        disabled={isDeactivated}
                        checked={isSelected}
                        onChange={() => toggleServiceSelection(s.id)}
                        className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{s.name}</span>
                      {isDeactivated && (
                        <span className="rounded bg-rose-950/80 border border-rose-800 px-1 text-[9px] text-rose-300">
                          DEACTIVATED (Cannot Add)
                        </span>
                      )}
                      {s.isExclusiveTier && (
                        <span className="rounded bg-amber-950/80 border border-amber-800 px-1 text-[9px] text-amber-300">
                          EXCLUSIVE
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-slate-500">{s.slug}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center space-x-2 pt-1">
            <input
              type="checkbox"
              id="isDefaultCreate"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
            />
            <label htmlFor="isDefaultCreate" className="text-xs text-slate-300 cursor-pointer">
              Set as Default Tier for new user signups
            </label>
          </div>

          <div className="mt-6 flex justify-end space-x-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Create Tier
            </Button>
          </div>
        </form>
      </Modal>

      {/* EDIT TIER MODAL */}
      {editingTier && (
        <Modal
          isOpen={true}
          onClose={() => setEditingTier(null)}
          title={`Edit Tier: ${editingTier.name}`}
          description="Update pricing, key quotas, rate limits, and service bundle configuration."
        >
          <form onSubmit={handleUpdateTier} className="space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Tier Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Slug</label>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "-"))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Price (USD)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={price}
                  onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Billing Frequency</label>
                <select
                  value={billingFrequency}
                  onChange={(e) => setBillingFrequency(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                >
                  <option value="FREE">Free (No Billing)</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="YEARLY">Yearly</option>
                  <option value="ONE_TIME">One-Time / Lifetime</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Tier Lifecycle Status</label>
              <select
                value={tierStatus}
                onChange={(e) => setTierStatus(e.target.value as any)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="ACTIVE">ACTIVE (Available for purchases & assignment)</option>
                <option value="INACTIVE">INACTIVE / DEACTIVATED (Viewable, cannot be purchased)</option>
                <option value="ARCHIVED">ARCHIVED (Restricted to admin archives view)</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Rate Limit (RPM)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={rateLimitPerMinute}
                  onChange={(e) => setRateLimitPerMinute(parseInt(e.target.value, 10) || 60)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Rate Limit (RPH)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={rateLimitPerHour}
                  onChange={(e) => setRateLimitPerHour(parseInt(e.target.value, 10) || 1000)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Max Keys / Service</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={maxTokensPerUser}
                  onChange={(e) => setMaxTokensPerUser(parseInt(e.target.value, 10) || 5)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Included Services ({selectedServiceIds.length} selected)
              </label>
              <div className="max-h-36 overflow-y-auto space-y-1 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                {services.map((s) => {
                  const isSelected = selectedServiceIds.includes(s.id);
                  const isDeactivated = s.isActive === false || s.isArchived === true;
                  const isBlocked = isDeactivated && !isSelected;
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center justify-between p-1.5 rounded text-xs transition-colors ${
                        isBlocked
                          ? "opacity-50 cursor-not-allowed bg-slate-900/30 text-slate-500"
                          : isSelected
                          ? "bg-indigo-950/40 text-indigo-200 cursor-pointer"
                          : "hover:bg-slate-900 text-slate-300 cursor-pointer"
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <input
                          type="checkbox"
                          disabled={isBlocked}
                          checked={isSelected}
                          onChange={() => toggleServiceSelection(s.id)}
                          className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>{s.name}</span>
                        {isDeactivated && (
                          <span className="rounded bg-rose-950/80 border border-rose-800 px-1 text-[9px] text-rose-300">
                            DEACTIVATED
                          </span>
                        )}
                        {s.isExclusiveTier && (
                          <span className="rounded bg-amber-950/80 border border-amber-800 px-1 text-[9px] text-amber-300">
                            EXCLUSIVE
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">{s.slug}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center space-x-2 pt-1">
              <input
                type="checkbox"
                id="isDefaultEdit"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
              />
              <label htmlFor="isDefaultEdit" className="text-xs text-slate-300 cursor-pointer">
                Set as Default Tier for new user signups
              </label>
            </div>

            <div className="mt-6 flex justify-end space-x-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingTier(null)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* BULK SERVICE ASSIGNMENT MODAL */}
      {bulkTier && (
        <Modal
          isOpen={true}
          onClose={() => setBulkTier(null)}
          title={`Bulk Update Services for '${bulkTier.name}'`}
          description="Select multiple services to attach or set for this tier in bulk."
        >
          <form onSubmit={handleBulkSubmit} className="space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Update Action</label>
              <select
                value={bulkAction}
                onChange={(e) => setBulkAction(e.target.value as any)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                <option value="set">Set Exact Services (Replace all existing)</option>
                <option value="add">Add Selected Services (Keep existing)</option>
                <option value="remove">Remove Selected Services</option>
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-300">
                  Select Target Services ({bulkSelectedServiceIds.length} of {services.length} selected)
                </label>
                <div className="space-x-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setBulkSelectedServiceIds(services.map((s) => s.id))}
                    className="text-indigo-400 hover:text-indigo-300"
                  >
                    Select All
                  </button>
                  <span className="text-slate-600">|</span>
                  <button
                    type="button"
                    onClick={() => setBulkSelectedServiceIds([])}
                    className="text-slate-400 hover:text-slate-300"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto space-y-1.5 rounded-lg border border-slate-800 bg-slate-950 p-3">
                {services.map((s) => {
                  const isChecked = bulkSelectedServiceIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center justify-between p-2 rounded cursor-pointer text-xs transition-colors ${
                        isChecked ? "bg-indigo-950/50 border border-indigo-800/80 text-white" : "hover:bg-slate-900 border border-transparent text-slate-300"
                      }`}
                    >
                      <div className="flex items-center space-x-2.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleBulkServiceSelection(s.id)}
                          className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500"
                        />
                        <div>
                          <div className="font-medium text-slate-200">{s.name}</div>
                          <div className="text-[10px] font-mono text-slate-500">{s.slug}</div>
                        </div>
                      </div>
                      {s.isExclusiveTier && (
                        <span className="rounded bg-amber-950/80 border border-amber-800 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                          EXCLUSIVE
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 flex justify-end space-x-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setBulkTier(null)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                Apply Bulk Update
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
