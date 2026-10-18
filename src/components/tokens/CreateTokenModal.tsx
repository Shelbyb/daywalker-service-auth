"use client";

import { useState, useEffect } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { ServiceCoverageField } from "./ServiceCoverageField";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faShieldHalved, faGlobe } from "@fortawesome/free-solid-svg-icons";

interface ServiceOption {
  id: string;
  name: string;
  slug: string;
  maxTokensPerUser?: number;
  activeTokensCount?: number;
}

interface CreateTokenModalProps {
  isOpen: boolean;
  onClose: () => void;
  services: ServiceOption[];
  preSelectedServiceId?: string | null;
  onTokenCreated: (token: any, rawSecret: string, serviceSlug: string) => void;
}

export function CreateTokenModal({
  isOpen,
  onClose,
  services,
  preSelectedServiceId,
  onTokenCreated,
}: CreateTokenModalProps) {
  const [name, setName] = useState("");
  const [serviceId, setServiceId] = useState(preSelectedServiceId || services[0]?.id || "");
  const [expiryDays, setExpiryDays] = useState("never");
  const [customExpiry, setCustomExpiry] = useState("");
  const [allowedOrigins, setAllowedOrigins] = useState("");
  const [additionalServiceIds, setAdditionalServiceIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (preSelectedServiceId) {
      setServiceId(preSelectedServiceId);
    } else if (services[0]?.id && !serviceId) {
      setServiceId(services[0].id);
    }
  }, [preSelectedServiceId, isOpen, services]);

  const currentSelectedServiceId =
    serviceId || preSelectedServiceId || services[0]?.id || "";
  const selectedService = services.find((s) => s.id === currentSelectedServiceId);
  const activeCount = selectedService?.activeTokensCount ?? 0;
  const maxLimit = selectedService?.maxTokensPerUser ?? 5;
  const isLimitReached = selectedService?.activeTokensCount !== undefined && activeCount >= maxLimit;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !currentSelectedServiceId) return;

    setErrorMsg("");
    setIsSubmitting(true);

    try {
      let expiresAt: string | null = null;
      if (expiryDays === "custom") {
        if (!customExpiry) throw new Error("Choose an expiration date");
        // End of the chosen day in the user's local timezone
        expiresAt = new Date(`${customExpiry}T23:59:59`).toISOString();
      } else if (expiryDays !== "never") {
        const d = new Date();
        d.setDate(d.getDate() + parseInt(expiryDays, 10));
        expiresAt = d.toISOString();
      }

      const originsList = allowedOrigins
        .split(/[\n,]+/)
        .map((o) => o.trim())
        .filter(Boolean);

      const res = await fetch("/api/v1/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          serviceId: currentSelectedServiceId,
          expiresAt,
          allowedOrigins: originsList,
          additionalServiceIds: additionalServiceIds.filter((id) => id !== currentSelectedServiceId),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to generate token");
      }

      onTokenCreated(data.token, data.rawSecret, selectedService?.slug || "");
      setName("");
      setAllowedOrigins("");
      setAdditionalServiceIds([]);
      setExpiryDays("never");
      setCustomExpiry("");
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Create New API Token"
      description="Issue a named token for one of your entitled services."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">Token Name</label>
          <input
            type="text"
            required
            placeholder="e.g. Production Microservice / CI/CD Pipeline"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-semibold text-slate-300">Target Service</label>
            {selectedService && (
              <span className="text-[11px] text-slate-400">
                Key Limit: <strong className="text-indigo-300">{maxLimit} per user</strong>
              </span>
            )}
          </div>
          <select
            value={currentSelectedServiceId}
            onChange={(e) => setServiceId(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.slug})
              </option>
            ))}
          </select>
        </div>

        <ServiceCoverageField
          services={services}
          primaryServiceId={currentSelectedServiceId}
          selectedIds={additionalServiceIds}
          onChange={setAdditionalServiceIds}
        />

        {isLimitReached && (
          <div className="flex items-center space-x-2 rounded-lg bg-amber-950/60 border border-amber-800/80 p-3 text-xs text-amber-200">
            <FontAwesomeIcon icon={faShieldHalved} className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              You have reached the maximum token limit ({maxLimit}) for this service. Revoke an old key before issuing a new one.
            </span>
          </div>
        )}

        {/* Caller allowlist: verified against the connecting IP, never request headers */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-semibold text-slate-300 flex items-center space-x-1.5">
              <FontAwesomeIcon icon={faGlobe} className="h-3.5 w-3.5 text-indigo-400" />
              <span>Allowed Callers: IPs, Ranges & Domains (Optional)</span>
            </label>
            <span className="text-[10px] text-slate-500">Leave blank to allow any caller</span>
          </div>
          <input
            type="text"
            placeholder="e.g. api.myapp.com, *.myapp.com, 203.0.113.7, 198.51.100.0/24"
            value={allowedOrigins}
            onChange={(e) => setAllowedOrigins(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none font-mono"
          />
          <p className="mt-1 text-[11px] text-slate-400">
            IP addresses, CIDR ranges (<code className="text-indigo-300 font-mono">203.0.113.0/24</code>), domains, or wildcard domains (<code className="text-indigo-300 font-mono">*.myapp.com</code>). Domains count once proven: the request is signed with the domain&apos;s published key (works on any host), or the domain&apos;s DNS points to the IP the request came from. Leave empty to allow any caller.
          </p>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">Expiration</label>
          <select
            value={expiryDays}
            onChange={(e) => setExpiryDays(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          >
            <option value="never">No Expiration (Never)</option>
            <option value="30">30 Days</option>
            <option value="90">90 Days</option>
            <option value="365">1 Year</option>
            <option value="custom">Custom date…</option>
          </select>
          {expiryDays === "custom" && (
            <input
              type="date"
              required
              min={new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}
              max={new Date(Date.now() + 5 * 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}
              value={customExpiry}
              onChange={(e) => setCustomExpiry(e.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none [color-scheme:dark]"
            />
          )}
        </div>

        <div className="mt-6 flex justify-end space-x-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSubmitting} disabled={isLimitReached}>
            Generate API Token
          </Button>
        </div>
      </form>
    </Modal>
  );
}
