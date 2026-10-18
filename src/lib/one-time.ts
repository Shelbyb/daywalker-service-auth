import { valkey, getIsValkeyConnected } from "./valkey";

/**
 * Short-lived "seen it" markers shared across instances through Valkey, with an in-process
 * fallback when Valkey is unreachable. Used for single-use signatures and refresh tokens.
 */

const memory = new Map<string, number>();

function memoryLive(key: string, now: number): boolean {
  const exp = memory.get(key);
  return !!exp && exp > now;
}

function memorySet(key: string, ttlSeconds: number, now: number) {
  if (memory.size > 50_000) {
    for (const [k, exp] of memory) if (exp < now) memory.delete(k);
  }
  memory.set(key, now + ttlSeconds * 1000);
}

/** Atomically mark `key`. Returns false when it was already marked (i.e. a replay). */
export async function claimOnce(key: string, ttlSeconds: number): Promise<boolean> {
  if (getIsValkeyConnected()) {
    try {
      return (await valkey.set(key, "1", "EX", ttlSeconds, "NX")) === "OK";
    } catch {
      // fall back to memory
    }
  }
  const now = Date.now();
  if (memoryLive(key, now)) return false;
  memorySet(key, ttlSeconds, now);
  return true;
}

export async function setFlag(key: string, ttlSeconds: number): Promise<void> {
  if (getIsValkeyConnected()) {
    try {
      await valkey.set(key, "1", "EX", ttlSeconds);
      return;
    } catch {
      // fall back to memory
    }
  }
  memorySet(key, ttlSeconds, Date.now());
}

export async function hasFlag(key: string): Promise<boolean> {
  if (getIsValkeyConnected()) {
    try {
      return (await valkey.exists(key)) === 1;
    } catch {
      // fall back to memory
    }
  }
  return memoryLive(key, Date.now());
}
