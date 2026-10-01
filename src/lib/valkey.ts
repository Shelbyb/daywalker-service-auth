import { Valkey } from "iovalkey";

declare global {
  // eslint-disable-next-line no-var
  var valkeyGlobal: Valkey | undefined;
}

// VALKEY_URL is preferred; REDIS_URL is still honoured for existing deployments.
// Use rediss:// (TLS) for DigitalOcean Managed Valkey.
const VALKEY_URL = process.env.VALKEY_URL || process.env.REDIS_URL || "redis://localhost:6379";

function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = "****";
    return parsed.toString();
  } catch {
    return "<valkey>";
  }
}

function createValkeyClient(): Valkey {
  const client = new Valkey(VALKEY_URL, {
    maxRetriesPerRequest: 1,
    retryStrategy(times) {
      if (times > 3) {
        return null; // Stop retrying after 3 attempts
      }
      return Math.min(times * 100, 1000);
    },
    enableOfflineQueue: false,
    lazyConnect: true,
  });

  client.on("ready", () => {
    console.log("[Valkey] Connected successfully to", redactUrl(VALKEY_URL));
  });

  client.on("error", (err) => {
    // Log as warning rather than crashing if Valkey is not running
    if (process.env.NODE_ENV !== "test") {
      console.warn("[Valkey] Connection warning (using in-memory fallback):", err.message);
    }
  });

  // Attempt initial non-blocking connection unless in test environment
  if (process.env.NODE_ENV !== "test") {
    client.connect().catch(() => {
      // Reported via the "error" handler; callers fall back to in-memory limits
    });
  }

  return client;
}

export const valkey = globalThis.valkeyGlobal ?? createValkeyClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.valkeyGlobal = valkey;
}

/**
 * Uses the client's own status rather than a module-level flag: the client is
 * shared via globalThis across separately bundled route modules, and only the
 * module that created it would ever see its connection events.
 */
export function getIsValkeyConnected(): boolean {
  return valkey.status === "ready";
}

export default valkey;
