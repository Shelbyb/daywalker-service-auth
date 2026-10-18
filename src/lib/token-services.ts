import { dataStore, type ApiTokenData, type ServiceData } from "./data-store";
import { deriveServiceStatus } from "./service-status";

/**
 * One API token can cover several services (its primary `serviceId` plus any
 * `additionalServices`), so a caller that runs e.g. gigpulse and devpulse needs a single
 * set of credentials. These helpers are the one place that decides which of those services
 * a token may actually use right now.
 */

/** Every service id the token covers: the primary first, then the additional ones. */
export function tokenServiceIds(token: Pick<ApiTokenData, "serviceId" | "additionalServices">): string[] {
  return Array.from(new Set([token.serviceId, ...(token.additionalServices ?? []).map((a) => a.serviceId)]));
}

/** Every service the token covers (primary first), loaded if the token record didn't include them. */
export async function listTokenServices(token: ApiTokenData): Promise<ServiceData[]> {
  const byId = new Map<string, ServiceData>();
  if (token.service) byId.set(token.service.id, token.service);
  for (const a of token.additionalServices ?? []) {
    if (a.service) byId.set(a.serviceId, a.service);
  }
  const out: ServiceData[] = [];
  for (const id of tokenServiceIds(token)) {
    const service = byId.get(id) ?? (await dataStore.getServiceById(id));
    if (service) out.push(service);
  }
  return out;
}

export interface UsableServices {
  /** Services the token may use right now (primary first). */
  usable: ServiceData[];
  /** Covered services that are not usable right now, with the reason. */
  excluded: { slug: string; reason: string }[];
}

/**
 * The covered services this token may use right now:
 * - the service must be active and not archived, and not a DRAFT;
 * - a TESTING service is only usable by tokens owned by an administrator;
 * - for a non-admin owner, every *additional* service also needs the owner's current entitlement,
 *   so revoking an entitlement takes the service out of the token without touching the token.
 */
export async function resolveUsableServices(token: ApiTokenData): Promise<UsableServices> {
  const services = await listTokenServices(token);
  const ownerIsAdmin = token.user?.role === "ADMIN";
  const usable: ServiceData[] = [];
  const excluded: { slug: string; reason: string }[] = [];

  for (const service of services) {
    const status = deriveServiceStatus(service);
    if (status === "REVOKED") {
      excluded.push({ slug: service.slug, reason: "revoked" });
    } else if (status === "SUSPENDED") {
      excluded.push({ slug: service.slug, reason: "suspended" });
    } else if (status === "ARCHIVED" || !service.isActive) {
      excluded.push({ slug: service.slug, reason: "inactive" });
    } else if (status === "DRAFT") {
      excluded.push({ slug: service.slug, reason: "draft" });
    } else if (status === "TESTING" && !ownerIsAdmin) {
      excluded.push({ slug: service.slug, reason: "testing" });
    } else if (service.id !== token.serviceId && !ownerIsAdmin && !(await dataStore.hasEntitlement(token.userId, service.id))) {
      excluded.push({ slug: service.slug, reason: "not_entitled" });
    } else {
      usable.push(service);
    }
  }
  return { usable, excluded };
}

/** Most additional services one token can cover. */
export const MAX_ADDITIONAL_SERVICES = 20;

export type ServiceGrantCheck =
  | { ok: true; serviceIds: string[] }
  | { ok: false; status: number; error: string; message: string };

/**
 * Checks that `actor` may put `serviceIds` on a token as additional services. The same rules as
 * issuing a token for the service apply: it must be visible to the actor and live (not archived or
 * inactive), a non-admin needs the entitlement and, for exclusive-tier services, a tier that includes it.
 * Accepts service ids; returns the de-duplicated list with the token's primary service removed.
 */
export async function checkAdditionalServices(
  input: unknown,
  primaryServiceId: string,
  actor: { id: string; role: string }
): Promise<ServiceGrantCheck> {
  if (!Array.isArray(input) || !input.every((v) => typeof v === "string" && v.trim())) {
    return { ok: false, status: 400, error: "Bad Request", message: "additionalServiceIds must be an array of service ids" };
  }
  const ids = Array.from(new Set((input as string[]).map((v) => v.trim()))).filter((id) => id !== primaryServiceId);
  if (ids.length > MAX_ADDITIONAL_SERVICES) {
    return {
      ok: false,
      status: 400,
      error: "Bad Request",
      message: `A token can cover at most ${MAX_ADDITIONAL_SERVICES} additional services`,
    };
  }
  if (ids.length === 0) return { ok: true, serviceIds: [] };

  const isAdmin = actor.role === "ADMIN";
  const user = isAdmin ? null : await dataStore.getUserById(actor.id);
  const tier = isAdmin ? null : ((user as { tier?: { services?: { id: string }[] } } | null)?.tier ?? (await dataStore.getDefaultTier()));
  const tierServiceIds = new Set((tier?.services ?? []).map((s) => s.id));

  for (const id of ids) {
    const service = await dataStore.getServiceById(id);
    if (!service || (!isAdmin && (service.stage ?? "LIVE") !== "LIVE")) {
      return { ok: false, status: 404, error: "Not Found", message: `Service '${id}' not found` };
    }
    if (!service.isActive || service.isArchived) {
      return {
        ok: false,
        status: 400,
        error: "Bad Request",
        message: `Service '${service.name}' is inactive or archived and cannot be added to a token`,
      };
    }
    if (isAdmin) continue;
    if (service.isExclusiveTier && !tierServiceIds.has(service.id)) {
      return {
        ok: false,
        status: 403,
        error: "Forbidden",
        message: `Service '${service.name}' is exclusive to specific billing tiers. Please upgrade your tier to access this service.`,
      };
    }
    if (!(await dataStore.hasEntitlement(actor.id, service.id))) {
      return {
        ok: false,
        status: 403,
        error: "Forbidden",
        message: `You are not entitled to use '${service.name}'. Please contact an administrator or request access.`,
      };
    }
  }
  return { ok: true, serviceIds: ids };
}
