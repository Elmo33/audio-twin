# Rules for AI agents working on Audio Twin

Almost all of this code is written with AI. These rules exist so that no change, however small, mixes up people's data. Read them before touching anything that reads, stores or deletes data. The Next.js notes are in `web/AGENTS.md`.

## Two privacy policies, one database

Every card records the privacy policy it was made under in `users.policy` (`web/src/lib/policy.ts`, README "Privacy policy versions"):

- **v1**, older cards: everything is deleted 60 days after the card was made. That's a promise to real people. Never extend it.
- **v2**, newer cards, and v1 cards whose owner tapped "Keep looking for my twin" (a `keep_card` row in `consents`).

Hard rules:

1. **Never change a card's policy** outside `lib/policy.ts` (keep / go back, always with a `consents` row) and `lib/submit.ts` (new cards). Never backfill or migrate v1 cards to v2 in SQL, a script or a migration, even if asked to "clean up".
2. **Never delete cards** except through `deleteExpiredCards` / `purgeExpired` and Delete my data.
3. **Anything v2-only** (analytics, exports, news emails, training or tuning on answers, partner features) may only use a row if *every* card it refers to is v2. Read from the `v2.*` views, never from the base tables.
4. **New table or column with personal data**: it must hang off `users` with `ON DELETE CASCADE` (or get its own clock in `lib/retention.ts`), and `/privacy` must say what it stores and why. Add it to the lists in `web/test/data-rules.test.ts` only after that.
5. **No new purpose without the policy saying so.** Emailing people, sharing data with a partner, or using data for anything `/privacy` doesn't describe needs a privacy-policy change first. For v1 cards it needs their opt-in, which `/privacy/v1` doesn't give.
6. **Under-18 cards** stay out of matching and out of every v2-only use.
7. **Never touch the production database** from an agent session: no production `DATABASE_URL`, no write or destructive Neon tools on the production branch. Use the local Docker database or a Neon branch. Read-only analysis runs as the `analyst` role: start the transaction with `SET LOCAL ROLE analyst` (`web/db/analyst-role.sql`; it has no login). Reading base tables on production needs the owner's explicit OK for that question, in a `READ ONLY` transaction.

## When a gate fails

`web/test/data-rules.test.ts` runs in CI on every PR. If it fails, **don't edit the test or its lists to make it pass**. Stop, and tell the owner which rule the change hits and what the privacy policy would need. The owner decides.

## Every PR

- Run `npm run lint`, `npx next typegen && npx tsc --noEmit` and `npm test` in `web/`.
- Fill in the "Data changes" section of the PR template honestly, including "none".
