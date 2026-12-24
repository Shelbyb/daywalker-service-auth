/**
 * Next.js server startup hook. Schedules data-retention cleanup in the Node.js
 * runtime of production servers. Deletes are idempotent, so running on several
 * instances at once is harmless.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Validate critical configuration on server boot
  const { getAppUrl } = await import("./lib/env");
  try {
    getAppUrl();
  } catch (err) {
    console.error("[Config Error]", (err as Error).message);
    throw err;
  }

  // Secrets (Stripe keys, webhook secrets, vendor configs) come from AWS Secrets Manager
  const { initSecretsFromAws } = await import("./lib/secrets");
  await initSecretsFromAws();

  // License service: outbound webhook queue (see lib/license/dispatcher.ts).
  // DISABLE_LICENSE_WEBHOOK_DISPATCH=true keeps this instance from sending; the others still do.
  if (process.env.DISABLE_LICENSE_WEBHOOK_DISPATCH === "true") {
    console.log("[License] Webhook dispatch disabled on this instance");
  } else {
    const { startLicenseWebhookDispatcher } = await import("./lib/license/dispatcher");
    startLicenseWebhookDispatcher();
  }

  if (process.env.NODE_ENV !== "production") return;
  if (process.env.DISABLE_SCHEDULED_MAINTENANCE === "true") return;

  const { pruneOldData } = await import("./lib/maintenance");
  const SIX_HOURS = 6 * 60 * 60 * 1000;

  const run = () =>
    pruneOldData()
      .then((result) => console.log("[Maintenance] Retention cleanup complete", result))
      .catch((err) => console.error("[Maintenance] Retention cleanup failed:", (err as Error).message));

  // First run shortly after boot, then every six hours
  setTimeout(run, 60_000).unref();
  setInterval(run, SIX_HOURS).unref();
}
