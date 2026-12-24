import prisma from "../prisma";
import { loadLicenseConfig, type LicenseConfig } from "./config";
import type { LicenseDeps } from "./router";

let configPromise: Promise<LicenseConfig> | null = null;

/** The production dependencies: the shared Prisma client and the configuration from Secrets Manager. */
export async function licenseDeps(): Promise<LicenseDeps> {
  configPromise ??= loadLicenseConfig().catch((err) => {
    configPromise = null;
    throw err;
  });
  return { db: prisma, config: await configPromise };
}
