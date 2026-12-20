/**
 * Fixed-window counter per key. In memory, so each process counts on its own. Run one process per limit
 * key or move the counter to Valkey before scaling out.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number
  ) {}

  /** Returns true when the call is allowed. */
  hit(key: string, now: number = Date.now()): boolean {
    const w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      this.windows.set(key, { start: now, count: 1 });
      return true;
    }
    w.count += 1;
    return w.count <= this.limit;
  }

  reset() {
    this.windows.clear();
  }
}
