"use client";

import { useState, useEffect } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faGlobe } from "@fortawesome/free-solid-svg-icons";
import { TokenItem } from "./TokenTable";
import { ServiceCoverageField, type CoverageServiceOption } from "./ServiceCoverageField";

interface EditTokenModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: TokenItem | null;
  /** Services the user can add to the token. */
  services?: CoverageServiceOption[];
  onTokenUpdated: (token: any) => void;
}

export function EditTokenModal({
  isOpen,
  onClose,
  token,
  services = [],
  onTokenUpdated,
}: EditTokenModalProps) {
  const [name, setName] = useState("");
  const [allowedOrigins, setAllowedOrigins] = useState("");
  const [additionalServiceIds, setAdditionalServiceIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (token) {
      setName(token.name || "");
      setAllowedOrigins((token.allowedOrigins || []).join(", "));
      setAdditionalServiceIds((token.additionalServices || []).map((a) => a.serviceId));
      setErrorMsg("");
    }
  }, [token, isOpen]);

  if (!token) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg("Token name is required");
      return;
    }

    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const originsList = allowedOrigins
        .split(/[\n,]+/)
        .map((o) => o.trim())
        .filter(Boolean);

      const originalIds = (token.additionalServices || []).map((a) => a.serviceId).sort();
      const coverageChanged = JSON.stringify(originalIds) !== JSON.stringify([...additionalServiceIds].sort());

      const res = await fetch(`/api/v1/tokens/${token.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          allowedOrigins: originsList,
          // Only sent when changed, so services you've since lost access to don't block other edits
          ...(coverageChanged ? { additionalServiceIds } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to update token");
      }

      onTokenUpdated(data.token);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || "An unexpected error occurred");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit API Token"
      description="Update token name and whitelisted domains or IP addresses."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg && (
          <div className="rounded-lg bg-rose-950/80 border border-rose-800 p-3 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* Read-only token info */}
        <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Target Service:</span>
            <span className="font-medium text-slate-200">
              {token.service?.name || "Service"}{" "}
              <code className="text-indigo-400 font-mono text-[11px]">
                ({token.service?.slug})
              </code>
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Key Prefix:</span>
            <code className="text-[11px] text-slate-300 font-mono bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">
              {token.keyPrefix}
            </code>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">
            Token Name
          </label>
          <input
            type="text"
            required
            placeholder="e.g. Production Microservice / CI/CD Pipeline"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <ServiceCoverageField
          services={services}
          primaryServiceId={token.serviceId}
          selectedIds={additionalServiceIds}
          onChange={setAdditionalServiceIds}
        />

        {/* Whitelisted Domains / IP Addresses */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-semibold text-slate-300 flex items-center space-x-1.5">
              <FontAwesomeIcon icon={faGlobe} className="h-3.5 w-3.5 text-indigo-400" />
              <span>Allowed Callers (IPs, Ranges & Domains)</span>
            </label>
            <span className="text-[10px] text-slate-500">Leave blank to allow any caller</span>
          </div>
          <textarea
            rows={3}
            placeholder="e.g. api.myapp.com, *.myapp.com, 203.0.113.7, 198.51.100.0/24"
            value={allowedOrigins}
            onChange={(e) => setAllowedOrigins(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none font-mono"
          />
          <p className="mt-1 text-[11px] text-slate-400">
            IP addresses, CIDR ranges (<code className="text-indigo-300 font-mono">203.0.113.0/24</code>), domains, or wildcard domains (<code className="text-indigo-300 font-mono">*.myapp.com</code>). Domains count once proven: the request is signed with the domain&apos;s published key (works on any host), or the domain&apos;s DNS points to the IP the request came from. Leave empty to allow any caller.
          </p>
        </div>

        <div className="mt-6 flex justify-end space-x-3 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}
