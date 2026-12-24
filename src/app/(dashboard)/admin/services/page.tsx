"use client";

import { useEffect, useState, useMemo } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlus,
  faGear,
  faTrashCan,
  faGauge,
  faWaveSquare,
  faKey,
  faWandMagicSparkles,
  faLayerGroup,
  faRocket,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { SkeletonServiceGrid } from "@/components/ui/Skeleton";
import { Pagination, SearchInput } from "@/components/ui/Pagination";
import { SERVICE_STATUS_ORDER, type ServiceStatus } from "@/lib/service-status";

const STATUS_BADGES: Record<ServiceStatus, { label: string; className: string }> = {
  ACTIVE: { label: "Active", className: "bg-emerald-950/80 text-emerald-400 border-emerald-800" },
  TESTING: { label: "Testing", className: "bg-amber-950/80 text-amber-300 border-amber-800" },
  DRAFT: { label: "Draft", className: "bg-slate-800/80 text-slate-300 border-slate-600" },
  SUSPENDED: { label: "Suspended", className: "bg-yellow-950/80 text-yellow-400 border-yellow-800" },
  REVOKED: { label: "Revoked", className: "bg-rose-950/80 text-rose-400 border-rose-800" },
  INACTIVE: { label: "Inactive", className: "bg-orange-950/80 text-orange-300 border-orange-800" },
  ARCHIVED: { label: "Archived", className: "bg-purple-950/80 text-purple-300 border-purple-800" },
};

const STATUS_TABS: { key: "ALL" | ServiceStatus; label: string; activeClass: string }[] = [
  { key: "ALL", label: "All Services", activeClass: "bg-indigo-600" },
  { key: "ACTIVE", label: "Active", activeClass: "bg-emerald-600" },
  { key: "TESTING", label: "Testing", activeClass: "bg-amber-600" },
  { key: "DRAFT", label: "Draft", activeClass: "bg-slate-600" },
  { key: "SUSPENDED", label: "Suspended", activeClass: "bg-yellow-600" },
  { key: "REVOKED", label: "Revoked", activeClass: "bg-rose-600" },
  { key: "INACTIVE", label: "Inactive / Deactivated", activeClass: "bg-orange-600" },
  { key: "ARCHIVED", label: "Archived", activeClass: "bg-purple-600" },
];

const STATUS_OPTIONS: { value: ServiceStatus; label: string }[] = [
  { value: "DRAFT", label: "DRAFT (Admin-only, never validates through the API)" },
  { value: "TESTING", label: "TESTING (Admin-only, validates for admin-owned tokens only)" },
  { value: "ACTIVE", label: "ACTIVE (Live: visible to users, purchasable, validates)" },
  { value: "SUSPENDED", label: "SUSPENDED (Temporarily paused, returns 403 SERVICE_SUSPENDED)" },
  { value: "REVOKED", label: "REVOKED (Permanently disabled, returns 403 SERVICE_REVOKED)" },
  { value: "INACTIVE", label: "INACTIVE / DEACTIVATED (Viewable, cannot be purchased, updated, or added to new tiers)" },
  { value: "ARCHIVED", label: "ARCHIVED (Restricted to admin archives view)" },
];

function serviceStatusOf(s: { status?: ServiceStatus; isActive: boolean; isArchived?: boolean }): ServiceStatus {
  return s.status || (s.isArchived ? "ARCHIVED" : s.isActive ? "ACTIVE" : "INACTIVE");
}

interface Tier {
  id: string;
  name: string;
  slug: string;
}

interface Service {
  id: string;
  name: string;
  slug: string;
  hostedSlug?: string | null;
  description: string | null;
  rateLimitPerMinute: number;
  rateLimitPerHour: number;
  maxTokensPerUser: number;
  isExclusiveTier: boolean;
  isActive: boolean;
  isArchived?: boolean;
  status?: ServiceStatus;
  tiers?: Tier[];
  createdAt: string;
}

