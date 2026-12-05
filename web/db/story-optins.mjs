// Lists the people who said "we're up for sharing our story", newest first. Pairs where both people
// signed up come first; perfect (two-way) pairs are marked, and so are one-sided sign-ups (v2 cards can
// sign up after their own "that's my twin", before the other person says yes: see storyOpen).
//
// Usage: node db/story-optins.mjs
// Only for getting in touch about their story: that's all these addresses were given for.
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });
const rows = await sql`
  SELECT s.user_id, s.other_id, s.email, s.perfect, s.created_at, u.alias, o.alias AS other_alias,
    EXISTS (SELECT 1 FROM story_optins b WHERE b.user_id = s.other_id AND b.other_id = s.user_id) AS both_in,
    EXISTS (SELECT 1 FROM confirmed_pairs p
      WHERE p.user_a = least(s.user_id, s.other_id) AND p.user_b = greatest(s.user_id, s.other_id)) AS mutual
  FROM story_optins s JOIN users u ON u.id = s.user_id JOIN users o ON o.id = s.other_id
  ORDER BY both_in DESC, s.perfect DESC, s.created_at DESC`;
if (!rows.length) console.log("no story sign-ups yet");
for (const r of rows) {
  const tags = [r.perfect && "perfect 💯", r.both_in && "both signed up", !r.mutual && "only their yes so far"]
    .filter(Boolean)
    .join(", ");
  console.log(`${r.created_at.toISOString().slice(0, 16)}  ${r.alias} ↔ ${r.other_alias}  ${r.email}${tags ? `  (${tags})` : ""}`);
}
await sql.end();
