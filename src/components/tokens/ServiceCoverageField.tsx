"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLayerGroup } from "@fortawesome/free-solid-svg-icons";

export interface CoverageServiceOption {
  id: string;
  name: string;
  slug: string;
}

interface ServiceCoverageFieldProps {
  /** Every service the user can pick from. */
  services: CoverageServiceOption[];
  /** The token's primary service: always covered, so it isn't listed. */
  primaryServiceId: string;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

/** Pick the other services a single token should also cover (one set of credentials for all of them). */
export function ServiceCoverageField({ services, primaryServiceId, selectedIds, onChange }: ServiceCoverageFieldProps) {
  const others = services.filter((s) => s.id !== primaryServiceId);
  if (others.length === 0) return null;

  const toggle = (id: string) =>
    onChange(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);

  return (
    <div>
      <label className="mb-1 flex items-center space-x-1.5 text-xs font-semibold text-slate-300">
        <FontAwesomeIcon icon={faLayerGroup} className="h-3.5 w-3.5 text-indigo-400" />
        <span>Also cover these services (Optional)</span>
      </label>
      <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 p-2">
        {others.map((s) => (
          <label key={s.id} className="flex cursor-pointer items-center space-x-2 rounded px-1.5 py-1 text-xs text-slate-300 hover:bg-slate-900">
            <input
              type="checkbox"
              checked={selectedIds.includes(s.id)}
              onChange={() => toggle(s.id)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
            />
            <span>{s.name}</span>
            <code className="font-mono text-[11px] text-indigo-400">({s.slug})</code>
          </label>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-slate-400">
        One token and one set of credentials then work for every service you tick, from the same allowed callers. The
        access token Daywalker issues lists all of their slugs.
      </p>
    </div>
  );
}
