import valkey from "@/lib/valkey";

/** Counts hits for a key within a fixed window. Returns the count after this hit. */
export interface CounterStore {
  incrementWindow(key: string, windowMs: number): Promise<number>;
}

/** Shared counters in Valkey. Every instance sees the same count for a key. */
export const valkeyCounterStore: CounterStore = {
  async incrementWindow(key, windowMs) {
    if (valkey.status !== "ready") throw new Error("valkey not ready");
    const [[, count]] = (await valkey
      .multi()
      .incr(key)
      .pexpire(key, windowMs * 2, "NX")
      .exec()) as unknown as Array<[Error | null, number]>;
    return count;
  },
};

/**
 * Fixed-window rate limiter. Counts are shared through Valkey, so the limit holds across instances.
 * If Valkey is unavailable, the limiter counts in memory for this process only, so requests keep working.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly name: string,
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly store: CounterStore = valkeyCounterStore
  ) {}

  /** Returns true when the call is allowed. */
  async hit(key: string, now: number = Date.now()): Promise<boolean> {
    const bucket = Math.floor(now / this.windowMs);
    try {
      const count = await this.store.incrementWindow(`rl:${this.name}:${bucket}:${key}`, this.windowMs);
      return count <= this.limit;
    } catch {
      return this.hitMemory(key, now);
    }
  }

  private hitMemory(key: string, now: number): boolean {
    const w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }
    w.count += 1;
    return w.count <= this.limit;
  }

  /** Clears the in-memory counters (tests). Shared counters expire on their own. */
  reset() {
    this.windows.clear();
  }
}
