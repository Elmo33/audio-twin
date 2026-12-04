// One-off: queue a single match email for people who left an email address as their contact before
// match emails existed, and who have someone waiting on their answer right now.
//
// Usage:
//   node db/notify-existing.mjs           dry run, prints how many would be queued
//   node db/notify-existing.mjs --apply   queues them
//
// Queued rows are notify_emails with source 'contact_once' and max_sends 1: the hourly job sends each
// one email, within the same daily cap as everything else, and never another unless the person turns
// match emails on. Adults only (contacts are only stored for 18+). People who already have match
// emails on are skipped. Safe to re-run: it only adds people it hasn't added before, so a second run
// reaches people who got a new yes since.
//
// Only run it if you've decided to email these people: the privacy policy says this may happen once.
import postgres from "postgres";

const apply = process.argv.slice(2).includes("--apply");
const sql = postgres(process.env.DATABASE_URL ?? "postgres://twin:twin@localhost:5433/twin", { max: 1, onnotice: () => {} });

// Same email check as cleanEmail in src/lib/validate.ts, and the same "still waiting" rule as the job.
const eligible = sql`
  SELECT u.id, btrim(u.contact) AS email FROM users u
  WHERE u.is_adult
    AND btrim(u.contact) ~ '^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$'
    AND length(btrim(u.contact)) <= 254
    AND NOT EXISTS (SELECT 1 FROM notify_emails n WHERE n.user_id = u.id)
    AND EXISTS (
      SELECT 1 FROM confirmations c
      WHERE c.to_user = u.id
        AND NOT EXISTS (SELECT 1 FROM confirmations r WHERE r.from_user = c.to_user AND r.to_user = c.from_user)
        AND NOT EXISTS (SELECT 1 FROM dismissals d WHERE d.from_user = c.to_user AND d.to_user = c.from_user))`;

if (!apply) {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM (${eligible}) e`;
  const limit = Number(process.env.EMAIL_DAILY_LIMIT) || 100;
  console.log(`would queue ${n} one-off emails (about ${Math.ceil(n / limit)} days at ${limit} a day, shared with opt-in emails)`);
  console.log("re-run with --apply to queue them");
} else {
  const rows = await sql`
    INSERT INTO notify_emails (user_id, email, source, max_sends)
    SELECT id, email, 'contact_once', 1 FROM (${eligible}) e
    ON CONFLICT (user_id) DO NOTHING
    RETURNING 1`;
  console.log(`queued ${rows.length} one-off emails`);
}
await sql.end();
