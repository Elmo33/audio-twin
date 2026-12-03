import type { Metadata } from "next";
import { t } from "@/lib/copy";
import { publicPage } from "@/lib/seo";
import { FindIntro } from "./FindIntro";
import { FindLoader } from "./FindLoader";

export const metadata: Metadata = { title: t.find.metaTitle, ...publicPage("/find", t.find.metaTitle, t.find.metaDescription) };

// Fully static, so a visit or a prefetch is served from the CDN without running a function. A saved
// card is loaded in the browser instead (FindLoader), only for people who have one.
export const ensureStatic = "navigation";

// The loading state is the intro card with Start disabled, not an interactive form: it's replaced
// once the saved card (if any) is known, and anything typed into a form here would be wiped.
export default function FindPage() {
  return <FindLoader skeleton={<FindIntro />} />;
}
