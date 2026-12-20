import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert";
import {
  outcomeOf,
  recordOriginEvent,
  flushOriginEvents,
  logPlatformOrigin,
  enforceApplicationOrigin,
  readOriginSummary,
  allowedHostsOf,
  setOriginBackendsForTests,
  QUEUE_KEY,
  type OriginEvent,
  type OriginQueue,
  type OriginStore,
} from "@/lib/origin-events";
import { setRangesForTests, type OriginReport } from "@/lib/request-origin";
import prisma from "@/lib/prisma";

/** In-memory stand-in for the Valkey list. `down` makes every call fail. */
function fakeQueue(opts: { down?: boolean; lockHeld?: boolean } = {}) {
  const items: string[] = [];
  const fail = () => {
    if (opts.down) throw new Error("valkey down");
  };
  const q: OriginQueue & { items: string[] } = {
    items,
    async push(r) {
      fail();
      items.push(r);
    },
    async peek(n) {
      fail();
      return items.slice(0, n);
    },
    async drop(n) {
      fail();
      items.splice(0, n);
    },
    async length() {
      fail();
      return items.length;
    },
    async tryLock() {
      fail();
      return !opts.lockHeld;
    },
    async unlock() {},
    async trimToCap() {},
  };
  return q;
}

function fakeStore(opts: { down?: boolean } = {}) {
  const rows: OriginEvent[] = [];
  const s: OriginStore & { rows: OriginEvent[] } = {
    rows,
    async insert(r) {
      if (opts.down) throw new Error("postgres down");
      rows.push(...r);
    },
    async pruneOlderThan() {},
  };
  return s;
}

const ev = (over: Partial<OriginEvent> = {}): OriginEvent => ({
  occurredAt: "2099-01-02T10:00:00.000Z",
  surface: "platform",
  outcome: "failed",
  failedChecks: "edgeSecret",
  claimedHost: "auth.daywalker.dev",
  claimedIp: "6.6.6.6",
  verifiedIp: "13.33.7.7",
  applicationId: null,
  path: "/api/v1/things",
  ...over,
});

const failed: OriginReport = {
  ok: false,
  checks: { edgeSecret: "fail", cloudFrontPeer: "pass", host: "pass", domainBinding: "skipped", serviceSignature: "skipped" },
  failures: ["edge secret missing or wrong"],
};

afterEach(() => {
  setOriginBackendsForTests(null, null);
  setRangesForTests(null);
  delete process.env.EDGE_SECRET;
});

describe("outcome summary", () => {
  it("lists only the failing checks, sorted", () => {
    const both: OriginReport = {
      ok: false,
      checks: { edgeSecret: "fail", cloudFrontPeer: "fail", host: "pass", domainBinding: "skipped", serviceSignature: "skipped" },
      failures: [],
    };
    assert.deepStrictEqual(outcomeOf(both), { outcome: "failed", failedChecks: "cloudFrontPeer,edgeSecret" });
    assert.deepStrictEqual(outcomeOf({ ok: true, checks: { edgeSecret: "pass" }, failures: [] }), { outcome: "verified", failedChecks: "" });
  });
});

describe("storing a record", () => {
  it("goes to Valkey when it is up", async () => {
    const q = fakeQueue();
    const s = fakeStore();
    setOriginBackendsForTests(q, s);
    assert.strictEqual(await recordOriginEvent(ev()), "valkey");
    assert.strictEqual(q.items.length, 1);
    assert.strictEqual(s.rows.length, 0);
  });

  it("goes straight to Postgres when Valkey is down", async () => {
    const s = fakeStore();
    setOriginBackendsForTests(fakeQueue({ down: true }), s);
    assert.strictEqual(await recordOriginEvent(ev()), "postgres");
    assert.strictEqual(s.rows.length, 1);
  });

  it("is dropped, without throwing, when both are down", async () => {
    setOriginBackendsForTests(fakeQueue({ down: true }), fakeStore({ down: true }));
    assert.strictEqual(await recordOriginEvent(ev()), "dropped");
  });
});

