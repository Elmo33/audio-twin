// Usage: node scripts/smoke.mjs [base-url]
// Read-only smoke test against a live deployment (production by default). It never submits a card,
// confirms a match or sends an email, so it can't create a test profile that real people get
// matched with. Run by .github/workflows/smoke.yml after each production deploy and on a schedule.
//
// Env:
//   SMOKE_BASE_URL   site to check (default: https://www.audiotwinapp.com, or the first argument)
//   SMOKE_LEGACY_URL old address that should forward to it (default: https://audio-twin.vercel.app
//                    when checking production; set to an empty string to skip those checks)
//   EXPECT_COMMIT    full git SHA the deployment should report; the run waits (up to
//                    COMMIT_WAIT_SECONDS) for /api/health to report it before checking the rest
//   COMMIT_WAIT_SECONDS  default 180
//   GITHUB_STEP_SUMMARY  set by GitHub Actions; a results table is appended to it

import { appendFileSync } from "node:fs";

const BASE = (process.argv[2] ?? process.env.SMOKE_BASE_URL ?? "https://www.audiotwinapp.com").replace(/\/+$/, "");
const EXPECT_COMMIT = process.env.EXPECT_COMMIT?.trim() || null;
const COMMIT_WAIT_MS = Number(process.env.COMMIT_WAIT_SECONDS ?? 180) * 1000;
const PRODUCTION = "https://www.audiotwinapp.com";
const LEGACY = (process.env.SMOKE_LEGACY_URL ?? (BASE === PRODUCTION ? "https://audio-twin.vercel.app" : "")).replace(/\/+$/, "");
const TIMEOUT_MS = 15_000;
const SLOW_MS = 5_000;
const UA = "AudioTwinSmoke/1.0 (+https://github.com/Elmo33/audio-twin)";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(path, init = {}) {
  const started = Date.now();
  // A query string keeps CDN-cached HTML from hiding a broken deployment.
  const sep = path.includes("?") ? "&" : "?";
  const url = `${BASE}${path}${init.method && init.method !== "GET" ? "" : `${sep}smoke=${started}`}`;
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...init,
    headers: { "User-Agent": UA, ...init.headers },
  });
  const body = await res.text();
  return { res, body, ms: Date.now() - started };
}

const json = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

function expect(cond, message) {
  if (!cond) throw new Error(message);
}

