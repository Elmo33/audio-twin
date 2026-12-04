import { afterAll, describe, expect, it, vi } from "vitest";
import { revalidateTag } from "next/cache";

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => {}),
}));

const { sql } = await import("@/lib/db");
const { computeMatchStats, getMatchStats, saveMatchStats } = await import("@/lib/stats");
const { GET: statsCron } = await import("@/app/api/cron/stats/route");

afterAll(async () => {
  await sql`DELETE FROM site_stats`;
});

describe("stored match stats", () => {
  it("pages read nothing until the cron has run, then exactly what it stored", async () => {
    await sql`DELETE FROM site_stats`;
    expect(await getMatchStats()).toBeNull();

    const saved = await saveMatchStats();
    expect(saved).toEqual(await computeMatchStats());
    expect(await getMatchStats()).toEqual(saved);
    expect(revalidateTag).toHaveBeenCalledWith("match-stats", { expire: 0 });
  });

  it("keeps a single row however often it runs", async () => {
    await saveMatchStats();
    await saveMatchStats();
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM site_stats`;
    expect(n).toBe(1);
  });

  it("the cron route needs the cron secret", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await statsCron(new Request("http://x/api/cron/stats"))).status).toBe(401);
    const ok = await statsCron(new Request("http://x/api/cron/stats", { headers: { authorization: "Bearer s3cret" } }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).ok).toBe(true);
    vi.unstubAllEnvs();
  });
});
