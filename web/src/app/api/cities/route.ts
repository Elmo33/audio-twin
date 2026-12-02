import type { NextRequest } from "next/server";
import { sql } from "@/lib/db";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 60);
  if (q.length < 2) return Response.json([]);

  const prefix = q.replace(/[%_\\]/g, "") + "%";
  const rows = await sql`
    SELECT id, name, country
    FROM cities
    WHERE lower(name) LIKE ${prefix}
       OR lower(ascii_name) LIKE ${prefix}
       OR (',' || lower(alt_names)) LIKE ${"%," + prefix}
    ORDER BY (lower(name) = ${q} OR lower(ascii_name) = ${q}
              OR (',' || lower(alt_names) || ',') LIKE ${"%," + q.replace(/[%_\\]/g, "") + ",%"}) DESC,
             population DESC
    LIMIT 8`;
  return Response.json(rows);
}
