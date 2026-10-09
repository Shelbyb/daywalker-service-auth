/**
 * Single source of truth for mapping a service's stored flags (isActive, isArchived, stage)
 * to the user-facing status, and back.
 *
 * Precedence: ARCHIVED > DRAFT > TESTING > ACTIVE | INACTIVE
 */

export type ServiceStage = "DRAFT" | "TESTING" | "LIVE";
export type ServiceStatus = "ACTIVE" | "INACTIVE" | "ARCHIVED" | "DRAFT" | "TESTING";
export const SERVICE_STATUSES: readonly ServiceStatus[] = ["ACTIVE", "INACTIVE", "ARCHIVED", "DRAFT", "TESTING"];

interface ServiceFlags {
  isActive?: boolean | null;
  isArchived?: boolean | null;
  stage?: ServiceStage | string | null;
}

export function isServiceStatus(value: unknown): value is ServiceStatus {
  return typeof value === "string" && (SERVICE_STATUSES as readonly string[]).includes(value);
}

export function deriveServiceStatus(s: ServiceFlags): ServiceStatus {
  if (s.isArchived) return "ARCHIVED";
  if (s.stage === "DRAFT") return "DRAFT";
  if (s.stage === "TESTING") return "TESTING";
  return s.isActive ?? true ? "ACTIVE" : "INACTIVE";
}

export function statusToFields(status: ServiceStatus): { isActive: boolean; isArchived: boolean; stage: ServiceStage } {
  switch (status) {
    case "ARCHIVED":
      return { isActive: false, isArchived: true, stage: "LIVE" };
    case "INACTIVE":
      return { isActive: false, isArchived: false, stage: "LIVE" };
    case "DRAFT":
      return { isActive: true, isArchived: false, stage: "DRAFT" };
    case "TESTING":
      return { isActive: true, isArchived: false, stage: "TESTING" };
    case "ACTIVE":
    default:
      return { isActive: true, isArchived: false, stage: "LIVE" };
  }
}

/** Non-admins only ever see LIVE services; DRAFT and TESTING are admin-only. */
export function isServiceVisibleTo(service: ServiceFlags, role: string | undefined | null): boolean {
  if (role === "ADMIN") return true;
  return (service.stage ?? "LIVE") === "LIVE";
}

/** Sort weight used for `sortBy=status`. */
export const SERVICE_STATUS_ORDER: Record<ServiceStatus, number> = {
  ACTIVE: 1,
  TESTING: 2,
  DRAFT: 3,
  INACTIVE: 4,
  ARCHIVED: 5,
};
