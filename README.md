# Audio Twin Finder

> [!NOTE]
> **This project is no longer maintained.** Audio Twin ran during the Spotify Wrapped 2026 season (December 2026). The code stays here as a record of how it was built; new issues and pull requests won't be picked up.

Spotify Wrapped 2026 pairs you with an anonymous **Audio Twin**, a listener with similar taste, and gives you no way to reach them. This site lets twins find each other: each person types in what their card shows, and when the twin does the same, they match.

**Live:** [audiotwinapp.com](https://www.audiotwinapp.com) · **X:** [@AudioTwinApp](https://x.com/AudioTwinApp) · **Instagram:** [@audiotwin_app](https://www.instagram.com/audiotwin_app)

<p>
  <img src="docs/home.png" width="200" alt="Home page: Find your Spotify Wrapped Audio Twin">
  <img src="docs/find.png" width="200" alt="Step 1 of the form, mirroring the twin card, with Fill in from screenshots">
  <img src="docs/matches.png" width="200" alt="Matches page: best match shown as dots, with the Keep looking for my twin opt-in">
  <img src="docs/match.png" width="200" alt="A perfect twin's match page: dots for each field and the gifted-song test">
</p>

<sub>Screenshots from a local run with the seed data (`npm run db:seed`), on a phone-sized screen, where most visitors are.</sub>

> Not affiliated with Spotify. The site is 18+, like Spotify's own Audio Twin.

## How it works

Each person fills in two profiles in a 5-step form:

- **Twin card**: what their Wrapped card shows: the city it's "close to", age, star sign, when they usually listen, when they joined Spotify, the "How you're connected" screen (artist hop, genre, shared song and play count, listening age, shared-artist count) and the gifted song. It can be typed in or **filled in from Wrapped screenshots**, read on the device (below).
- **About you**: the same things about themselves. Optional, except the city plus at least 2 others, though every field they fill in makes matching sharper.

### Matching (`web/src/lib/match.ts`)

Two cards are compared in three ways:

| Comparison | What counts |
|---|---|
| My card's connection screen vs. theirs | Shared song, genre and shared-artist count. Since the screen should be the same on both twins' cards, it can't be guessed without the card. The artist hop, play count and listening age are **bonus** fields: they add when they agree and never count against a pair, because Spotify's twins are mostly one-way and the two cards often show different artists. |
| My card vs. their "about you", and their card vs. mine | Age (±1, since Wrapped predates birthdays), star sign, joined year and month. When they listen is a bonus field: people guess it. |
| Card city vs. where they live | PostGIS distance, within 100 km. A filter, not a score. |

Blank fields are skipped and never count against a pair. A card **describes** someone when they're in range and at least 2 of age, star sign and joined year/month were compared and all agree. From there:

- **Twin**: a card describes the other person, at least one music field (song, genre, artist hop, shared artists) agrees, and nothing that counts on the connection screen disagrees. Age, star sign and a city alone fit thousands of people in a big city, so music is required.
- **Perfect twin** 💯: a twin where each card describes the other, both ways. Fewer than 1 in 100 confirmed twins.
- **Possible twins** are split into "they match your twin's card" and "you match theirs". Those under a 50% score sit behind "Show weaker matches".
- **Audio cousins** 🎧: not twins, but clearly the same taste. Either person can offer it on a match page.

Results are shown as **dots**, not percentages: 6 for "about them" and 6 for music, each green (agrees), red (disagrees) or empty (nothing to compare), so three agreeing fields read as three dots and not "100%". The score behind them still ranks the list, and holds back below a minimum amount of evidence (`FULL_EVIDENCE`). When only age and star sign stand between two people, the page suggests a wrong birthday on someone's Spotify account (`birthdayOff`).

On a match page each person answers **"Yes, that's my twin"**, **"Let's be audio cousins"** or **"No, that's not my twin"**, which hides that card from them (they aren't told, and it can be undone). Contact details unlock only after **both** say yes, and only if both are 18+. The gifted song ("The real test") is a check only the real twin can pass.

### Numbers on the home page

- **Twin pairs found**: twin pairs (`isPerfect`, which is the same as a twin match: the name predates knowing twins are mostly one-way), met or still waiting on a yes, counted as pairs of *people* (accounts sharing a contact are one person). Hidden below 10, never padded. A line under it says how many are perfect twins.
- **"Wait… is it real, or just Spotify marketing?"** (`lib/proof.ts`): every twin card is checked against every listener it could describe, counting how many of 9 things agree, next to the same check with every star sign flipped (fake cards). Only the top of the scale (7–9 of 9) is shown, split into both-ways and one-way pairs, with the fake-card count on each row: below 7 real and fake cards look alike, and fake cards reach 7 too, just less often. Pairs whose cards show the same gifted song and play count (one copied from the other) or where someone said "not my twin" are left out, and so are pairs where both people said yes to the same third person (one person running both accounts). Accounts with the same contact ("instagram: anna" = "@anna") or identical cards count as one person, on both sides. Shown once at least one pair reaches 8 or 9, starting at the highest row that has pairs.
- Audio cousin pairs, new cards in the last hour (from 50) and how many are searching.

All of these are computed by crons (below) and stored, never in a page render. Pairs confirmed before the lifetime counter existed can be added once with `node db/backfill-perfect.mjs --before=<ISO time>` (dry run; add `--apply`).

### Fill in from screenshots

The twin card can be filled in from any of the 3 Wrapped screens (pick, drop or paste them). [Tesseract.js](https://github.com/naptha/tesseract.js) reads them **in the browser** and `lib/cardText.ts` parses the text; nothing is uploaded or stored. The OCR engine and English model are copied into `public/ocr/` on `npm install` (`scripts/ocr-assets.mjs`) and served from this site, not a CDN.

### Sharing

"Share my twin search" uses the native share sheet or copies a link, and can draw a 1080×1920 Story image locally (`lib/story.ts`). Once both people in a pair have said yes, they're asked whether they'd share their story (perfect twins get the "You matched both ways" version). The address goes to `story_optins`, is used only for that, and is deleted with the card. `node db/story-optins.mjs` lists them, pairs where both signed up first.

See [DESIGN.md](DESIGN.md) for the original launch-day design notes (some of it has since changed, as above).

## Privacy & security

- No accounts and no passwords. A random token lives in an httpOnly cookie, and only its SHA-256 hash is stored.
- No email unless you ask for match emails (see below). That address is kept apart from the contact and never shown to anyone.
- A private link (`/r/<token>`) restores the session on another device.
- Values of a candidate's fields are shown only where they match yours, so nobody can fish for answers.
- New submissions are rate-limited per IP (the IP is stored hashed).
- Users can delete their data at any time. Cards are deleted automatically by the privacy policy they were made under (see below).
- Screenshots are never uploaded or stored, only the typed fields.
- 18+ only (`MIN_AGE` in `lib/validate.ts`). Older cards under 18 are kept but left out of matching and every v2-only use; fixing a mistyped age brings them back.
- No third-party scripts: the OCR engine and fonts are served from this site. Vercel Web Analytics loads only while `NEXT_PUBLIC_ANALYTICS_UNTIL` is set to a future time, and sends paths with ids stripped (`TimedAnalytics.tsx`).

## Privacy policy versions

Each card records the policy it was made under in `users.policy` (`web/src/lib/policy.ts`):

- **v1**, cards made before the 5 Dec 2026 update ([/privacy/v1](https://www.audiotwinapp.com/privacy/v1)): everything is deleted 60 days after the card was made.
- **v2**, newer cards ([/privacy](https://www.audiotwinapp.com/privacy)): kept while used, deleted 24 months after the last visit or save (`users.last_seen_at`).

A v1 card moves to v2 only when its owner taps "Keep looking for my twin" on the matches page, which writes a `keep_card` row in `consents`. "Go back to 60 days" takes it back (and deletes the card if it's already past 60 days). The form sends the version it showed, so a page loaded before a policy change saves under the old one.

Rules for anything new built on the data:

- Matching works across both versions: both policies cover it.
- A v2-only use (analytics, exports, news emails, training on answers) may only touch a row if **every** card it refers to is v2. Read from the `v2.*` views in `db/schema.sql`, which apply that rule, with the read-only role from `db/analyst-role.sql`, never with the app's database user.
- Rows shared by two cards (confirmations, pairs, dismissals) are deleted with either card, so nothing about a v1 person outlives its 60 days through someone else's history.
- Retention runs in `purgeExpired` (`web/src/lib/retention.ts`): one indexed delete per version. Once no v1 cards are left, the v1 delete and its index can go.

## Statistics views

`stats.*` in `db/schema.sql` are totals for reports, over every card under both privacy policies. Groups under 10 are left out and cards under 18 are skipped, and `test/data-rules.test.ts` fails if a view breaks either rule:

- `stats.funnel_daily`, `stats.cards_by_campaign`: lifetime counters from `analytics_daily` (visits, cards, emails, pairs, shares).
- `stats.cards_by_policy`, `stats.retention_daily`: cards still held, and how many came back after 1, 7 and 30 days or through a match email.
- `stats.genres_by_place`, `stats.artists_by_country`, `stats.ages_by_country`: what people say about themselves ("About you"), by place.
- `stats.match_quality`: twin / cousin / not-my-twin answers by how many card fields agree (exact matches, rougher than `lib/match.ts`).

Query them with the read-only `analyst` role (`db/analyst-role.sql`), which sees `stats.*` and `v2.*` and nothing else.

## Stack

Next.js 16 (App Router, Server Actions, Cache Components) · Tailwind CSS 4 · Postgres + PostGIS · [GeoNames](https://www.geonames.org/) `cities1000` plus a hand-kept list of missing places for city search · Vercel + Neon

### City search

The city picker runs in the browser over static JSON shards in `public/cities/`, written at build time by `db/cities-export.mjs`. It is served from the CDN, so a search never runs a function or touches the database. The shards are gitignored; run `npm run db:cities` locally. The Vercel build writes them too, and **fails a production build** if the export can't run, since a site without them has a picker that finds nothing. Search ignores accents and punctuation (`db/city-key.mjs`): "Zurich" finds Zürich, "St.John's" finds St. John's.

Places GeoNames leaves out (suburbs, districts) go in `web/db/extra-cities.txt`, one per line, and are added on the next deploy. When someone can't find their town, the picker lets them report it. List the reports with `npm run db:city-reports`, add the town to `extra-cities.txt`, then clear it with `--done "Name" "Country"`. `npm run db:city-triage` sorts the reports first: junk (kept in `db/city-report-junk.txt`, add with `--junk "Name" "Country"`), already added, already there under that name, likely typos (with the close spelling it found), and really missing.

### Caching and cost

Match lists are not cached: the search takes about 15 ms in the database, and saving each list in Vercel's Runtime Cache cost about eight times what it saved in database transfer (Dec 2026). It runs once per request, so lists are always fresh.

`/find` is static; a saved card is fetched from `/api/me` only for browsers that have the `twin_has_card` flag cookie. The matches routes keep their prefetches static (`ensureStatic`).

## Running locally

Requires Node 20+ and Docker.

```bash
cd web
npm install
npm run db:up      # PostGIS on localhost:5433
npm run db:setup   # schema + cities (downloads GeoNames on first run)
npm run db:seed    # optional: fake listeners around Vienna
npm run db:cities  # city search shards in public/cities (the Vercel build writes them too)
npm run dev
```

Open http://localhost:3000. With seed data, visit http://localhost:3000/r/demo-token to sign in as a demo user (Velvet Otter) who already has a perfect twin, a possible twin and a weaker match.

The home page's numbers come from the crons. To fill them locally, start the dev server with `CRON_SECRET=<anything>` and call them once:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/stats
curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/proof
```

With the 6 seed cards they stay hidden anyway (each needs at least 10).

Checks (CI runs the first three on every PR): `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm test`, `npm run build`. Tests need the local Docker DB; they create and use a separate `twin_test` database (override with `TEST_DATABASE_URL`). `test/data-rules.test.ts` is the privacy gate (see [AGENTS.md](AGENTS.md)): if it fails, don't edit it to pass.

## Campaigns & funnel

Give each fan account its own link:

```
https://www.audiotwinapp.com/?ref=<slug>
```

To add a fan account, add its slug (lowercase, e.g. `deftones-fanpage`) to `CAMPAIGNS` in `web/src/lib/campaigns.ts` and deploy. Unknown `ref` values are counted as `other`, and visits without one as `direct`. The ref is remembered for 30 days in a first-party cookie, set in the browser, and attached to the card when it's submitted; the server re-checks it against the allowlist then. It's never forwarded or put in share links.

**Landing visits and form starts are no longer counted** (each cost a function call and a write on every visit). Older rows are still in the table, but the funnel starts at `cards`.

To see results per campaign over the last 30 days (pass another number for a different window):

```bash
cd web
DATABASE_URL='<neon url>' npm run db:funnel -- 30   # omit DATABASE_URL for the local DB
```

Or paste this into the Neon SQL editor:

```sql
SELECT campaign,
  sum(count) FILTER (WHERE event = 'card_submitted') AS cards,
  sum(count) FILTER (WHERE event = 'share_native')   AS native_shares,
  sum(count) FILTER (WHERE event = 'share_copy')     AS links_copied,
  sum(count) FILTER (WHERE event = 'share_download') AS images_downloaded,
  sum(count) FILTER (WHERE event = 'pair_confirmed') AS pairs,
  sum(count) FILTER (WHERE event IN ('perfect_pair_confirmed', 'perfect_pair_backfilled')) AS perfect_pairs
FROM analytics_daily
WHERE day > current_date - 30
GROUP BY campaign ORDER BY cards DESC NULLS LAST;
```

These are daily aggregate counters only: no URLs, tokens, contacts, cities or answers. `cards` counts only new cards saved to the database. `pairs` counts each pair where both said "that's my twin" once, and `perfect_pairs` the ones that were twin matches by `isPerfect` (the event name is older than knowing twins are mostly one-way). Audio cousin pairs are counted separately as `cousin_pair_confirmed`. Share columns count share *actions*. A share or download doesn't prove anything was posted.

Set `NEXT_PUBLIC_SITE_URL` if the site moves off `https://www.audiotwinapp.com`. Share links always point to that origin.

## Match emails

People can ask to be emailed when someone says they're their twin or audio cousin: a checkbox on the card form, or the box on the matches page. The address lives in `notify_emails`, apart from `users.contact`, and is deleted with the card.

- `/api/cron/notify` runs hourly (Vercel Cron, `vercel.json`). It emails people with a new yes since their last email, at most one email per person per 20 hours and 3 in all, and at most `EMAIL_DAILY_LIMIT` (default 100) a day across everyone. Whoever has waited longest for their email goes first.
- Nobody confirms an address when they type it in, so an unconfirmed address gets one email at most, from all the cards that use it. That email says someone entered the address, and opening its button confirms it (`notify_addresses`, keyed by a hash of the address). It's kept for 60 days and not deleted with the card, so deleting a card doesn't free the address for another first email.
- One network can turn match emails on (or change the address) for at most 3 cards a day (`NOTIFY_OPTIN_LIMIT`). Over that, the card still saves and the page says the emails aren't on.
- Each run first sends "we found your perfect twin" emails: for two-way perfect pairs (`findPerfectPairs`) that haven't met, to each side that hasn't said yes and hasn't been told about that twin (`perfect_notified`). Nobody's yes would ever announce these. Same limits.
- The email says how many people are waiting and nothing about who. Its button is `/r/<token>` with a fresh token in the `sessions` table, so it signs in on any device without replacing the card's own token. `/u/<token>` (the same token) stops the emails; mail apps' one-click unsubscribe posts there too.
- It does nothing until these are set in Vercel: `CRON_SECRET` (any long random string), `RESEND_API_KEY`, and `EMAIL_FROM` (e.g. `Audio Twin <hello@your-domain>`, on a domain verified in [Resend](https://resend.com)). Set `NEXT_PUBLIC_SITE_URL` to that domain too, so the links in emails match it.
- v2 cards can also tick "tell me when Audio Twin adds new ways to meet people" (a `news` row in `consents`, needs a match-email address). v1 cards never get these.
- `node db/send-test-email.mjs you@example.com` sends one sample email (needs `RESEND_API_KEY` and `EMAIL_FROM` in the environment) to check delivery and looks, without touching the database. Its links are placeholders.

## Problem reports

Users report problems at `/report` (linked in the footer and on the error page, which passes along the page and error reference). Reports are private: they go to the `reports` table, never to GitHub, because a matching problem usually needs someone's card to explain. A report can carry an optional reply email and, if the person ticks the box, a link to their card. Reports are deleted after 60 days.

Read them with `npm run db:reports` and remove one once it's handled with `--done <id>`. Don't copy anything personal from a report into a public issue.

People who prefer GitHub can open a public issue from the same page. Blank issues are off: the bug and "matching looks wrong" forms in `.github/ISSUE_TEMPLATE/` warn against posting cards or contacts, and point to the private form.

## Background jobs

Vercel Cron (`web/vercel.json`), each called with `Authorization: Bearer $CRON_SECRET`:

| Route | When | What |
|---|---|---|
| `/api/cron/stats` | every 2 hours | deletes everything past its retention (`purgeExpired`), then recomputes and stores the home page's match numbers |
| `/api/cron/notify` | hourly, :17 | perfect-twin emails, then match emails (see above) |
| `/api/cron/proof` | hourly, :41 | recomputes the "is it real?" numbers when they're over a day old (the query may run up to 4 minutes) |

Each keeps the last stored numbers if a run fails, so the pages never wait on these queries.

## Partner box (Equals)

A text-only cross-promotion box for the Equals app: not a paid ad, no partner scripts, and nothing about the visitor is sent to them. It shows only to cards that are 18+ (the static home page learns that from the `twin_partner` flag cookie, which grants nothing). Clicks are counted as `partner_equals_click`. Set `NEXT_PUBLIC_EQUALS_PARTNER=off` and redeploy to hide it; preview it at `/dev/partner` in `next dev`. See `web/src/lib/partners.ts`.

## Moving from audio-twin.vercel.app

The site started on `audio-twin.vercel.app` and moved to `www.audiotwinapp.com`. Cards saved on the old host have their cookie only there, so the logged-out matches page sends the browser once through the old host's `/migrate`, which swaps the cookie for a single-use, 2-minute hand-off code (`handoffs` table) and signs in on the new domain. The card's own token never appears in a URL. Everything else on the old host redirects (`next.config.ts`).

## Deploying

Import the repo in Vercel with **Root Directory** set to `web`, and add a Neon database from the Vercel Storage tab. The `vercel-build` script creates the schema, loads cities, and writes the city search shards on every deploy. It's idempotent, so it's safe to rerun. Preview deployments use the same database as production unless you give them their own.

Environment variables: `DATABASE_URL` (from Neon), `CRON_SECRET`, `RESEND_API_KEY` and `EMAIL_FROM` for emails, `NEXT_PUBLIC_SITE_URL` if the domain changes, `NEXT_PUBLIC_ANALYTICS_UNTIL` to switch analytics on for a while, `NEXT_PUBLIC_EQUALS_PARTNER=off` to hide the partner box.

`.github/workflows/smoke.yml` runs read-only checks against production (`scripts/smoke.mjs`, using `/api/health`) after every deploy and every 15 minutes. With a `VERCEL_TOKEN` secret it rolls a broken deploy back; either way it opens a `smoke-failure` issue, closed by the next passing run.

## Project layout

```
AGENTS.md        rules for AI agents (data, privacy policies, the CI gate); CLAUDE.md points here
web/
  db/            schema.sql (tables, v2.* and stats.* views), setup (idempotent), seed (dev),
                 cities-export, extra-cities.txt, analyst-role.sql, and owner scripts: funnel,
                 returns, reports, city-reports, city-triage, story-optins, backfill-perfect,
                 send-test-email
  scripts/       ocr-assets (postinstall), smoke (production checks)
  src/app/       pages: /, /find, /matches, /matches/[id], /how-it-works, /privacy (+ /v1), /terms,
                 /report, /delete; links: /r/[token] (sign in), /u/[token] (stop emails), /migrate;
                 api: submit, me, waiting, report, city-report, health, cron/{stats,notify,proof};
                 llms.txt, sitemap, robots
  src/lib/       match.ts (scoring, dots), data.ts (queries, session, caching), pairs.ts
                 (confirmations), submit.ts, policy.ts + retention.ts (privacy policies),
                 stats.ts + proof.ts (home page numbers), notify.ts + email*.ts, cardText.ts (OCR
                 parsing), story.ts (share image), cities.ts (browser search), copy.ts (all UI text)
  src/components/
  test/          vitest; most need the local Docker DB
docker-compose.yml   local PostGIS
```

## Contributors

Built and run by [Saba Momtselidze](https://github.com/Elmo33), with help from:

- **Brandon Ferrell** ([@bferrell16](https://github.com/bferrell16)): kept the site up under the launch traffic (outage handling, rate limits, caching), plus SEO and match-email fixes
- **Miguel López Cobo** ([@NerokArtworks](https://github.com/NerokArtworks)): mobile UX polish on the find form, and a confirmation step before deleting your data
- **shtorin** ([@shtorin](https://github.com/shtorin)): filling in the twin card from Wrapped screenshots, read on your device, plus `llms.txt` so AI assistants can describe the site
- **Jacob Paris** ([@jacobparis](https://github.com/jacobparis)): fast, cheap city search served from static files

## Supporting the project

The site is free and has no ads. It doesn't take donations.

## Contributing

PRs welcome. Open an issue first for anything bigger than a small fix, so we can agree on the approach.

1. Fork, branch off `main`, and follow [Running locally](#running-locally).
2. Before opening the PR, run `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm test` and `npm run build` in `web/`.
3. Keep it privacy-first: no new personal data, trackers or third-party scripts without discussing it in an issue and updating the privacy policy. Read [AGENTS.md](AGENTS.md) before touching anything that reads, stores or deletes data (it applies to people too), and fill in the PR template's "Data changes" section, even if it's "none".
4. Every PR needs the owner's approval to merge (`.github/CODEOWNERS`), contributors' included.
5. Sign the [Contributor License Agreement](CLA.md). A bot asks you on your first PR: reply with the sentence it gives you. You keep the copyright to your work; the agreement lets the project keep using it if it ever changes license or moves into a company.

Found a security problem? Don't open a public issue. Use GitHub's private vulnerability reporting on the repo instead.

## License

[MIT](LICENSE). City data from [GeoNames](https://www.geonames.org/) is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
