CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TABLE IF NOT EXISTS cities (
  id          integer PRIMARY KEY,
  name        text NOT NULL,
  ascii_name  text NOT NULL,
  alt_names   text NOT NULL DEFAULT '',
  country     char(2) NOT NULL,
  population  integer NOT NULL DEFAULT 0,
  geog        geography(Point, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS cities_geog_idx ON cities USING gist (geog);
CREATE INDEX IF NOT EXISTS cities_ascii_trgm ON cities USING gin (lower(ascii_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS cities_alt_trgm ON cities USING gin (lower(alt_names) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS cities_name_prefix ON cities (lower(name) text_pattern_ops);
CREATE INDEX IF NOT EXISTS cities_ascii_prefix ON cities (lower(ascii_name) text_pattern_ops);

CREATE TABLE IF NOT EXISTS users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text UNIQUE NOT NULL,
  alias       text NOT NULL,
  contact     text,
  is_adult    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- kind = 'twin' (from the Spotify card) or 'me' (self-reported)
CREATE TABLE IF NOT EXISTS profiles (
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('twin', 'me')),
  city_id         integer REFERENCES cities(id),
  age             smallint,
  star_sign       text,
  listens         text,
  joined_month    smallint,
  joined_year     smallint,
  artist_a        text,
  artist_b        text,
  genre           text,
  song            text,
  song_artist     text,
  play_threshold  integer,
  gifted_song     text,
  gifted_artist   text,
  gifted_plays    integer,
  PRIMARY KEY (user_id, kind)
);

-- ALTER TABLE locks the table even when the column exists, so only run it when needed.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'shared_artists') THEN
    ALTER TABLE profiles ADD COLUMN shared_artists integer;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'listening_age') THEN
    ALTER TABLE profiles ADD COLUMN listening_age text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'profiles' AND column_name = 'shared_songs') THEN
    ALTER TABLE profiles ADD COLUMN shared_songs integer;
  END IF;
END $$;

-- State/province names, kept apart from cities: rewriting cities' rows means updating its
-- trigram indexes too, which runs a small Neon compute out of memory.
CREATE TABLE IF NOT EXISTS city_regions (
  id      integer PRIMARY KEY,
  region  text NOT NULL
);

CREATE INDEX IF NOT EXISTS users_created_idx ON users (created_at);
CREATE INDEX IF NOT EXISTS profiles_city_kind_idx ON profiles (city_id, kind);

-- An artist's name as the candidate search compares it: lowercased, without spaces or punctuation.
-- Only for choosing who to load (see computeCandidates in data.ts). Scoring uses norm() in match.ts,
-- which is more forgiving, so a pair this misses can still be found through the other fields.
-- The profiles indexes that use it (and profiles_match_idx) are built CONCURRENTLY by setup.mjs.
CREATE OR REPLACE FUNCTION artist_key(name text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN regexp_replace(lower(name), '[[:space:][:punct:]]+', '', 'g');

CREATE TABLE IF NOT EXISTS rate_limits (
  key           text PRIMARY KEY,
  window_start  timestamptz NOT NULL,
  count         integer NOT NULL
);

CREATE TABLE IF NOT EXISTS confirmations (
  from_user   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (from_user, to_user)
);

-- campaign slug from the allowlist in src/lib/campaigns.ts, or 'direct' / 'other'
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'campaign') THEN
    ALTER TABLE users ADD COLUMN campaign text NOT NULL DEFAULT 'direct';
  END IF;
END $$;

-- sha256 of the random key the form sends with a new card, so a retry after a lost response updates
-- that card instead of adding a duplicate (see submit.ts). Its unique index, users_submit_key_idx, is
-- built CONCURRENTLY by setup.mjs, which can't run inside this file's single transaction.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'submit_key_hash') THEN
    ALTER TABLE users ADD COLUMN submit_key_hash text;
  END IF;
END $$;

