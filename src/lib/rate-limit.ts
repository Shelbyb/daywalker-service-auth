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

export interface RateLimitWindow {
  /** Label used in responses, e.g. "minute" or "hour". */
  name: string;
  /** Stored separately per window, e.g. `srv:slug:tok:id` and `srv:slug:tok:id:hour`. */
  identifier: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitWindowResult extends RateLimitResult {
  name: string;
  /** True when this window is the reason the request was refused. */
  exceeded: boolean;
}

export interface MultiWindowResult {
  allowed: boolean;
  windows: RateLimitWindowResult[];
  /** Seconds until every exceeded window has room again (only when refused). */
  retryAfter?: number;
}

/**
 * Check several sliding windows (e.g. per-minute and per-hour) for one request, atomically.
 * The request is recorded in every window only if *all* of them have room, so requests
 * refused by one window don't use up another (a client retrying while over its per-minute
 * limit doesn't burn its hourly budget).
 *
 * Valkey ZSET members score = request time (ms). Returns per window: count after this
 * request, and the score of the entry that has to expire before the window frees up.
 */
const MULTI_WINDOW_SCRIPT = `
local now = tonumber(ARGV[1])
local member = ARGV[2]
local counts, limits, windows = {}, {}, {}
local allowed = 1
for i = 1, #KEYS do
  windows[i] = tonumber(ARGV[1 + i * 2])
  limits[i] = tonumber(ARGV[2 + i * 2])
  redis.call('ZREMRANGEBYSCORE', KEYS[i], '-inf', now - windows[i])
  counts[i] = redis.call('ZCARD', KEYS[i])
  if counts[i] >= limits[i] then allowed = 0 end
end
local out = { allowed }
for i = 1, #KEYS do
  if allowed == 1 then
    redis.call('ZADD', KEYS[i], now, member)
    counts[i] = counts[i] + 1
  end
  redis.call('PEXPIRE', KEYS[i], windows[i] + 5000)
  local idx = 0
  if allowed == 0 and counts[i] >= limits[i] then idx = counts[i] - limits[i] end
  local entry = redis.call('ZRANGE', KEYS[i], idx, idx, 'WITHSCORES')
  table.insert(out, counts[i])
  table.insert(out, entry[2] or '')
end
return out
`;

function summarize(
  windows: RateLimitWindow[],
  allowed: boolean,
  counts: number[],
  freeAtMs: (number | null)[],
  now: number
): MultiWindowResult {
  const results = windows.map((w, i): RateLimitWindowResult => {
    const exceeded = !allowed && counts[i] >= w.limit;
    const freeAt = freeAtMs[i] !== null ? (freeAtMs[i] as number) + w.windowSeconds * 1000 : now + w.windowSeconds * 1000;
    const retryAfter = Math.max(1, Math.ceil((freeAt - now) / 1000));
    return {
      name: w.name,
      allowed: !exceeded,
      exceeded,
      limit: w.limit,
      remaining: Math.max(0, w.limit - counts[i]),
      // When the oldest counted request leaves the window (i.e. remaining goes up)
      reset: Math.ceil(freeAt / 1000),
      retryAfter: exceeded ? retryAfter : undefined,
    };
  });
  const retryAfter = allowed ? undefined : Math.max(...results.filter((r) => r.exceeded).map((r) => r.retryAfter ?? 1));
  return { allowed, windows: results, retryAfter };
}

export async function checkRateLimitWindows(windows: RateLimitWindow[]): Promise<MultiWindowResult> {
  const now = Date.now();
  const keys = windows.map((w) => `ratelimit:${w.identifier}`);

  if (getIsValkeyConnected()) {
    try {
      const args = [String(now), `${now}-${Math.random()}`];
      for (const w of windows) args.push(String(w.windowSeconds * 1000), String(w.limit));
      const raw = (await valkey.eval(MULTI_WINDOW_SCRIPT, keys.length, ...keys, ...args)) as (number | string)[];
      const counts: number[] = [];
      const freeAt: (number | null)[] = [];
      for (let i = 0; i < windows.length; i++) {
        counts.push(Number(raw[1 + i * 2]));
        const score = raw[2 + i * 2];
        freeAt.push(score === "" || score === null || score === undefined ? null : Number(score));
      }
      return summarize(windows, Number(raw[0]) === 1, counts, freeAt, now);
    } catch (err) {
      console.warn("[RateLimit] Valkey error, falling back to in-memory:", (err as Error).message);
    }
  }

  // In-memory fallback with the same semantics
  const lists = keys.map((key, i) => {
    const valid = (inMemorySlidingWindows.get(key) || []).filter((t) => t > now - windows[i].windowSeconds * 1000);
    inMemorySlidingWindows.set(key, valid);
    return valid;
  });
  const allowed = lists.every((list, i) => list.length < windows[i].limit);
  if (allowed) lists.forEach((list) => list.push(now));
  const counts = lists.map((l) => l.length);
  const freeAt = lists.map((list, i) => {
    if (list.length === 0) return null;
    const idx = !allowed && list.length >= windows[i].limit ? list.length - windows[i].limit : 0;
    return list[idx];
  });
  return summarize(windows, allowed, counts, freeAt, now);
}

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

/** Clears the in-memory fallback counters. For tests only: production counters live in Valkey and expire on their own. */
export function resetRateLimitsForTests() {
  inMemorySlidingWindows.clear();
}
