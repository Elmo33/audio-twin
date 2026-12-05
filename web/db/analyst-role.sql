-- Run by hand, once, as the database owner (not part of setup.mjs: a deploy shouldn't create logins).
-- A read-only role for analytics and exports that can see the v2.* views (db/schema.sql) and nothing
-- else, so data from cards under the original 60-day policy can't end up in a v2-only use by mistake.
-- Set its password in the Neon console, and give scripts its connection string, never the app's.
CREATE ROLE analyst LOGIN;
GRANT USAGE ON SCHEMA v2 TO analyst;
GRANT SELECT ON ALL TABLES IN SCHEMA v2 TO analyst;
ALTER DEFAULT PRIVILEGES IN SCHEMA v2 GRANT SELECT ON TABLES TO analyst;