-- one row per mutually confirmed pair (user_a < user_b), so the pair is counted once
CREATE TABLE IF NOT EXISTS confirmed_pairs (
  user_a      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b)
);

-- 'twin' = "yes, that's my twin"; 'cousin' = "not my twin, but let's be audio cousins". A confirmed
-- pair is a twin pair only when both said twin; any cousin makes it a cousin pair. Contacts unlock
-- either way. Existing rows are twins.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'confirmations' AND column_name = 'kind') THEN
    ALTER TABLE confirmations ADD COLUMN kind text NOT NULL DEFAULT 'twin' CHECK (kind IN ('twin', 'cousin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'confirmed_pairs' AND column_name = 'kind') THEN
    ALTER TABLE confirmed_pairs ADD COLUMN kind text NOT NULL DEFAULT 'twin' CHECK (kind IN ('twin', 'cousin'));
  END IF;
END $$;

-- aggregate counters only: no user ids, URLs, tokens or answers
CREATE TABLE IF NOT EXISTS analytics_daily (
  day       date NOT NULL,
  event     text NOT NULL,
  campaign  text NOT NULL,
  count     integer NOT NULL,
  PRIMARY KEY (day, event, campaign)
);

-- "Can't find my city" reports from the city picker, merged by name and country. Aggregate counts
-- only: nothing links a report to a person, a card or a network.
CREATE TABLE IF NOT EXISTS city_reports (
  name_key     text NOT NULL,
  country_key  text NOT NULL,
  name         text NOT NULL,
  country      text NOT NULL,
  region       text,
  count        integer NOT NULL DEFAULT 1,
  first_at     timestamptz NOT NULL DEFAULT now(),
  last_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (name_key, country_key)
);

-- "No, that's not my twin": from_user stops seeing to_user in their matches. to_user isn't told and
-- still sees from_user. A pair where either said no isn't counted as twins waiting on a yes (stats.ts).
-- These are also the only "not a twin" answers there are, so they're used in total, never per person,
-- to check the matching rules.
CREATE TABLE IF NOT EXISTS dismissals (
  from_user   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (from_user, to_user)
);

-- Extra sign-ins for a card, besides users.token_hash. Each match email carries a fresh one in its
-- button (/r/<token>), so the email works on a phone or browser that never had the card, without
-- replacing the token the person already has (that would sign out their other browser and break their
-- saved private link). Deleted with the card.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- A match email's sign-in link stops working after a week (EMAIL_SIGNIN_TTL_DAYS in notify.ts): an
-- email can be forwarded or sit in an inbox for years. Opening it signs the browser in with a fresh
-- session that doesn't expire, like any other. NULL = no expiry (browser sessions, and email links
-- sent before this column existed).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'sessions' AND column_name = 'expires_at') THEN
    ALTER TABLE sessions ADD COLUMN expires_at timestamptz;
  END IF;
END $$;

