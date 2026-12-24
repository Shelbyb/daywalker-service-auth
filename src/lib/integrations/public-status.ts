import { getIntegrationStatus, type IntegrationId, type IntegrationState } from "./status";

/**
 * The consumer-facing projection of the admin System Status report.
 *
 * Same source of truth as /api/v1/admin/status, so the two can never disagree, but deliberately
 * coarse: a state per component and nothing else. No hostnames, versions, latencies, account
 * identifiers or raw error text ever reach this payload, because it is served unauthenticated.
 */

export type SubsystemState = "operational" | "degraded" | "down";

export type PublicComponentName = "API" | "Database" | "Cache" | "Email" | "Billing";

export interface PublicComponent {
  name: PublicComponentName;
  state: SubsystemState;
}

export interface PublicStatus {
  status: SubsystemState;
  /** The same state as a number for colour rules: 1 operational, 2 degraded, 3 down. */
  level: 1 | 2 | 3;
  components: PublicComponent[];
  updatedAt: string;
}

/** Only these integrations have a consumer-visible effect, under names that mean something to a consumer. */
const PUBLIC_COMPONENTS: Partial<Record<IntegrationId, PublicComponentName>> = {
  database: "Database",
  valkey: "Cache",
  email: "Email",
  stripe: "Billing",
};

/** `not_configured` is an operator concern, not an outage, so those components are left out entirely. */
const coarse = (state: IntegrationState): SubsystemState | null =>
  state === "not_configured" ? null : state;

const SEVERITY: Record<SubsystemState, number> = { operational: 1, degraded: 2, down: 3 };

const worst = (components: PublicComponent[]): SubsystemState =>
  components.reduce<SubsystemState>((acc, c) => (SEVERITY[c.state] > SEVERITY[acc] ? c.state : acc), "operational");

export async function getPublicStatus(): Promise<PublicStatus> {
  const report = await getIntegrationStatus();

  const components: PublicComponent[] = [
    // Answering at all means the API itself is up.
    { name: "API", state: "operational" },
  ];
  for (const integration of report.integrations) {
    const name = PUBLIC_COMPONENTS[integration.id];
    const state = coarse(integration.state);
    if (name && state) components.push({ name, state });
  }

  const status = worst(components);
  return {
    status,
    level: SEVERITY[status] as 1 | 2 | 3,
    components,
    updatedAt: report.checkedAt,
  };
}
