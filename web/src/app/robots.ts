import type { MetadataRoute } from "next";
import { INDEXABLE } from "@/lib/seo";
import { PUBLIC_ORIGIN } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  if (!INDEXABLE) return { rules: { userAgent: "*", disallow: "/" } };
  // Private pages aren't disallowed here: crawlers must be able to fetch them to see their noindex.
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: `${PUBLIC_ORIGIN}/sitemap.xml`,
  };
}
