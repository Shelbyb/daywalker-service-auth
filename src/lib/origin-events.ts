import prisma from "@/lib/prisma";
import { verifyRequestOrigin, cleanHost, peerAddressFromLoadBalancer, type OriginExpectation, type OriginReport } from "@/lib/request-origin";

/**
 * One record per origin check. Stored so admins can see which hosts and addresses callers claimed, and
 * which address our edge verified, when a check failed or passed.
 *
 * Path of a record:
 *  1. Valkey list `origin:events` (normal case). A job moves them to Postgres every 5 minutes.
 *  2. Valkey down: the record is written straight to Postgres.
 *  3. Postgres down: records stay in Valkey and are moved on a later run. Valkey is capped at
 *     MAX_QUEUED records; beyond that the oldest are dropped and counted in `origin:dropped`.
 * If both are down the record is dropped and a warning is logged. Checks never block a request on this.
 */

export type OriginSurface = "platform" | "hosted" | "application";
export type OriginOutcome = "verified" | "failed";

export type OriginEvent = {
  occurredAt: string; // ISO time
  surface: OriginSurface;
  outcome: OriginOutcome;
  failedChecks: string; // comma-separated, sorted; empty when verified
  /** Host the request says it is for (Host header). Not verified unless the host check passed. */
  claimedHost: string | null;
  /** First X-Forwarded-For entry: the address the caller says it connected from. Not verified. */
  claimedIp: string | null;
  /** Address our load balancer recorded for the connection (the CloudFront edge when verified). */
  verifiedIp: string | null;
  applicationId: string | null;
  /** Route path only; the query string is never stored. */
  path: string;
};

export const QUEUE_KEY = "origin:events";
export const DROPPED_KEY = "origin:dropped";
export const FLUSH_LOCK_KEY = "origin:flush-lock";
export const MAX_QUEUED = 100_000;
export const FLUSH_INTERVAL_MS = 5 * 60 * 1000;
export const RETENTION_DAYS = 90;
const BATCH = 500;

// ---------------------------------------------------------------------------
// Queue and store (replaceable in tests)
// ---------------------------------------------------------------------------

export interface OriginQueue {
  push(record: string): Promise<void>;
  /** Oldest-first slice of up to `count` raw records. */
  peek(count: number): Promise<string[]>;
  /** Removes the first `count` records. */
  drop(count: number): Promise<void>;
  length(): Promise<number>;
  /** Returns true if this caller got the flush lock. */
  tryLock(): Promise<boolean>;
  unlock(): Promise<void>;
  trimToCap(): Promise<void>;
}

export interface OriginStore {
  insert(rows: OriginEvent[]): Promise<void>;
  pruneOlderThan(date: Date): Promise<void>;
}

/** Loaded on first use, so importing this module doesn't open a Valkey connection. */
async function client() {
  return (await import("@/lib/valkey")).default;
}

const valkeyQueue: OriginQueue = {
  async push(record) {
    await (await client()).rpush(QUEUE_KEY, record);
  },
  async peek(count) {
    return (await client()).lrange(QUEUE_KEY, 0, count - 1);
  },
  async drop(count) {
    await (await client()).ltrim(QUEUE_KEY, count, -1);
  },
  async length() {
    return (await client()).llen(QUEUE_KEY);
  },
  async tryLock() {
    return (await (await client()).set(FLUSH_LOCK_KEY, "1", "EX", 240, "NX")) === "OK";
  },
  async unlock() {
    await (await client()).del(FLUSH_LOCK_KEY);
  },
  async trimToCap() {
    const len = await (await client()).llen(QUEUE_KEY);
    if (len > MAX_QUEUED) {
      await (await client()).ltrim(QUEUE_KEY, len - MAX_QUEUED, -1);
      await (await client()).incrby(DROPPED_KEY, len - MAX_QUEUED);
    }
  },
};

