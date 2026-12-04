import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    return [
      {
        // The old vercel.app address forwards to the custom domain, keeping the path and query
        // (so ?ref= share links still count). Preview deployments use other hosts and are untouched.
        // Except /migrate (exactly): the old host's session cookie only reaches the old host, so that
        // route runs there to move a card saved before the move (src/app/migrate/route.ts).
        source: "/:path((?!migrate$).*)",
        has: [{ type: "host", value: "audio-twin.vercel.app" }],
        destination: "https://www.audiotwinapp.com/:path",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        // Every page: no framing by other sites (clickjacking on the yes/no buttons), no MIME sniffing,
        // only the origin as referrer to other sites, and no access to camera, mic or location.
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
        ],
      },
      {
        // The screenshot reader's engine (scripts/ocr-assets.mjs): ~7 MB, changes only with a
        // dependency update, so browsers keep it a day like the city shards.
        source: "/ocr/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
      {
        // City search shards (db/cities-export.mjs). Rebuilt on deploy, but the data barely changes,
        // so browsers keep them a day instead of revalidating every lookup.
        source: "/cities/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
