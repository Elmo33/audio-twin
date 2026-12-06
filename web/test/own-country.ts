import type postgres from "postgres";

/**
 * Spotify only pairs people in different countries, and scoreMatch enforces that. Most fixtures
 * place everyone around one city to test something else (distance, dismissals, counts), so each
 * person gets a copy of their home city, at the same spot but in a country of their own: nobody in
 * a test is in the same country as anyone else unless the test says so.
 */
let next = 0;
const made: number[] = [];

/** A unique two-character code no real country uses (they're letter pairs; these start with a digit). */
const code = (n: number) => `${Math.floor(n / 36) % 10}${"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[n % 36]}`;

/** Copies of `baseIds` (one each), each in a country of its own. Returns the new city ids in order. */
export async function ownCountryCities(sql: postgres.Sql, baseIds: number[]): Promise<number[]> {
  if (!baseIds.length) return [];
  const rows = baseIds.map((base) => {
    const n = next++;
    // Ids well clear of the fixtures' own (99xxxx) and of GeoNames ids in a dev database.
    const id = 1_900_000_000 + (process.pid % 10_000) * 10_000 + (n % 10_000);
    made.push(id);
    return { id, base, cc: code(n) };
  });
  await sql`
    INSERT INTO cities (id, name, ascii_name, country, geog)
    SELECT r.id, c.name, c.ascii_name, r.cc, c.geog
    FROM jsonb_to_recordset(${sql.json(rows)}) AS r(id int, base int, cc text)
    JOIN cities c ON c.id = r.base
    ON CONFLICT (id) DO NOTHING`;
  return rows.map((r) => r.id);
}

export const ownCountryCity = async (sql: postgres.Sql, baseId: number) => (await ownCountryCities(sql, [baseId]))[0];

/** Removes the copies. Run after deleting the test's users (their profiles point at these). */
export async function dropOwnCountryCities(sql: postgres.Sql) {
  if (made.length) await sql`DELETE FROM cities WHERE id = ANY(${made})`;
  made.length = 0;
}