-- The "stop these emails" link in each match email (/u/<token>). Separate from the email's sign-in
-- token, because this one also goes into the List-Unsubscribe header, which mail providers read and
-- may call on their own: it can only turn match emails off, never sign anyone in. Deleted with the card.
CREATE TABLE IF NOT EXISTS stop_tokens (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stop_tokens_user_idx ON stop_tokens (user_id);

-- Match emails: "someone said you're their twin". Kept apart from users.contact, which is only ever
-- shown to a confirmed twin; this address is never shown to anyone. Deleted with the card.
-- source 'opt_in' = the person ticked the box (up to max_sends emails). 'contact_once' was a one-off
-- that reused an email left as a contact; it's retired and its rows were deleted on 2026-12-04. Never
-- add rows from users.contact: that address was given only for a confirmed twin to see.
CREATE TABLE IF NOT EXISTS notify_emails (
  user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email         text NOT NULL,
  source        text NOT NULL DEFAULT 'opt_in' CHECK (source IN ('opt_in', 'contact_once')),
  max_sends     smallint NOT NULL DEFAULT 3,
  sent_count    smallint NOT NULL DEFAULT 0,
  last_sent_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- An address as notify_addresses keys it: sha256 hex of the lowercased, trimmed address, the same hash
-- hashToken (src/lib/data.ts) gives for that string. In SQL so the match-email claims can use it.
CREATE OR REPLACE FUNCTION address_hash(email text) RETURNS text
  LANGUAGE sql STABLE PARALLEL SAFE
  RETURN encode(sha256(convert_to(lower(btrim(email)), 'UTF8')), 'hex');

-- Whether a match-email address is its owner's (src/lib/notify.ts). Nobody confirms an address when
-- they type it in, so one nobody has confirmed gets at most one email (first_sent_at), from any card.
-- Opening that email's sign-in button confirms it (confirmed_at), and then the per-card limits apply.
-- Keyed by address, not card, and not deleted with the card: deleting a card mustn't free the address
-- for another first email. Deleted 60 days after it's made, like everything else (retention.ts).
CREATE TABLE IF NOT EXISTS notify_addresses (
  address_hash   text PRIMARY KEY,
  confirmed_at   timestamptz,
  first_sent_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notify_addresses_created_idx ON notify_addresses (created_at);

-- A match email's sign-in token (sessions.expires_at set) carries the address_hash of the address it
-- was sent to, so opening it confirms that address and no other, even if the card's address changed
-- since. NULL for every other session.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'sessions' AND column_name = 'address_hash') THEN
    ALTER TABLE sessions ADD COLUMN address_hash text;
  END IF;
END $$;

-- "We found your perfect twin" emails (src/lib/notify.ts): which perfect two-way twins each person has
-- already been emailed about, so the same twin is never announced twice. Deleted with either card.
CREATE TABLE IF NOT EXISTS perfect_notified (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, other_id)
);

-- "We're up for sharing our story": a confirmed twin (18+) leaves an email so the site's owner can
-- ask about featuring them. Given for that purpose only, never shown to anyone else, and deleted with
-- either card. perfect = the pair matched both ways when they opted in. List with db/story-optins.mjs.
-- The music check (lib/music-check.ts): the person a card describes picked, blind, its two artists
-- and its gifted song from decoys. One try per card; deleted with either card.
CREATE TABLE IF NOT EXISTS music_checks (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_user   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  artists_ok  boolean NOT NULL,
  song_ok     boolean,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, card_user)
);
CREATE INDEX IF NOT EXISTS music_checks_card_idx ON music_checks (card_user);

CREATE TABLE IF NOT EXISTS story_optins (
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       text NOT NULL,
  perfect     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, other_id)
);

-- Pairs the owner has already been emailed about (lib/admin-alert.ts), so each is sent once.
CREATE TABLE IF NOT EXISTS admin_alerts (
  user_a   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b)
);

-- "Report a problem" (/report): private messages to the maintainer, read with db/reports.mjs. Unlike a
-- GitHub issue they're never public. user_id is set only if the person ticked "include my card", so a
-- matching problem can be checked; it's cleared when the card is deleted. reply_to is an optional
-- address for an answer, used for nothing else. Everything here is deleted after 60 days (feedback.ts).
CREATE TABLE IF NOT EXISTS reports (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('bug', 'matching', 'privacy', 'other')),
  message     text NOT NULL,
  reply_to    text,
  page        text,
  ref         text,
  user_agent  text,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_created_idx ON reports (created_at);

-- One-time hand-offs from the old audio-twin.vercel.app address to the custom domain (/migrate). The
-- browser only sends the old host's twin_token cookie to the old host, so /migrate there swaps it for
-- one of these and the custom domain redeems it for a fresh sessions row. Single-use and short-lived,
-- so the card's real token never travels in a URL. Expired rows are cleared on the next mint.
CREATE TABLE IF NOT EXISTS handoffs (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL
);

