import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { buildApp } from "./app";
import { dispatchDue } from "./services/webhooks";

const config = loadConfig();
const db = createDb(config.databaseUrl);
const app = buildApp({ db, config });

// Outbound webhooks: send what is due, every few seconds.
const timer = setInterval(() => {
  dispatchDue({ db, config, now: () => new Date() }).catch((err: unknown) => app.log.error({ err: String(err) }, "webhook dispatch failed"));
}, 5000);
timer.unref();

const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: "0.0.0.0" });
