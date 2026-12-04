import { afterEach, describe, expect, it, vi } from "vitest";

// Real database by default; `down.on` simulates it being unreachable.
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
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.spyOn(console, "error").mockImplementation(() => {});

const { GET } = await import("@/app/api/health/route");

afterEach(() => {
  down.on = false;
  vi.unstubAllEnvs();
});

describe("/api/health", () => {
  it("reports the database as reachable and the deployed commit", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc123");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toMatchObject({ ok: true, db: true, commit: "abc123" });
  });

  it("answers 503 when the database is down, so the smoke test fails", async () => {
    down.on = true;
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, db: false, error: "unavailable" });
  });
});
