/**
 * Guards for the privacy-policy split (lib/policy.ts, README "Privacy policy versions"). They fail CI when
 * a change, by a person or an AI, could mix up data from cards under the original 60-day policy (v1) and
 * the current one (v2), or add personal data nobody has reviewed. A failure here is a question to answer,
 * not a test to "fix": each message says what to check. Only change these lists after doing so.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const { sql } = await import("@/lib/db");
const { hashToken } = await import("@/lib/data");

const WEB = fileURLToPath(new URL("..", import.meta.url));

/**
 * Every table, and how its rows go away. A new table must be added here on purpose:
 *  - "card": hangs off users with ON DELETE CASCADE (or SET NULL), so each policy's retention covers it.
 *  - "own-retention": personal data with its own clock in purgeExpired (lib/retention.ts), the same for
 *    both policies, and described in both privacy policies.
 *  - "no-personal-data": counts, cities, cached stats. Nothing that identifies anyone.
 */
const TABLES: Record<string, "card" | "own-retention" | "no-personal-data"> = {
  users: "card",
  profiles: "card",
  confirmations: "card",
  confirmed_pairs: "card",
  dismissals: "card",
  sessions: "card",
  stop_tokens: "card",
  notify_emails: "card",
  perfect_notified: "card",
  story_optins: "card",
  music_checks: "card",
  admin_alerts: "card",
  handoffs: "card",
  visits: "card",
  consents: "card",
  reports: "own-retention",
  notify_addresses: "own-retention",
  rate_limits: "own-retention",
  analytics_daily: "no-personal-data",
  city_reports: "no-personal-data",
  cities: "no-personal-data",
  city_regions: "no-personal-data",
  site_stats: "no-personal-data",
  proof_stats: "no-personal-data",
};

/** Columns on users. A new one is new personal data: the privacy policy has to say what it is and why. */
const USER_COLUMNS = [
  "id", "token_hash", "alias", "contact", "is_adult", "created_at", "campaign", "submit_key_hash", "policy", "last_seen_at",
];

/** The only files that may write users.policy: new cards (submit) and keep / go back (policy). */
const POLICY_WRITERS = ["src/lib/policy.ts", "src/lib/submit.ts"];
/** The only files that may delete cards: retention, keep / go back, and Delete my data. */
const CARD_DELETERS = ["src/lib/policy.ts", "src/lib/retention.ts", "src/app/actions.ts"];

/**
 * Scripts in db/ that use the app's full database access. They predate the split and report totals only.
 * A new script that reads people's data must read the v2.* views with ANALYST_DATABASE_URL instead
 * (db/analyst-role.sql), and stays off this list.
 */
const FULL_ACCESS_SCRIPTS = [
  "backfill-perfect.mjs", "cities-export.mjs", "city-key.mjs", "city-reports.mjs", "city-triage.mjs",
  "extra-cities.mjs", "funnel.mjs", "reports.mjs", "returns.mjs", "seed.mjs", "send-test-email.mjs", "setup.mjs",
  "story-optins.mjs",
];

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|mjs)$/.test(name) ? [path] : [];
  });
const source = files(join(WEB, "src")).map((path) => ({ path: relative(WEB, path), text: readFileSync(path, "utf8") }));

const ALIAS = "data-rules-test";