describe("moving queued records to Postgres", () => {
  it("moves records in order and removes them from Valkey once stored", async () => {
    const q = fakeQueue();
    const s = fakeStore();
    setOriginBackendsForTests(q, s);
    await recordOriginEvent(ev({ path: "/a" }));
    await recordOriginEvent(ev({ path: "/b" }));
    assert.strictEqual(await flushOriginEvents(), 2);
    assert.deepStrictEqual(s.rows.map((r) => r.path), ["/a", "/b"]);
    assert.strictEqual(q.items.length, 0);
  });

  it("keeps records in Valkey while Postgres is failing", async () => {
    const q = fakeQueue();
    setOriginBackendsForTests(q, fakeStore({ down: true }));
    await recordOriginEvent(ev());
    assert.strictEqual(await flushOriginEvents(), 0);
    assert.strictEqual(q.items.length, 1, "nothing is lost");
  });

  it("does nothing while another run holds the lock", async () => {
    const q = fakeQueue({ lockHeld: true });
    const s = fakeStore();
    setOriginBackendsForTests(q, s);
    q.items.push(JSON.stringify(ev()));
    assert.strictEqual(await flushOriginEvents(), 0);
    assert.strictEqual(s.rows.length, 0);
  });

  it("skips a malformed record and stores the rest", async () => {
    const q = fakeQueue();
    const s = fakeStore();
    setOriginBackendsForTests(q, s);
    q.items.push("{not json", JSON.stringify(ev({ path: "/ok" })));
    assert.strictEqual(await flushOriginEvents(), 1);
    assert.deepStrictEqual(s.rows.map((r) => r.path), ["/ok"]);
    assert.strictEqual(q.items.length, 0);
  });

  it("uses the Valkey key the design names", () => {
    assert.strictEqual(QUEUE_KEY, "origin:events");
  });
});

describe("what gets recorded for a request", () => {
  it("records the claimed host and IP, the verified IP, and the path without the query string", async () => {
    const q = fakeQueue();
    setOriginBackendsForTests(q, fakeStore());
    setRangesForTests(async () => ({ prefixes: [{ ip_prefix: "13.32.0.0/15", service: "CLOUDFRONT" }] }));
    const req = new Request("https://auth.daywalker.dev/api/v1/things?secret=1", {
      headers: { host: "auth.daywalker.dev", "x-forwarded-for": "6.6.6.6, 13.33.7.7" },
    });
    await logPlatformOrigin(req, "auth.daywalker.dev");
    const stored = JSON.parse(q.items[0]) as OriginEvent;
    assert.strictEqual(stored.surface, "platform");
    assert.strictEqual(stored.outcome, "failed");
    assert.strictEqual(stored.failedChecks, "edgeSecret");
    assert.strictEqual(stored.claimedHost, "auth.daywalker.dev");
    assert.strictEqual(stored.claimedIp, "6.6.6.6");
    assert.strictEqual(stored.verifiedIp, "13.33.7.7");
    assert.strictEqual(stored.path, "/api/v1/things");
    assert.ok(!JSON.stringify(stored).includes("secret=1"));
  });

  it("labels a request on a customer's own host as hosted", async () => {
    const q = fakeQueue();
    setOriginBackendsForTests(q, fakeStore());
    await logPlatformOrigin(new Request("https://shop.example.com/api/v1/x", { headers: { host: "shop.example.com" } }), "auth.daywalker.dev");
    assert.strictEqual((JSON.parse(q.items[0]) as OriginEvent).surface, "hosted");
  });
});

describe("application enforcement", () => {
  const req = () => new Request("https://shop.example.com/api/v1/things", { headers: { host: "shop.example.com" } });
  const app = (enforceOrigin: boolean) => ({ id: "app-1", enforceOrigin, allowedOrigins: ["https://shop.example.com"] });

  it("refuses a failed request only when the application enforces origin, and records either way", async () => {
    const q = fakeQueue();
    setOriginBackendsForTests(q, fakeStore());
    const refused = await enforceApplicationOrigin(req(), app(true));
    assert.strictEqual(refused?.status, 403);
    assert.strictEqual(await enforceApplicationOrigin(req(), app(false)), null);
    assert.strictEqual(q.items.length, 2);
    assert.strictEqual((JSON.parse(q.items[0]) as OriginEvent).applicationId, "app-1");
  });

  it("uses registered origin hosts and ignores malformed ones", () => {
    assert.deepStrictEqual(allowedHostsOf(["https://shop.example.com", "http://localhost:3000", "not a url"]), ["shop.example.com", "localhost"]);
  });
});

describe("stored records, end to end", () => {
  const day = new Date("2099-01-02T12:00:00Z");
  const cleanup = () => prisma.originCheckEvent.deleteMany({ where: { occurredAt: { gte: new Date("2099-01-01T00:00:00Z") } } });
  beforeEach(cleanup);
  afterEach(cleanup);

  it("flushes records to Postgres and reads totals back", async () => {
    const q = fakeQueue();
    setOriginBackendsForTests(q, null); // real Postgres store
    await recordOriginEvent(ev());
    await recordOriginEvent(ev());
    await recordOriginEvent(ev({ outcome: "verified", failedChecks: "" }));
    const summary = await readOriginSummary(3, day);
    const failed = summary.totals.find((t) => t.outcome === "failed");
    assert.strictEqual(failed?.count, 2);
    assert.strictEqual(failed?.failedChecks, "edgeSecret");
    assert.strictEqual(summary.daily.find((d) => d.day === "2099-01-02" && d.outcome === "verified")?.count, 1);
    assert.strictEqual(summary.queued, 0);
  });
});
