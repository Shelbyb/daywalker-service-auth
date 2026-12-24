import prisma from "../prisma";
import { loadLicenseConfig } from "./config";
import { dispatchDue, upgradeLegacyWebhookSecrets } from "./webhooks";

let legacySecretsChecked = false;

/** Sends queued outbound webhooks every few seconds. Started from instrumentation.ts. */
export function startLicenseWebhookDispatcher(): void {
  const timer = setInterval(async () => {
    try {
      const config = await loadLicenseConfig();
      if (!legacySecretsChecked) {
        await upgradeLegacyWebhookSecrets(prisma, config.webhookEncryptionKey);
        legacySecretsChecked = true;
      }
      await dispatchDue({ db: prisma, config, now: () => new Date() });
    } catch (err) {
      console.error("[License] webhook dispatch failed:", (err as Error).message);
    }
  }, 5000);
  timer.unref();
}