const postgresStore: OriginStore = {
  async insert(rows) {
    await prisma.originCheckEvent.createMany({
      data: rows.map((r) => ({
        occurredAt: new Date(r.occurredAt),
        surface: r.surface,
        outcome: r.outcome,
        failedChecks: r.failedChecks,
        claimedHost: r.claimedHost,
        claimedIp: r.claimedIp,
        verifiedIp: r.verifiedIp,
        applicationId: r.applicationId,
        path: r.path,
      })),
    });
  },
  async pruneOlderThan(date) {
    await prisma.originCheckEvent.deleteMany({ where: { occurredAt: { lt: date } } });
  },
};

let queue: OriginQueue = valkeyQueue;
let store: OriginStore = postgresStore;
export function setOriginBackendsForTests(q: OriginQueue | null, s: OriginStore | null): void {
  queue = q ?? valkeyQueue;
  store = s ?? postgresStore;
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

/** Summarises a report into the outcome and the sorted list of failing checks. */
export function outcomeOf(report: OriginReport): { outcome: OriginOutcome; failedChecks: string } {
  const failing = Object.entries(report.checks)
    .filter(([, v]) => v === "fail")
    .map(([k]) => k)
    .sort();
  return { outcome: report.ok ? "verified" : "failed", failedChecks: failing.join(",") };
}

let timerStarted = false;
function startFlushTimer(): void {
  if (timerStarted) return;
  timerStarted = true;
  const t = setInterval(() => void flushOriginEvents(), FLUSH_INTERVAL_MS);
  t.unref();
}

/** Stores one record. Never throws. Returns where it went. */
export async function recordOriginEvent(event: OriginEvent): Promise<"valkey" | "postgres" | "dropped"> {
  startFlushTimer();
  const json = JSON.stringify(event);
  try {
    await queue.push(json);
    await queue.trimToCap().catch(() => undefined);
    return "valkey";
  } catch {
    // Valkey is down: write straight to Postgres
  }
  try {
    await store.insert([event]);
    return "postgres";
  } catch (err) {
    console.warn("[OriginEvents] Valkey and Postgres unavailable, record dropped:", (err as Error).message);
    return "dropped";
  }
}

/**
 * Moves queued records to Postgres in batches. Records stay queued if Postgres fails. Returns how many
 * were moved. Only one run at a time across instances (Valkey lock).
 */
export async function flushOriginEvents(): Promise<number> {
  let locked = false;
  try {
    locked = await queue.tryLock();
  } catch {
    return 0; // Valkey down: nothing to move; new records go straight to Postgres
  }
  if (!locked) return 0;

  let moved = 0;
  try {
    for (;;) {
      const raw = await queue.peek(BATCH);
      if (raw.length === 0) break;
      const rows: OriginEvent[] = [];
      for (const r of raw) {
        try {
          rows.push(JSON.parse(r) as OriginEvent);
        } catch {
          // A malformed record can't be stored; skip it
        }
      }
      if (rows.length > 0) {
        try {
          await store.insert(rows);
        } catch (err) {
          console.warn("[OriginEvents] Postgres unavailable, records kept in Valkey:", (err as Error).message);
          break;
        }
      }
      await queue.drop(raw.length);
      moved += rows.length;
      if (raw.length < BATCH) break;
    }
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000);
    await store.pruneOlderThan(cutoff).catch(() => undefined);
  } finally {
    await queue.unlock().catch(() => undefined);
  }
  return moved;
}