-- The home and matches page numbers (lib/stats.ts MatchStats), one row. The stats cron recomputes them
-- every 30 minutes: findPerfectPairs scans every card, far too slow for a page render.
CREATE TABLE IF NOT EXISTS site_stats (
  id           smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  stats        jsonb NOT NULL,
  computed_at  timestamptz NOT NULL DEFAULT now()
);

-- The home page's "is it real?" numbers (lib/proof.ts ProofStats), one row. The proof cron recomputes
-- them about once a day: the check compares over a million pairs of cards, far too slow for a page.
CREATE TABLE IF NOT EXISTS proof_stats (
  id           smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  stats        jsonb NOT NULL,
  computed_at  timestamptz NOT NULL DEFAULT now()
);

-- Which days each person opened their matches (lib/visits.ts), one row per card per UTC day, to count
-- how many come back (db/returns.mjs). via = 'email' when that day's visit came through a match email's
-- button, else 'site'. Only ever counted in total. Deleted with the card.
CREATE TABLE IF NOT EXISTS visits (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      date NOT NULL,
  via      text NOT NULL DEFAULT 'site',
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS visits_day_idx ON visits (day);

-- Which privacy policy a card was made under (src/lib/policy.ts). 1 = the original policy: everything
-- deleted 60 days after the card was made. 2 = cards made after the policy update, or v1 cards whose
-- owner tapped "Keep looking for my twin" (a keep_card row in consents): kept while used, deleted after
-- 24 months without a visit. Only submit.ts (new cards) and keepCard/goBackTo60Days write it.
-- ADD COLUMN with a constant default doesn't rewrite the table, so this is instant on a full users.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'policy') THEN
    ALTER TABLE users ADD COLUMN policy smallint NOT NULL DEFAULT 1 CHECK (policy IN (1, 2));
  END IF;
  -- The last day this card's owner opened their matches or saved their card. Only v2 retention reads it.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'last_seen_at') THEN
    ALTER TABLE users ADD COLUMN last_seen_at timestamptz;
  END IF;
END $$;

-- Choices a person made that need their consent, with when and under which policy version. Kept so
-- it can be shown who agreed to what. withdrawn_at is set when they take it back; the row stays as
-- the record until the card goes. kind: keep_card (a v1 card moved to v2), news (Audio Twin news
-- emails, to the match-email address).
CREATE TABLE IF NOT EXISTS consents (
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('keep_card', 'news')),
  policy        smallint NOT NULL,
  granted_at    timestamptz NOT NULL DEFAULT now(),
  withdrawn_at  timestamptz,
  PRIMARY KEY (user_id, kind)
);

-- Read-only views of v2 data for analytics and exports (db/analyst-role.sql gives a role access to
-- these and nothing else). A row shows up only if every card it refers to is v2, so nothing about a
-- v1 person can reach a v2-only use, even through someone else's history.
CREATE SCHEMA IF NOT EXISTS v2;
CREATE OR REPLACE VIEW v2.users WITH (security_barrier) AS
  SELECT id, alias, is_adult, campaign, created_at, last_seen_at FROM users WHERE policy = 2;
CREATE OR REPLACE VIEW v2.profiles WITH (security_barrier) AS
  SELECT p.* FROM profiles p JOIN users u ON u.id = p.user_id AND u.policy = 2;
CREATE OR REPLACE VIEW v2.visits WITH (security_barrier) AS
  SELECT v.* FROM visits v JOIN users u ON u.id = v.user_id AND u.policy = 2;
CREATE OR REPLACE VIEW v2.dismissals WITH (security_barrier) AS
  SELECT d.* FROM dismissals d
  JOIN users a ON a.id = d.from_user AND a.policy = 2
  JOIN users b ON b.id = d.to_user AND b.policy = 2;
