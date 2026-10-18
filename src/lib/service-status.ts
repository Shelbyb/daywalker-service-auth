/**
 * Single source of truth for mapping a service's stored flags (isActive, isArchived, stage)
 * to the user-facing status, and back.
 *
 * Precedence: ARCHIVED > DRAFT > TESTING > ACTIVE | INACTIVE
 */

export type ServiceStage = "DRAFT" | "TESTING" | "LIVE";
export type ServiceStatus = "ACTIVE" | "INACTIVE" | "ARCHIVED" | "DRAFT" | "TESTING" | "SUSPENDED" | "REVOKED";
export const SERVICE_STATUSES: readonly ServiceStatus[] = ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING", "SUSPENDED", "REVOKED"];

interface ServiceFlags {
  isActive?: boolean | null;
  isArchived?: boolean | null;
  stage?: ServiceStage | string | null;
  status?: string | null;
  revokedAt?: Date | string | null;
}

export function isServiceStatus(value: unknown): value is ServiceStatus {
  return typeof value === "string" && (SERVICE_STATUSES as readonly string[]).includes(value);
}

export function deriveServiceStatus(s: ServiceFlags): ServiceStatus {
  if (s.revokedAt || s.status === "REVOKED") return "REVOKED";
  if (s.status === "SUSPENDED") return "SUSPENDED";
  if (s.isArchived) return "ARCHIVED";
  if (s.stage === "DRAFT") return "DRAFT";
  if (s.stage === "TESTING") return "TESTING";
  return s.isActive ?? true ? "ACTIVE" : "INACTIVE";
}

export function statusToFields(status: ServiceStatus): {
  isActive: boolean;
  isArchived: boolean;
  stage: ServiceStage;
  status: "ACTIVE" | "SUSPENDED" | "REVOKED";
  revokedAt?: Date | null;
} {
  switch (status) {
    case "REVOKED":
      return { isActive: false, isArchived: false, stage: "LIVE", status: "REVOKED", revokedAt: new Date() };
    case "SUSPENDED":
      return { isActive: false, isArchived: false, stage: "LIVE", status: "SUSPENDED", revokedAt: null };
    case "ARCHIVED":
      return { isActive: false, isArchived: true, stage: "LIVE", status: "ACTIVE", revokedAt: null };
    case "INACTIVE":
      return { isActive: false, isArchived: false, stage: "LIVE", status: "ACTIVE", revokedAt: null };
    case "DRAFT":
      return { isActive: true, isArchived: false, stage: "DRAFT", status: "ACTIVE", revokedAt: null };
    case "TESTING":
      return { isActive: true, isArchived: false, stage: "TESTING", status: "ACTIVE", revokedAt: null };
    case "ACTIVE":
    default:
      return { isActive: true, isArchived: false, stage: "LIVE", status: "ACTIVE", revokedAt: null };
  }
}

/** Non-admins only ever see LIVE services; DRAFT and TESTING are admin-only. */
export function isServiceVisibleTo(service: ServiceFlags, role: string | undefined | null): boolean {
  if (role === "ADMIN") return true;
  return (service.stage ?? "LIVE") === "LIVE" && !service.revokedAt && service.status !== "REVOKED";
}

/** Sort weight used for `sortBy=status`. */
export const SERVICE_STATUS_ORDER: Record<ServiceStatus, number> = {
  ACTIVE: 1,
  TESTING: 2,
  DRAFT: 3,
  SUSPENDED: 4,
  REVOKED: 5,
  INACTIVE: 6,
  ARCHIVED: 7,
};
