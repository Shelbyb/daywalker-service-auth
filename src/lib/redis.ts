import Redis from "ioredis";

declare global {
  // eslint-disable-next-line no-var
  var redisGlobal: Redis | undefined;
}

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

let isRedisConnected = false;

function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = "****";
    return parsed.toString();
  } catch {
    return "<redis>";
  }
}

function createRedisClient(): Redis {
  const client = new Redis(REDIS_URL, {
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

  client.on("connect", () => {
    isRedisConnected = true;
    console.log("[Redis] Connected successfully to", redactUrl(REDIS_URL));
  });

  client.on("error", (err) => {
    isRedisConnected = false;
    // Log as warning rather than crashing if Redis is not running
    if (process.env.NODE_ENV !== "test") {
      console.warn("[Redis] Connection warning (using in-memory fallback):", err.message);
    }
  });

  client.on("close", () => {
    isRedisConnected = false;
  });

  // Attempt initial non-blocking connection unless in test environment
  if (process.env.NODE_ENV !== "test") {
    client.connect().catch(() => {
      isRedisConnected = false;
    });
  }

  return client;
}

export const redis = globalThis.redisGlobal ?? createRedisClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.redisGlobal = redis;
}

export function getIsRedisConnected(): boolean {
  return isRedisConnected && redis.status === "ready";
}

// In-memory fallback storage
const memoryStore = new Map<string, { value: string; expiresAt?: number }>();

export const fallbackCache = {
  get: async (key: string): Promise<string | null> => {
    const item = memoryStore.get(key);
    if (!item) return null;
    if (item.expiresAt && item.expiresAt < Date.now()) {
      memoryStore.delete(key);
      return null;
    }
    return item.value;
  },
  set: async (key: string, value: string, ttlSeconds?: number): Promise<void> => {
    const expiresAt = ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined;
    memoryStore.set(key, { value, expiresAt });
  },
  del: async (key: string): Promise<void> => {
    memoryStore.delete(key);
  },
  flushAll: async (): Promise<void> => {
    memoryStore.clear();
  },
};

export default redis;