CREATE OR REPLACE VIEW v2.confirmations WITH (security_barrier) AS
  SELECT c.* FROM confirmations c
  JOIN users a ON a.id = c.from_user AND a.policy = 2
  JOIN users b ON b.id = c.to_user AND b.policy = 2;
CREATE OR REPLACE VIEW v2.confirmed_pairs WITH (security_barrier) AS
  SELECT c.* FROM confirmed_pairs c
  JOIN users a ON a.id = c.user_a AND a.policy = 2
  JOIN users b ON b.id = c.user_b AND b.policy = 2;

-- Statistics for reports (README "Statistics views"), over every card under either privacy policy.
-- Totals only: a view that reads people's data has a `people` (or `answers`) column, and leaves out any
-- row with fewer than 10 behind it, so no one can be picked out. Views without one read only
-- analytics_daily, which is already totals. Cards under 18 are left out. These read live tables, so
-- v1 cards drop out of them at 60 days like everything else; analytics_daily keeps lifetime counts.
-- test/data-rules.test.ts checks every view here against those rules.
CREATE SCHEMA IF NOT EXISTS stats;

-- Daily funnel and growth, from the lifetime counters.
CREATE OR REPLACE VIEW stats.funnel_daily AS
  SELECT day,
    sum(count) FILTER (WHERE event = 'landing_visit') AS landing_visits,
    sum(count) FILTER (WHERE event = 'form_start') AS form_starts,
    sum(count) FILTER (WHERE event = 'card_submitted') AS cards,
    sum(count) FILTER (WHERE event = 'notify_optin') AS match_email_optins,
    sum(count) FILTER (WHERE event = 'notify_email_sent') AS match_emails_sent,
    sum(count) FILTER (WHERE event = 'match_dismissed') AS not_my_twin_answers,
    sum(count) FILTER (WHERE event = 'pair_confirmed') AS twin_pairs,
    sum(count) FILTER (WHERE event = 'cousin_pair_confirmed') AS cousin_pairs,
    sum(count) FILTER (WHERE event IN ('perfect_pair_confirmed', 'perfect_pair_backfilled')) AS perfect_pairs,
    sum(count) FILTER (WHERE event IN ('share_copy', 'share_download', 'share_native')) AS shares,
    sum(count) FILTER (WHERE event = 'partner_equals_click') AS partner_clicks
  FROM analytics_daily GROUP BY day;

-- Where new cards came from: ?ref= campaigns, 'direct' and 'other'.
CREATE OR REPLACE VIEW stats.cards_by_campaign AS
  SELECT day, campaign, sum(count) AS cards FROM analytics_daily WHERE event = 'card_submitted' GROUP BY day, campaign;

-- Cards still held, by the day they were made and their privacy policy.
CREATE OR REPLACE VIEW stats.cards_by_policy AS
  SELECT (u.created_at AT TIME ZONE 'UTC')::date AS day, u.policy, count(*) AS people
  FROM users u
  WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id AND p.age < 18)
  GROUP BY 1, 2 HAVING count(*) >= 10;

-- Of the cards made on a day, how many came back to their matches later, and how many through a match email.
CREATE OR REPLACE VIEW stats.retention_daily AS
  SELECT d.day AS cohort_day, count(*) AS people,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = d.id AND v.day >= d.day + 1)) AS back_after_1d,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = d.id AND v.day >= d.day + 7)) AS back_after_7d,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = d.id AND v.day >= d.day + 30)) AS back_after_30d,
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM visits v WHERE v.user_id = d.id AND v.via = 'email')) AS back_via_email
  FROM (
    SELECT u.id, (u.created_at AT TIME ZONE 'UTC')::date AS day FROM users u
    WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id AND p.age < 18)
  ) d
  GROUP BY d.day HAVING count(*) >= 10;

