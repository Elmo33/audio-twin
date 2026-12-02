import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CITY_SEARCH_DEADLINE_MS, CITY_SEARCH_TIMEOUT_MS, RETRY_AFTER_SECONDS, jitter, retryAfterSeconds } from "@/lib/retry";

// Simulates the DB being unreachable for the routes under test. Everything else uses the real modules.
const down = vi.hoisted(() => ({ on: false, stall: false, bug: false, cancelled: false }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/db")>();
  const sql = new Proxy(real.sql, {
    apply(target, self, args) {
      if (down.on) throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
      // A bug rather than an outage: Postgres rejecting the query itself.
      if (down.bug) throw Object.assign(new Error('syntax error at or near "FROM"'), { code: "42601" });
      // A pooler that stops answering: the query never settles, even once it's cancelled.
      if (down.stall)
        return {
          signal(signal: AbortSignal) {
            signal.addEventListener("abort", () => (down.cancelled = true), { once: true });
            return new Promise(() => {});
          },
        };
      return Reflect.apply(target, self, args);
    },
  });
  return { sql };
});
// The stall test shortens the route's deadline so it doesn't wait the real one out. Every other test
// keeps the real one: a live query can take longer than a few ms on a fresh connection.
const deadline = vi.hoisted(() => ({ ms: 0 }));
vi.mock("@/lib/retry", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/retry")>();
  deadline.ms = real.CITY_SEARCH_DEADLINE_MS;
  return {
    ...real,
    get CITY_SEARCH_DEADLINE_MS() {
      return deadline.ms;
    },
  };
});
vi.mock("@/lib/submit", () => ({
  submitProfiles: vi.fn(async () => {
    throw Object.assign(new Error("write CONNECT_TIMEOUT"), { code: "CONNECT_TIMEOUT" });
  }),
}));
vi.spyOn(console, "error").mockImplementation(() => {});

const { GET: cities } = await import("@/app/api/cities/route");
const { GET: privateLink } = await import("@/app/r/[token]/route");
const { POST: submit } = await import("@/app/api/submit/route");
const realDeadline = deadline.ms;

afterEach(() => {
  down.on = false;
  down.stall = false;
  down.bug = false;
  down.cancelled = false;
  deadline.ms = realDeadline;
});

describe("retry spacing", () => {
  it("reads Retry-After seconds and falls back when it's missing or not a number", () => {
    expect(retryAfterSeconds("7")).toBe(7);
    expect(retryAfterSeconds(null)).toBe(RETRY_AFTER_SECONDS);
    expect(retryAfterSeconds("Wed, 21 Oct 2026 07:28:00 GMT", 5)).toBe(5);
    expect(retryAfterSeconds("0", 5)).toBe(5);
    expect(retryAfterSeconds("99999")).toBe(120);
  });

  it("stretches waits by up to 50% so clients don't retry in lockstep", () => {
    expect(jitter(10, 0)).toBe(10);
    expect(jitter(10, 0.999)).toBe(15);
    expect(jitter(10, 0.5)).toBe(13);
  });
});

describe("when the DB is down", () => {
  it("city search answers 503 with Retry-After and is never cached", async () => {
    down.on = true;
    const res = await cities(new NextRequest("http://localhost/api/cities?q=london"));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe(String(RETRY_AFTER_SECONDS));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("city search answers 503 at its own deadline when the DB stalls, and cancels the query", async () => {
    down.stall = true;
    deadline.ms = 50;
    const res = await cities(new NextRequest("http://localhost/api/cities?q=london"));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe(String(RETRY_AFTER_SECONDS));
    expect(down.cancelled).toBe(true);
  });

  it("city search answers a plain 500 for an error that isn't an outage, so the picker doesn't pause", async () => {
    down.bug = true;
    const res = await cities(new NextRequest("http://localhost/api/cities?q=london"));
    expect(res.status).toBe(500);
    expect(res.headers.get("retry-after")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("the picker waits longer than the route's deadline, so it gets the 503 instead of timing out first", () => {
    expect(CITY_SEARCH_TIMEOUT_MS).toBeGreaterThan(CITY_SEARCH_DEADLINE_MS);
  });

  it("city search still works when it's up", async () => {
    const res = await cities(new NextRequest("http://localhost/api/cities?q=lo"));
    expect(res.status).toBe(200);
    expect(Array.isArray(await res.json())).toBe(true);
  });

  it("a private link that can't be checked answers 503 instead of redirecting home like an invalid one", async () => {
    down.on = true;
    const token = "Zk3QpR7uSECRETtoken000";
    const res = await privateLink(new Request(`http://localhost/r/${token}`), {
      params: Promise.resolve({ token }),
    } as RouteContext<"/r/[token]">);
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("retry-after")).toBe(String(RETRY_AFTER_SECONDS));
    const body = await res.text();
    expect(body).not.toContain(token);
  });

  it("a private link lookup that fails for a reason other than an outage answers 500, without Retry-After", async () => {
    down.bug = true;
    const token = "Zk3QpR7uSECRETtoken000";
    const res = await privateLink(new Request(`http://localhost/r/${token}`), {
      params: Promise.resolve({ token }),
    } as RouteContext<"/r/[token]">);
    expect(res.status).toBe(500);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("retry-after")).toBeNull();
    const body = await res.text();
    expect(body).not.toContain(token);
    expect(body).not.toContain("database");
  });

  it("submit answers 503 with Retry-After instead of an empty 500", async () => {
    const res = await submit(
      new Request("http://localhost/api/submit", {
        method: "POST",
        headers: { origin: "http://localhost", host: "localhost", "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(res.headers.get("retry-after")).toBe(String(RETRY_AFTER_SECONDS));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
