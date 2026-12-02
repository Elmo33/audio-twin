import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RETRY_AFTER_SECONDS, jitter, retryAfterSeconds } from "@/lib/retry";

// Simulates the DB being unreachable for the routes under test. Everything else uses the real modules.
const down = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/db", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/db")>();
  const sql = new Proxy(real.sql, {
    apply(target, self, args) {
      if (down.on) throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
      return Reflect.apply(target, self, args);
    },
  });
  return { sql };
});
vi.spyOn(console, "error").mockImplementation(() => {});

const { GET: cities } = await import("@/app/api/cities/route");

afterEach(() => {
  down.on = false;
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
    expect(res.headers.get("retry-after")).toBe("5");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("city search still works when it's up", async () => {
    const res = await cities(new NextRequest("http://localhost/api/cities?q=lo"));
    expect(res.status).toBe(200);
    expect(Array.isArray(await res.json())).toBe(true);
  });
});