export default function AdminServicesPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [loading, setLoading] = useState(true);

  // Tab & Sorting
  const [activeTab, setActiveTab] = useState<"ALL" | ServiceStatus>("ALL");
  const [sortBy, setSortBy] = useState<"name" | "status" | "rpm" | "createdAt">("name");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");

  // Search and pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Modals state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);

  // Create form state
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newRpm, setNewRpm] = useState(60);
  const [newRph, setNewRph] = useState(1000);
  const [newMaxTokens, setNewMaxTokens] = useState(5);
  const [newIsExclusive, setNewIsExclusive] = useState(false);
  // New services start as drafts so they can be configured before anyone sees them
  const [newStatus, setNewStatus] = useState<ServiceStatus>("DRAFT");
  const [newTierIds, setNewTierIds] = useState<string[]>([]);

  // Edit form state
  const [editTierIds, setEditTierIds] = useState<string[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const loadData = async () => {
    try {
      setLoading(true);
      const [resServices, resTiers] = await Promise.all([
        fetch("/api/v1/services?includeArchived=true").then((r) => r.json()),
        fetch("/api/v1/tiers?includeArchived=true").then((r) => r.json()),
      ]);

      if (resServices.services) setServices(resServices.services);
      if (resTiers.tiers) {
        setTiers(resTiers.tiers);
        if (newTierIds.length === 0) {
          setNewTierIds(resTiers.tiers.map((t: any) => t.id));
        }
      }
    } catch (err) {
      console.error("Failed to load services data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setNewName(val);
    if (!newSlug || newSlug === val.toLowerCase().replace(/[^a-z0-9]/g, "-")) {
      setNewSlug(
        val
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
      );
    }
  };

  const handleOpenCreate = () => {
    setNewName("");
    setNewSlug("");
    setNewDescription("");
    setNewRpm(60);
    setNewRph(1000);
    setNewMaxTokens(5);
    setNewIsExclusive(false);
    setNewStatus("DRAFT");
    setNewTierIds(tiers.map((t) => t.id));
    setErrorMsg("");
    setIsCreateOpen(true);
  };

  const handleOpenEdit = (service: Service) => {
    setEditingService({ ...service });
    setEditTierIds((service.tiers || []).map((t) => t.id));
    setErrorMsg("");
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const res = await fetch("/api/v1/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          slug: newSlug,
          description: newDescription,
          rateLimitPerMinute: Number(newRpm),
          rateLimitPerHour: Number(newRph),
          maxTokensPerUser: Number(newMaxTokens),
          isExclusiveTier: newIsExclusive,
          status: newStatus,
          tierIds: newTierIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to create service");

      setIsCreateOpen(false);
      loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingService) return;
    setIsSubmitting(true);
    setErrorMsg("");

    try {
      const res = await fetch(`/api/v1/services/${editingService.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editingService.name,
          slug: editingService.slug,
          description: editingService.description,
          rateLimitPerMinute: Number(editingService.rateLimitPerMinute),
          rateLimitPerHour: Number(editingService.rateLimitPerHour),
          maxTokensPerUser: Number(editingService.maxTokensPerUser),
          isExclusiveTier: editingService.isExclusiveTier,
          isActive: editingService.isActive,
          status: editingService.status,
          tierIds: editTierIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to update service");

      setEditingService(null);
      loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleServiceStatus = async (
    service: Service,
    status: ServiceStatus
  ) => {
    try {
      const res = await fetch(`/api/v1/services/${service.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        await loadData();
      } else {
        const data = await res.json();
        alert(data.message || "Failed to update service status");
      }
    } catch (err) {
      console.error("Toggle service status error:", err);
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    if (!confirm("Are you sure you want to delete and archive this service?")) return;

    try {
      const res = await fetch(`/api/v1/services/${serviceId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        loadData();
      }
    } catch (err) {
      console.error("Failed to delete service:", err);
    }
  };

  const toggleTierSelection = (tierId: string, isCreate: boolean) => {
    if (isCreate) {
      setNewTierIds((prev) =>
        prev.includes(tierId) ? prev.filter((id) => id !== tierId) : [...prev, tierId]
      );
    } else {
      setEditTierIds((prev) =>
        prev.includes(tierId) ? prev.filter((id) => id !== tierId) : [...prev, tierId]
      );
    }
  };

  // Filtered and paginated Services
  const filteredServices = useMemo(() => {
    let result = [...services];

    if (activeTab !== "ALL") {
      result = result.filter((s) => serviceStatusOf(s) === activeTab);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.slug.toLowerCase().includes(q) ||
          (s.description && s.description.toLowerCase().includes(q))
      );
    }

    result.sort((a, b) => {
      if (sortBy === "name") {
        return sortOrder === "desc" ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      }
      if (sortBy === "rpm") {
        return sortOrder === "desc" ? b.rateLimitPerMinute - a.rateLimitPerMinute : a.rateLimitPerMinute - b.rateLimitPerMinute;
      }
      if (sortBy === "status") {
        const valA = SERVICE_STATUS_ORDER[serviceStatusOf(a)] || 1;
        const valB = SERVICE_STATUS_ORDER[serviceStatusOf(b)] || 1;
        return sortOrder === "desc" ? valB - valA : valA - valB;
      }
      return 0;
    });

    return result;
  }, [services, activeTab, searchQuery, sortBy, sortOrder]);

  const statusCounts = useMemo(() => {
    const counts: Record<"ALL" | ServiceStatus, number> = {
      ALL: services.length,
      ACTIVE: 0,
      TESTING: 0,
      DRAFT: 0,
      SUSPENDED: 0,
      REVOKED: 0,
      INACTIVE: 0,
      ARCHIVED: 0,
    };
    for (const s of services) counts[serviceStatusOf(s)] += 1;
    return counts;
  }, [services]);

  const paginatedServices = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredServices.slice(start, start + pageSize);
  }, [filteredServices, currentPage, pageSize]);

  return (
    <div className="space-y-8">
      {/* Header and Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Registered Services</h1>
          <p className="text-sm text-slate-400">
            Define target microservices, enforce rate-limiting, and assign tier access.
          </p>
        </div>
        <Button onClick={handleOpenCreate} className="flex items-center space-x-2">
          <FontAwesomeIcon icon={faPlus} className="h-4 w-4" />
          <span>Register New Service</span>
        </Button>
      </div>

      {/* View Tabs & Search / Sort Filter Bar */}
      <div className="space-y-3">
        {/* View Tabs */}
        <div className="flex items-center space-x-1 border-b border-slate-800 pb-2 overflow-x-auto">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center space-x-1.5 ${
                activeTab === tab.key
                  ? `${tab.activeClass} text-white shadow-sm`
                  : "text-slate-400 hover:text-white hover:bg-slate-800/50"
              }`}
            >
              <span>{tab.label}</span>
              <span className="rounded-full bg-slate-950/60 px-1.5 py-0.2 text-[10px] font-mono">
                {statusCounts[tab.key]}
              </span>
            </button>
          ))}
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
              placeholder="Search services by name, slug, or description..."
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
                <option value="name_asc">Name: A to Z</option>
                <option value="name_desc">Name: Z to A</option>
                <option value="status_asc">Status: Active First</option>
                <option value="status_desc">Status: Archived First</option>
                <option value="rpm_desc">RPM Limit: Highest First</option>
                <option value="rpm_asc">RPM Limit: Lowest First</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <SkeletonServiceGrid count={3} />
      ) : services.length === 0 ? (
        <Card className="text-center py-12">
          <FontAwesomeIcon icon={faWaveSquare} className="mx-auto h-12 w-12 text-slate-600 mb-3" />
          <CardTitle>No Services Registered</CardTitle>
          <CardDescription className="mt-1">
            Create your first protected service to start issuing API tokens.
          </CardDescription>
          <Button onClick={handleOpenCreate} className="mt-4">
            Register Service
          </Button>
        </Card>
      ) : filteredServices.length === 0 ? (
        <Card className="text-center py-12">
          <FontAwesomeIcon icon={faLayerGroup} className="mx-auto h-12 w-12 text-slate-600 mb-3" />
          <CardTitle>No Matching Services</CardTitle>
          <CardDescription className="mt-1">
            Try adjusting your search query or status filter.
          </CardDescription>
          <Button
            variant="secondary"
            onClick={() => {
              setSearchQuery("");
              setActiveTab("ALL");
            }}
            className="mt-4"
          >
            Clear Filters
          </Button>
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {paginatedServices.map((service) => (
              <Card key={service.id} className="relative flex flex-col justify-between">
                <div>
                  <CardHeader>
                    <div>
                      <div className="flex items-center space-x-2">
                        <CardTitle>{service.name}</CardTitle>
                      </div>
                      <code className="text-xs text-indigo-400 bg-indigo-950/60 px-1.5 py-0.5 rounded font-mono">
                        {service.slug}
                      </code>
                      {service.hostedSlug && (
                        <a
                          href={`https://${service.hostedSlug}.playground.daywalker.host`}
                          target="_blank"
                          rel="noreferrer"
                          className="block text-xs text-slate-400 hover:text-white font-mono mt-1"
                        >
                          {service.hostedSlug}.playground.daywalker.host
                        </a>
                      )}
                    </div>
                    <div className="flex items-center space-x-1.5">
                      {service.isExclusiveTier && (
                        <span className="rounded-full bg-amber-950/80 text-amber-300 border border-amber-800 px-2 py-0.5 text-[10px] font-semibold">
                          EXCLUSIVE
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                          STATUS_BADGES[serviceStatusOf(service)].className
                        }`}
                      >
                        {STATUS_BADGES[serviceStatusOf(service)].label}
                      </span>
                    </div>
                  </CardHeader>

                  <p className="text-xs text-slate-400 mb-4 leading-relaxed min-h-[32px]">
                    {service.description || "No description provided."}
                  </p>

                  {/* Quota and Limits */}
                  <div className="grid grid-cols-2 gap-2 text-xs border-y border-slate-800/80 py-3 mb-3">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">
                        Max Keys / User
                      </span>
                      <span className="font-semibold text-slate-200 mt-0.5 flex items-center space-x-1">
                        <FontAwesomeIcon icon={faKey} className="h-3.5 w-3.5 text-indigo-400" />
                        <span>{service.maxTokensPerUser || 5} keys</span>
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">
                        Rate Limit
                      </span>
                      <span className="font-semibold text-slate-200 mt-0.5 flex items-center space-x-1">
                        <FontAwesomeIcon icon={faGauge} className="h-3.5 w-3.5 text-indigo-400" />
                        <span>{service.rateLimitPerMinute} req/min · {service.rateLimitPerHour} req/hr</span>
                      </span>
                    </div>
                  </div>

                  {/* Attached Tiers */}
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold mb-1">
                      Available in Tiers
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {service.tiers && service.tiers.length > 0 ? (
                        service.tiers.map((t) => (
                          <span
                            key={t.id}
                            className="rounded bg-indigo-950/60 border border-indigo-800/80 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300"
                          >
                            <FontAwesomeIcon icon={faWandMagicSparkles} className="h-2.5 w-2.5 inline mr-1" />
                            {t.name}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-slate-500 italic">All default tiers</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-1.5">
                    {/* Status Toggles */}
                    {serviceStatusOf(service) === "DRAFT" || serviceStatusOf(service) === "TESTING" ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            if (confirm(`Publish '${service.name}'? It becomes visible to all users and validates for every token.`)) {
                              handleToggleServiceStatus(service, "ACTIVE");
                            }
                          }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/40"
                        >
                          <FontAwesomeIcon icon={faRocket} className="h-3 w-3 mr-1" />
                          Publish
                        </Button>
                        {serviceStatusOf(service) === "DRAFT" ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleServiceStatus(service, "TESTING")}
                            className="text-xs text-amber-400 hover:text-amber-300 hover:bg-amber-950/40"
                          >
                            Start Testing
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleServiceStatus(service, "DRAFT")}
                            className="text-xs text-slate-400 hover:text-slate-300 hover:bg-slate-800/60"
                          >
                            Back to Draft
                          </Button>
                        )}
                      </>
                    ) : service.isArchived || service.status === "ARCHIVED" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleToggleServiceStatus(service, "ACTIVE")}
                        className="text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/40"
                      >
                        Restore
                      </Button>
                    ) : !service.isActive || service.status === "INACTIVE" ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleServiceStatus(service, "ACTIVE")}
                          className="text-xs text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/40"
                        >
                          Activate
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleServiceStatus(service, "ARCHIVED")}
                          className="text-xs text-purple-400 hover:text-purple-300 hover:bg-purple-950/40"
                        >
                          Archive
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleServiceStatus(service, "INACTIVE")}
                          className="text-xs text-amber-400 hover:text-amber-300 hover:bg-amber-950/40"
                        >
                          Deactivate
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleServiceStatus(service, "ARCHIVED")}
                          className="text-xs text-purple-400 hover:text-purple-300 hover:bg-purple-950/40"
                        >
                          Archive
                        </Button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center space-x-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenEdit(service)}
                      className="text-xs"
                    >
                      <FontAwesomeIcon icon={faGear} className="mr-1.5 h-3.5 w-3.5" />
                      Configure
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteService(service.id)}
                      className="text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/30"
                      title="Soft delete service"
                    >
                      <FontAwesomeIcon icon={faTrashCan} className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {/* Pagination Controls */}
          {filteredServices.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4">
              <Pagination
                currentPage={currentPage}
                totalItems={filteredServices.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                pageSizeOptions={[15, 30, 50, 100]}
                itemLabel="services"
              />
            </div>
          )}
        </div>
      )}

      {/* CREATE SERVICE MODAL */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Register Protected Service"
      >
        <form onSubmit={handleCreateService} className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Service Name <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={handleNameChange}
              placeholder="e.g. Fast Geo IP API"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Service Slug (Unique identifier for validation calls){" "}
              <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value)}
              placeholder="e.g. fast-geo-ip"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-indigo-400 font-mono focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Description (Optional)
            </label>
            <textarea
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Brief description of this service and who should use it..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Rate Limit / Minute
              </label>
              <input
                type="number"
                min="1"
                required
                value={newRpm}
                onChange={(e) => setNewRpm(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Rate Limit / Hour
              </label>
              <input
                type="number"
                min="1"
                required
                value={newRph}
                onChange={(e) => setNewRph(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Service Lifecycle Status
            </label>
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as ServiceStatus)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Max API Keys Per User
            </label>
            <input
              type="number"
              min="1"
              max="50"
              required
              value={newMaxTokens}
              onChange={(e) => setNewMaxTokens(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Restricts the maximum number of active API keys a single user can create for this service.
            </p>
          </div>

          {/* Tier Exclusivity and Assignments */}
          <div className="space-y-3 border-t border-slate-800 pt-3">
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="createExclusive"
                checked={newIsExclusive}
                onChange={(e) => setNewIsExclusive(e.target.checked)}
                className="rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
              />
              <label htmlFor="createExclusive" className="text-xs font-semibold text-slate-200">
                Exclusive Tier Service (Only available to specific tiers)
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Assign to Billing Tiers:
              </label>
              <div className="grid grid-cols-2 gap-2 max-h-32 overflow-y-auto p-1 bg-slate-950 border border-slate-800 rounded-lg">
                {tiers.map((tier) => (
                  <label
                    key={tier.id}
                    className="flex items-center space-x-2 p-1.5 rounded hover:bg-slate-900 cursor-pointer text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={newTierIds.includes(tier.id)}
                      onChange={() => toggleTierSelection(tier.id, true)}
                      className="rounded border-slate-700 bg-slate-900 text-indigo-600 h-3.5 w-3.5"
                    />
                    <span className="text-slate-200 truncate">{tier.name}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Register Service
            </Button>
          </div>
        </form>
      </Modal>

      {/* EDIT SERVICE MODAL */}
      {editingService && (
        <Modal
          isOpen={true}
          onClose={() => setEditingService(null)}
          title={`Configure: ${editingService.name}`}
        >
          <form onSubmit={handleUpdateService} className="space-y-4">
            {errorMsg && (
              <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-200">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Service Name
              </label>
              <input
                type="text"
                required
                value={editingService.name}
                onChange={(e) =>
                  setEditingService({ ...editingService, name: e.target.value })
                }
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Service Slug
              </label>
              <input
                type="text"
                required
                value={editingService.slug}
                onChange={(e) =>
                  setEditingService({ ...editingService, slug: e.target.value })
                }
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-indigo-400 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={editingService.description || ""}
                onChange={(e) =>
                  setEditingService({ ...editingService, description: e.target.value })
                }
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Rate Limit / Minute
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editingService.rateLimitPerMinute}
                  onChange={(e) =>
                    setEditingService({
                      ...editingService,
                      rateLimitPerMinute: Number(e.target.value),
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Rate Limit / Hour
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editingService.rateLimitPerHour}
                  onChange={(e) =>
                    setEditingService({
                      ...editingService,
                      rateLimitPerHour: Number(e.target.value),
                    })
                  }
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Max API Keys Per User
              </label>
              <input
                type="number"
                min="1"
                max="50"
                required
                value={editingService.maxTokensPerUser || 5}
                onChange={(e) =>
                  setEditingService({
                    ...editingService,
                    maxTokensPerUser: Number(e.target.value),
                  })
                }
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Service Lifecycle Status
              </label>
              <select
                value={serviceStatusOf(editingService)}
                onChange={(e) => {
                  const val = e.target.value as ServiceStatus;
                  setEditingService({
                    ...editingService,
                    status: val,
                    isActive: val !== "INACTIVE" && val !== "ARCHIVED",
                    isArchived: val === "ARCHIVED",
                  });
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3 border-t border-slate-800 pt-3">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="editExclusive"
                  checked={editingService.isExclusiveTier}
                  onChange={(e) =>
                    setEditingService({ ...editingService, isExclusiveTier: e.target.checked })
                  }
                  className="rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                />
                <label htmlFor="editExclusive" className="text-xs font-semibold text-slate-200">
                  Exclusive Tier Service
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Available in Tiers:
                </label>
                <div className="grid grid-cols-2 gap-2 max-h-32 overflow-y-auto p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {tiers.map((tier) => (
                    <label
                      key={tier.id}
                      className="flex items-center space-x-2 p-1.5 rounded hover:bg-slate-900 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={editTierIds.includes(tier.id)}
                        onChange={() => toggleTierSelection(tier.id, false)}
                        className="rounded border-slate-700 bg-slate-900 text-indigo-600 h-3.5 w-3.5"
                      />
                      <span className="text-slate-200 truncate">{tier.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end space-x-3 pt-4 border-t border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingService(null)}
              >
                Cancel
              </Button>
              <Button type="submit" isLoading={isSubmitting}>
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
