-- Run by hand, once, as the database owner (not part of setup.mjs: a deploy shouldn't create logins).
-- A read-only role for analytics and exports that can see the v2.* views (cards under the current
-- privacy policy) and the stats.* views (totals over every card, groups under 10 left out), and nothing
-- else, so row-level data from cards under the original 60-day policy can't end up in a report by mistake.
--
-- Create it here in SQL, never in the Neon console: console-made roles are always members of
-- neon_superuser (which reads and writes everything) and the owner can't revoke that.
-- It has no login. The owner switches into it for each analysis, so Postgres refuses anything outside
-- v2.* and stats.*:   BEGIN; SET LOCAL ROLE analyst; SELECT ...; COMMIT;
-- (INHERIT FALSE: the owner doesn't gain these grants by default, it only may SET ROLE to them.)
CREATE ROLE analyst NOLOGIN;
GRANT USAGE ON SCHEMA v2, stats TO analyst;
GRANT SELECT ON ALL TABLES IN SCHEMA v2, stats TO analyst;
GRANT analyst TO neondb_owner WITH INHERIT FALSE, SET TRUE;
