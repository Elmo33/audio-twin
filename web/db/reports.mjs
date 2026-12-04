// Usage: node db/reports.mjs [limit=30]   — newest "Report a problem" messages first
//        node db/reports.mjs --done <id>   — delete one once it's handled
//
// Reports are private. Don't copy anything personal from them into a public GitHub issue.
// A report with a card shows its user id: look it up in users/profiles to check a matching problem.
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });

if (process.argv[2] === "--done") {
  const id = Number(process.argv[3]);
  if (!Number.isInteger(id)) throw new Error("usage: --done <id>");
  const rows = await sql`DELETE FROM reports WHERE id = ${id} RETURNING id`;
  console.log(rows.length ? `removed report ${id}` : `no report ${id}`);
} else {
  const limit = Number(process.argv[2] ?? 30);
  const rows = await sql`
    SELECT id, kind, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at, page, ref, reply_to, user_id, user_agent, message
    FROM reports ORDER BY created_at DESC LIMIT ${limit}`;
  if (!rows.length) console.log("no reports");
  for (const r of rows) {
    console.log(`\n#${r.id}  [${r.kind}]  ${r.at}${r.page ? `  ${r.page}` : ""}${r.ref ? `  ref ${r.ref}` : ""}`);
    if (r.reply_to) console.log(`reply to: ${r.reply_to}`);
    if (r.user_id) console.log(`card: ${r.user_id}`);
    if (r.user_agent) console.log(`browser: ${r.user_agent}`);
    console.log(r.message);
  }
}
await sql.end();
