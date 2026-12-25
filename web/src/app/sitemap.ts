import type { MetadataRoute } from "next";
import { PUBLIC_ORIGIN } from "@/lib/site";

// Public landing pages only. Never list matches, recovery links or anything user-generated.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: PUBLIC_ORIGIN, changeFrequency: "weekly", priority: 1 },
    { url: `${PUBLIC_ORIGIN}/find`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${PUBLIC_ORIGIN}/how-it-works`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${PUBLIC_ORIGIN}/lezgo`, changeFrequency: "monthly", priority: 0.5 },
  ];
}
