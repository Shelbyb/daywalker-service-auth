import prisma from "../prisma";
import { loadLicenseConfig } from "./config";
import { dispatchDue } from "./webhooks";

/** Sends queued outbound webhooks every few seconds. Started from instrumentation.ts. */
export function startLicenseWebhookDispatcher(): void {
  const timer = setInterval(async () => {
    try {
      const config = await loadLicenseConfig();
      await dispatchDue({ db: prisma, config, now: () => new Date() });
    } catch (err) {
      console.error("[License] webhook dispatch failed:", (err as Error).message);
    }
  }, 5000);
  timer.unref();
}
