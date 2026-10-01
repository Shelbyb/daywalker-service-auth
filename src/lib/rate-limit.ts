import { valkey, getIsValkeyConnected } from "./valkey";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  reset: number; // Unix timestamp in seconds when the window resets
  retryAfter?: number; // Seconds until next permitted request if blocked
}

// In-memory sliding window fallback store
const inMemorySlidingWindows = new Map<string, number[]>();

// Periodically clean up old memory entries
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of inMemorySlidingWindows.entries()) {
    const validTimestamps = timestamps.filter((t) => now - t < 3600000);
    if (validTimestamps.length === 0) {
      inMemorySlidingWindows.delete(key);
    } else {
      inMemorySlidingWindows.set(key, validTimestamps);
    }
  }
}, 60000).unref();

/**
 * Sliding window rate limiter for a specific key (service + token/ip).
 *
 * @param identifier Unique key (e.g., `srv:serviceSlug:token:tokenId`)
 * @param limit Maximum allowed requests in the window
 * @param windowSeconds Window duration in seconds (default: 60)
 */
export async function checkRateLimit(
  identifier: string,
  limit: number,
  windowSeconds: number = 60
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const clearBefore = now - windowMs;
  const resetTimestamp = Math.ceil((now + windowMs) / 1000);

  // If Valkey is connected, use a sorted-set sliding window
  if (getIsValkeyConnected()) {
    try {
      const key = `ratelimit:${identifier}`;
      const multi = valkey.multi();

      // Remove entries older than the window
      multi.zremrangebyscore(key, "-inf", clearBefore);
      // Add current request timestamp
      multi.zadd(key, now, `${now}-${Math.random()}`);
      // Count total entries in the window
      multi.zcard(key);
      // Set expiration on the key
      multi.expire(key, windowSeconds + 5);

      const results = await multi.exec();
      if (results && results[2] && results[2][1] !== null) {
        const count = results[2][1] as number;
        const allowed = count <= limit;
        const remaining = Math.max(0, limit - count);

        return {
          allowed,
          limit,
          remaining,
          reset: resetTimestamp,
          retryAfter: allowed ? undefined : Math.ceil(windowSeconds),
        };
      }
    } catch (err) {
      console.warn("[RateLimit] Valkey error, falling back to in-memory:", (err as Error).message);
    }
  }

  // In-memory fallback sliding window
  const key = `ratelimit:${identifier}`;
  const existingTimestamps = inMemorySlidingWindows.get(key) || [];
  const validTimestamps = existingTimestamps.filter((t) => t > clearBefore);

  validTimestamps.push(now);
  inMemorySlidingWindows.set(key, validTimestamps);

  const count = validTimestamps.length;
  const allowed = count <= limit;
  const remaining = Math.max(0, limit - count);

  return {
    allowed,
    limit,
    remaining,
    reset: resetTimestamp,
    retryAfter: allowed ? undefined : Math.ceil(windowSeconds),
  };
}