/** How many records are waiting in Valkey, or null if Valkey is unreachable. */
export async function queuedOriginEvents(): Promise<number | null> {
  try {
    return await queue.length();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

/** Expectation for our own host and hosted domains. Used in log-only mode for every /api/ request. */
export function platformOriginExpectation(platformHost: string | null): OriginExpectation {
  const hosts = ["*.daywalker.host"];
  if (platformHost) hosts.unshift(platformHost);
  return { hosts, requireEdgeSecret: true, requireCloudFrontPeer: true };
}

function claimedIpOf(request: Request): string | null {
  const first = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/** Logs the check for a platform or hosted request. Never throws and never changes the response. */
export async function logPlatformOrigin(request: Request, platformHost: string | null): Promise<void> {
  try {
    const claimedHost = cleanHost(request.headers.get("host"));
    const own = cleanHost(platformHost);
    const surface: OriginSurface = claimedHost !== null && claimedHost === own ? "platform" : "hosted";
    const report = await verifyRequestOrigin(request, platformOriginExpectation(platformHost));
    const { outcome, failedChecks } = outcomeOf(report);
    await recordOriginEvent({
      occurredAt: new Date().toISOString(),
      surface,
      outcome,
      failedChecks,
      claimedHost,
      claimedIp: claimedIpOf(request),
      verifiedIp: peerAddressFromLoadBalancer(request),
      applicationId: null,
      path: new URL(request.url).pathname.slice(0, 200),
    });
  } catch (err) {
    console.warn("[OriginEvents] check failed:", (err as Error).message);
  }
}

/** Hostnames an application allows, taken from its registered origins. */
export function allowedHostsOf(allowedOrigins: string[]): string[] {
  const hosts: string[] = [];
  for (const origin of allowedOrigins) {
    try {
      const h = cleanHost(new URL(origin).host);
      if (h) hosts.push(h);
    } catch {
      // malformed origins can't match anything
    }
  }
  return hosts;
}

/**
 * For a REST call to an application: returns a 403 when the application enforces origin and the
 * request fails the check; otherwise null. The record is always stored.
 */
export async function enforceApplicationOrigin(
  request: Request,
  app: { id: string; enforceOrigin: boolean; allowedOrigins: string[] }
): Promise<Response | null> {
  const report = await verifyRequestOrigin(request, {
    hosts: allowedHostsOf(app.allowedOrigins),
    requireEdgeSecret: true,
    requireCloudFrontPeer: true,
  });
  const { outcome, failedChecks } = outcomeOf(report);
  await recordOriginEvent({
    occurredAt: new Date().toISOString(),
    surface: "application",
    outcome,
    failedChecks,
    claimedHost: cleanHost(request.headers.get("host")),
    claimedIp: claimedIpOf(request),
    verifiedIp: peerAddressFromLoadBalancer(request),
    applicationId: app.id,
    path: new URL(request.url).pathname.slice(0, 200),
  });
  if (report.ok || !app.enforceOrigin) return null;
  return Response.json({ error: "Forbidden", message: "Request origin could not be verified" }, { status: 403 });
}

// ---------------------------------------------------------------------------
// Admin reads
// ---------------------------------------------------------------------------

/** Totals and per-day counts from Postgres, for the admin dashboard. Flushes queued records first. */
export async function readOriginSummary(days: number, now: Date = new Date()) {
  await flushOriginEvents();
  const from = new Date(now.getTime() - days * 86_400_000);
  const [totals, daily, queued] = await Promise.all([
    prisma.originCheckEvent.groupBy({
      by: ["surface", "outcome", "failedChecks"],
      where: { occurredAt: { gte: from } },
      _count: { _all: true },
    }),
    prisma.$queryRaw<{ day: string; surface: string; outcome: string; count: bigint }[]>`
      SELECT to_char(date_trunc('day', "occurredAt"), 'YYYY-MM-DD') AS day, surface, outcome, COUNT(*)::bigint AS count
      FROM "origin_check_events"
      WHERE "occurredAt" >= ${from}
      GROUP BY 1, 2, 3
      ORDER BY 1 DESC, 2, 3`,
    queuedOriginEvents(),
  ]);
  return {
    queued,
    totals: totals.map((t) => ({
      surface: t.surface,
      outcome: t.outcome,
      failedChecks: t.failedChecks,
      count: t._count._all,
    })),
    daily: daily.map((d) => ({ day: d.day, surface: d.surface, outcome: d.outcome, count: Number(d.count) })),
  };
}
