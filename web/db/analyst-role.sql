-- Run by hand, once, as the database owner (not part of setup.mjs: a deploy shouldn't create logins).
-- A read-only role for analytics and exports that can see the v2.* views (cards under the current
-- privacy policy) and the stats.* views (totals over every card, groups under 10 left out), and nothing
-- else, so row-level data from cards under the original 60-day policy can't end up in a report by mistake.
-- Set its password yourself afterwards (ALTER ROLE analyst PASSWORD '...'), and give scripts its
-- connection string as ANALYST_DATABASE_URL, never the app's DATABASE_URL.
CREATE ROLE analyst LOGIN;
GRANT USAGE ON SCHEMA v2, stats TO analyst;
GRANT SELECT ON ALL TABLES IN SCHEMA v2, stats TO analyst;