// The old host, without following redirects: the hop itself is what's checked.
async function legacy(path) {
  const started = Date.now();
  const res = await fetch(`${LEGACY}${path}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "User-Agent": UA },
  });
  await res.arrayBuffer();
  return { res, body: "", ms: Date.now() - started };
}

const legacyChecks = !LEGACY
  ? []
  : [
      ...[
        ["/", "/"],
        ["/matches?ref=smoke", "/matches?ref=smoke"],
        ["/r/smoke-not-a-token", "/r/smoke-not-a-token"],
      ].map(([path, to]) => ({
        name: `old host ${path} forwards (308, path and query kept)`,
        fetch: () => legacy(path),
        verify({ res }) {
          expect(res.status === 308, `status ${res.status}`);
          expect(res.headers.get("location") === `${BASE}${to}`, `location ${res.headers.get("location")}`);
        },
      })),
      {
        // Runs on the old host so its session cookie arrives (src/app/migrate/route.ts). Without one it
        // must still land somewhere useful, and never be cached or leak a referrer.
        name: "old host /migrate without a card goes to /matches, uncached",
        fetch: () => legacy("/migrate"),
        verify({ res }) {
          expect(res.status === 307, `status ${res.status} (308 means the catch-all redirect swallowed /migrate)`);
          expect(res.headers.get("location") === `${BASE}/matches`, `location ${res.headers.get("location")}`);
          expect(res.headers.get("cache-control") === "private, no-store", `cache-control ${res.headers.get("cache-control")}`);
          expect(res.headers.get("referrer-policy") === "no-referrer", `referrer-policy ${res.headers.get("referrer-policy")}`);
          expect(/\bcookie\b/i.test(res.headers.get("vary") ?? ""), `vary ${res.headers.get("vary")}`);
        },
      },
    ];

const checks = [
  {
    name: "health: function reaches the database",
    path: "/api/health",
    verify({ res, body }) {
      const data = json(body);
      expect(res.status === 200, `status ${res.status}: ${body.slice(0, 200)}`);
      expect(data?.ok === true && data?.db === true, `unexpected body: ${body.slice(0, 200)}`);
    },
  },
  {
    name: "home page renders",
    path: "/",
    verify({ res, body }) {
      expect(res.status === 200, `status ${res.status}`);
      expect(res.headers.get("content-type")?.includes("text/html"), "not HTML");
      expect(/Audio Twin/i.test(body), "page doesn't mention Audio Twin");
    },
  },
  ...["/find", "/how-it-works", "/lezgo", "/privacy", "/terms"].map((path) => ({
    name: `page ${path}`,
    path,
    verify({ res }) {
      expect(res.status === 200, `status ${res.status}`);
    },
  })),
  {
    name: "robots.txt and sitemap",
    path: "/sitemap.xml",
    async verify({ res, body }) {
      expect(res.status === 200 && body.includes("<urlset"), `sitemap status ${res.status}`);
      const robots = await request("/robots.txt");
      expect(robots.res.status === 200, `robots.txt status ${robots.res.status}`);
    },
  },
  {
    name: "llms.txt and llms-full.txt",
    path: "/llms.txt",
    async verify({ res, body }) {
      expect(res.status === 200, `llms.txt status ${res.status}`);
      expect(res.headers.get("content-type")?.includes("text/plain"), "llms.txt isn't plain text");
      expect(body.startsWith("# Audio Twin"), `llms.txt starts with ${JSON.stringify(body.slice(0, 40))}`);
      const full = await request("/llms-full.txt");
      expect(full.res.status === 200, `llms-full.txt status ${full.res.status}`);
      expect(full.body.includes("## FAQ"), "llms-full.txt has no FAQ");
    },
  },
  {
    name: "city search shard (built from the DB at deploy time)",
    // "lo": London, Los Angeles... Always has entries, so a 404 means the export was skipped.
    path: "/cities/6c6f.json",
    verify({ res, body }) {
      expect(res.status === 200, `status ${res.status}`);
      expect(json(body) && typeof json(body) === "object", "not JSON");
    },
  },
  {
    name: "api/me answers anonymously",
    path: "/api/me",
    verify({ res, body }) {
      expect(res.status === 200, `status ${res.status}`);
      expect(json(body) === null, `expected null, got ${body.slice(0, 200)}`);
    },
  },
  {
    name: "api/waiting answers anonymously",
    path: "/api/waiting",
    verify({ res, body }) {
      expect(res.status === 200, `status ${res.status}`);
      expect(json(body)?.waiting === 0, `unexpected body: ${body.slice(0, 200)}`);
    },
  },
  {
    // The function runs and its CSRF guard rejects the request before anything is read or written.
    name: "api/submit rejects cross-origin posts (no write)",
    path: "/api/submit",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://smoke.invalid" },
      body: "{}",
    },
    verify({ res }) {
      expect(res.status === 403, `expected 403, got ${res.status}`);
    },
  },
  ...legacyChecks,
];

async function waitForCommit() {
  const deadline = Date.now() + COMMIT_WAIT_MS;
  let last = "no response";
  while (Date.now() < deadline) {
    try {
      const { res, body } = await request("/api/health");
      const commit = json(body)?.commit;
      if (commit && commit === EXPECT_COMMIT) return { ok: true, detail: commit.slice(0, 12) };
      last = `status ${res.status}, serving ${commit ? commit.slice(0, 12) : "unknown commit"}`;
    } catch (e) {
      last = e.message;
    }
    await sleep(10_000);
  }
  return { ok: false, detail: `still not serving ${EXPECT_COMMIT.slice(0, 12)} after ${COMMIT_WAIT_MS / 1000}s (${last})` };
}

async function run(check) {
  let error;
  // One retry: a single cold start or network blip shouldn't page anyone or roll back a deploy.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = check.fetch ? await check.fetch() : await request(check.path, check.init);
      await check.verify(result);
      return { ok: true, ms: result.ms, attempt };
    } catch (e) {
      error = e;
      if (attempt === 1) await sleep(5_000);
    }
  }
  return { ok: false, error: error?.message ?? String(error) };
}

const rows = [];
let failed = 0;

console.log(`Smoke testing ${BASE}`);
if (EXPECT_COMMIT) {
  const r = await waitForCommit();
  rows.push(["deployed commit is live", r.ok ? "✅" : "❌", r.detail]);
  console.log(`${r.ok ? "PASS" : "FAIL"}  deployed commit is live  ${r.detail}`);
  if (!r.ok) failed++;
}

for (const check of checks) {
  const r = await run(check);
  const detail = r.ok
    ? `${r.ms} ms${r.ms > SLOW_MS ? " (slow)" : ""}${r.attempt > 1 ? ", passed on retry" : ""}`
    : r.error;
  rows.push([check.name, r.ok ? "✅" : "❌", detail]);
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${check.name}  ${detail}`);
  if (!r.ok) failed++;
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const table = rows.map((r) => `| ${r.map((c) => String(c).replaceAll("|", "\\|")).join(" | ")} |`).join("\n");
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Smoke test: ${BASE}\n\n| Check | | Detail |\n|---|---|---|\n${table}\n\n`,
  );
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