describe("data rules", () => {
  afterAll(async () => {
    await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
    await sql.end();
  });

  it("knows every table and how its rows go away", async () => {
    const rows = await sql<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')`;
    const unknown = rows.map((r) => r.name).filter((t) => !(t in TABLES));
    expect(
      unknown,
      "New table. Decide how its rows are deleted under both privacy policies (cascade from users, or its own " +
        "clock in lib/retention.ts), describe it in /privacy if it holds personal data, then add it to TABLES.",
    ).toEqual([]);
  });

  it("deletes every row that points at a card together with the card", async () => {
    const fks = await sql<{ tbl: string; action: string }[]>`
      SELECT conrelid::regclass::text AS tbl, confdeltype AS action FROM pg_constraint
      WHERE contype = 'f' AND confrelid = 'users'::regclass`;
    const kept = fks.filter((f) => f.action !== "c" && f.action !== "n").map((f) => f.tbl);
    expect(
      kept,
      "A foreign key to users without ON DELETE CASCADE (or SET NULL) would keep a v1 person's data past 60 days.",
    ).toEqual([]);
    // SET NULL only unlinks the row, so the rest of it needs its own clock.
    for (const f of fks)
      expect(TABLES[f.tbl], `${f.tbl} points at users: "card" in TABLES, or "own-retention" if it's ON DELETE SET NULL`).toBe(
        f.action === "n" ? "own-retention" : "card",
      );
  });

  it("has no unreviewed columns on users", async () => {
    const rows = await sql<{ name: string }[]>`
      SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'users' ORDER BY ordinal_position`;
    expect(
      rows.map((r) => r.name).filter((c) => !USER_COLUMNS.includes(c)),
      "New column on users: say in /privacy what it stores and why, then add it to USER_COLUMNS.",
    ).toEqual([]);
  });

  it("never shows v1 data in a v2.* view", async () => {
    const card = async (policy: 1 | 2) => {
      const [{ id }] = await sql<{ id: string }[]>`
        INSERT INTO users (token_hash, alias, policy)
        VALUES (${hashToken(randomBytes(12).toString("base64url"))}, ${ALIAS}, ${policy}) RETURNING id`;
      return id;
    };
    const [v1, a, b] = [await card(1), await card(2), await card(2)];
    // A v1 card on both ends of every kind of shared row, next to v2-only rows that must still show.
    await sql`INSERT INTO profiles (user_id, kind) VALUES (${v1}, 'me'), (${a}, 'me')`;
    await sql`INSERT INTO visits (user_id, day) VALUES (${v1}, current_date), (${a}, current_date)`;
    for (const t of ["dismissals", "confirmations"])
      await sql`INSERT INTO ${sql(t)} (from_user, to_user) VALUES (${a}, ${v1}), (${v1}, ${a}), (${a}, ${b})`;
    await sql`INSERT INTO confirmed_pairs (user_a, user_b) VALUES (${a < v1 ? a : v1}, ${a < v1 ? v1 : a}), (${a < b ? a : b}, ${a < b ? b : a})`;

    const views = await sql<{ name: string }[]>`SELECT table_name AS name FROM information_schema.views WHERE table_schema = 'v2'`;
    expect(views.length).toBeGreaterThan(0);
    for (const { name } of views) {
      const rows = await sql<Record<string, unknown>[]>`SELECT * FROM v2.${sql(name)}`;
      const leaked = rows.filter((r) => Object.values(r).includes(v1));
      expect(leaked, `v2.${name} shows a row that refers to a v1 card. Join every card column to users with policy = 2.`).toEqual([]);
    }
  });

  it("shows only totals in stats.* views, never a group under 10", async () => {
    const CITY = 990303;
    await sql`
      INSERT INTO cities (id, name, ascii_name, country, geog)
      VALUES (${CITY}, 'Statsville', 'Statsville', 'ZZ', ST_MakePoint(0, 0)::geography) ON CONFLICT (id) DO NOTHING`;
    try {
      // A small group (3) that every view must hide, and a big one (12) that must show, so a view that
      // forgets its HAVING fails, and so does one that hides everything.
      const ids: string[] = [];
      for (const [genre, n] of [["dr-small", 3], ["dr-big", 12]] as const)
        for (let i = 0; i < n; i++) {
          const [{ id }] = await sql<{ id: string }[]>`
            INSERT INTO users (token_hash, alias, created_at)
            VALUES (${hashToken(randomBytes(12).toString("base64url"))}, ${ALIAS}, '2001-01-01') RETURNING id`;
          await sql`
            INSERT INTO profiles (user_id, kind, city_id, age, genre, artist_a)
            VALUES (${id}, 'me', ${CITY}, 30, ${genre}, ${genre}), (${id}, 'twin', ${CITY}, 30, ${genre}, ${genre})`;
          await sql`INSERT INTO visits (user_id, day) VALUES (${id}, '2001-01-01'), (${id}, '2001-01-09')`;
          ids.push(id);
        }
      for (let i = 1; i < 3; i++) await sql`INSERT INTO dismissals (from_user, to_user) VALUES (${ids[0]}, ${ids[i]})`;

      const views = await sql<{ name: string }[]>`SELECT table_name AS name FROM information_schema.views WHERE table_schema = 'stats'`;
      expect(views.length).toBeGreaterThan(0);
      for (const { name } of views) {
        const cols = await sql<{ c: string }[]>`
          SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'stats' AND table_name = ${name}`;
        const size = cols.map((r) => r.c).find((c) => c === "people" || c === "answers");
        if (!size) {
          const reads = await sql<{ t: string }[]>`
            SELECT DISTINCT table_name AS t FROM information_schema.view_table_usage
            WHERE view_schema = 'stats' AND view_name = ${name}`;
          expect(
            reads.map((r) => r.t),
            `stats.${name} has no people/answers column, so it may only read analytics_daily (already totals).`,
          ).toEqual(["analytics_daily"]);
          continue;
        }
        const [{ smallest }] = await sql<{ smallest: number | null }[]>`
          SELECT min(${sql(size)})::int AS smallest FROM stats.${sql(name)}`;
        expect(smallest ?? 10, `stats.${name} shows a group of fewer than 10. Add HAVING count(...) >= 10.`).toBeGreaterThanOrEqual(10);
      }

      const [big] = await sql`SELECT people FROM stats.genres_by_place WHERE genre = 'dr-big' AND city = 'Statsville'`;
      expect(Number(big?.people)).toBe(12);
      expect(await sql`SELECT 1 FROM stats.genres_by_place WHERE genre = 'dr-small'`).toHaveLength(0);
      const [cohort] = await sql`SELECT people, back_after_7d FROM stats.retention_daily WHERE cohort_day = '2001-01-01'`;
      expect({ people: Number(cohort.people), back: Number(cohort.back_after_7d) }).toEqual({ people: 15, back: 15 });
    } finally {
      await sql`DELETE FROM users WHERE alias = ${ALIAS}`;
      await sql`DELETE FROM cities WHERE id = ${CITY}`;
    }
  });

  it("writes users.policy only where the policy rules live", () => {
    const writes = source.filter(
      (f) =>
        !POLICY_WRITERS.includes(f.path) &&
        (/UPDATE\s+users\s+SET[^`;]*\bpolicy\s*=/i.test(f.text) || /INSERT\s+INTO\s+users\s*\([^)]*\bpolicy\b/i.test(f.text)),
    );
    expect(
      writes.map((f) => f.path),
      "Only submit.ts (new cards) and policy.ts (keepCard / goBackTo60Days, with a consent record) may set a card's policy.",
    ).toEqual([]);
  });

  it("deletes cards only through retention, keep / go back and Delete my data", () => {
    const deletes = source.filter((f) => !CARD_DELETERS.includes(f.path) && /DELETE\s+FROM\s+users\b/i.test(f.text));
    expect(
      deletes.map((f) => f.path),
      "Delete cards with deleteExpiredCards / purgeExpired (lib/policy.ts, lib/retention.ts), which apply each policy's rules.",
    ).toEqual([]);
  });

  it("gives no new db script full access to people's data", () => {
    const scripts = readdirSync(join(WEB, "db")).filter((f) => f.endsWith(".mjs") && !FULL_ACCESS_SCRIPTS.includes(f));
    const fullAccess = scripts.filter((s) =>
      /(?<!ANALYST_)DATABASE_URL/.test(readFileSync(join(WEB, "db", s), "utf8")),
    );
    expect(
      fullAccess,
      "New db script on DATABASE_URL. If it reads people's data, read the v2.* views with ANALYST_DATABASE_URL " +
        "(db/analyst-role.sql) instead. Only add it to FULL_ACCESS_SCRIPTS if it never reads anyone's data.",
    ).toEqual([]);
  });
});