-- What people say about themselves ("About you", never the twin's card), by place. city is NULL on
-- country totals. Genres and artists lowercased so spellings group together.
CREATE OR REPLACE VIEW stats.genres_by_place AS
  SELECT c.country, c.name AS city, lower(btrim(p.genre)) AS genre, count(*) AS people
  FROM profiles p JOIN cities c ON c.id = p.city_id
  WHERE p.kind = 'me' AND nullif(btrim(p.genre), '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM profiles q WHERE q.user_id = p.user_id AND q.age < 18)
  GROUP BY GROUPING SETS ((c.country, lower(btrim(p.genre))), (c.country, c.name, lower(btrim(p.genre))))
  HAVING count(*) >= 10;

CREATE OR REPLACE VIEW stats.artists_by_country AS
  SELECT c.country, a.artist, count(DISTINCT p.user_id) AS people
  FROM profiles p JOIN cities c ON c.id = p.city_id
  CROSS JOIN LATERAL (VALUES (lower(btrim(p.artist_a))), (lower(btrim(p.artist_b)))) a(artist)
  WHERE p.kind = 'me' AND nullif(a.artist, '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM profiles q WHERE q.user_id = p.user_id AND q.age < 18)
  GROUP BY c.country, a.artist HAVING count(DISTINCT p.user_id) >= 10;

CREATE OR REPLACE VIEW stats.ages_by_country AS
  SELECT c.country,
    CASE WHEN p.age < 25 THEN '18-24' WHEN p.age < 35 THEN '25-34' WHEN p.age < 45 THEN '35-44' ELSE '45+' END AS age_band,
    count(*) AS people
  FROM profiles p JOIN cities c ON c.id = p.city_id
  WHERE p.kind = 'me' AND p.age >= 18
    AND NOT EXISTS (SELECT 1 FROM profiles q WHERE q.user_id = p.user_id AND q.age < 18)
  GROUP BY 1, 2 HAVING count(*) >= 10;

-- How people answer a match, by how many card fields agree (the twin card the asker typed against the
-- other person's "About you"). Exact matches only, so a rougher count than the site's own scoring
-- (lib/match.ts). answer: twin, cousin or not_my_twin. The v1 policy covers this: answers used in
-- total, to check how well matching works.
CREATE OR REPLACE VIEW stats.match_quality AS
  WITH answers AS (
    SELECT from_user, to_user, 'not_my_twin' AS answer FROM dismissals
    UNION ALL
    SELECT from_user, to_user, kind FROM confirmations
  )
  SELECT f.compared AS fields_compared, f.agreed AS fields_agreed, x.answer, count(*) AS answers
  FROM answers x
  JOIN profiles t ON t.user_id = x.from_user AND t.kind = 'twin'
  JOIN profiles m ON m.user_id = x.to_user AND m.kind = 'me'
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE l IS NOT NULL AND r IS NOT NULL) AS compared, count(*) FILTER (WHERE l = r) AS agreed
    FROM (VALUES
      (t.city_id::text, m.city_id::text), (t.age::text, m.age::text), (t.star_sign, m.star_sign),
      (t.listens, m.listens), (t.joined_month::text, m.joined_month::text), (t.joined_year::text, m.joined_year::text),
      (lower(btrim(t.genre)), lower(btrim(m.genre))), (lower(btrim(t.song)), lower(btrim(m.song)))
    ) v(l, r)
  ) f
  WHERE NOT EXISTS (SELECT 1 FROM profiles q WHERE q.user_id IN (x.from_user, x.to_user) AND q.age < 18)
  GROUP BY 1, 2, 3 HAVING count(*) >= 10;

-- The analytics role (db/analyst-role.sql) reads v2.* and stats.*, and keeps reading them when these
-- views are replaced on a deploy. Skipped until that role exists.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'analyst') THEN
    GRANT USAGE ON SCHEMA v2, stats TO analyst;
    GRANT SELECT ON ALL TABLES IN SCHEMA v2, stats TO analyst;
  END IF;
END $$;
