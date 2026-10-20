import { getAppEnv } from "./env";

/**
 * Which build is running. Set APP_VERSION and APP_COMMIT at build time (both are safe to expose:
 * they identify a release, not the infrastructure). Unset values read as "unknown" rather than
 * failing, so the health probe keeps working in development and in tests.
 */
export interface BuildInfo {
  version: string;
  commit: string;
  environment: string;
}

export function getBuildInfo(): BuildInfo {
  return {
    version: process.env.APP_VERSION?.trim() || "unknown",
    commit: (process.env.APP_COMMIT || process.env.SOURCE_COMMIT || "").trim().slice(0, 12) || "unknown",
    environment: getAppEnv(),
  };
}

/** Whole seconds this instance has been serving. */
export const getUptimeSeconds = (): number => Math.floor(process.uptime());
