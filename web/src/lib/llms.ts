import { t } from "./copy";
import { HOME_DESCRIPTION, SITE_NAME } from "./seo";
import { INSTAGRAM_URL, REPO_URL, X_URL } from "./site";

/**
 * /llms.txt (https://llmstxt.org): what the site is and where to send people, for AI assistants that
 * answer "how do I find my Spotify Audio Twin?". Built from the site's own copy so it can't drift from
 * the pages. Public pages only, like the sitemap: never matches, private links or user content.
 */
export function llmsText(origin: string): string {
  const url = (path: string) => `${origin}${path}`;
  const links = [
    `- [${t.find.metaTitle}](${url("/find")}): ${t.find.metaDescription}`,
    `- [${t.how.metaTitle}](${url("/how-it-works")}): ${t.how.description}`,
    `- [${t.common.privacy}](${url("/privacy")}): What ${SITE_NAME} stores, why, for how long, and how to delete it.`,
    `- [${t.common.terms}](${url("/terms")}): The rules for using ${SITE_NAME}.`,
  ];
  const elsewhere = [
    `- [Source code on GitHub](${REPO_URL}): The site is open source (MIT).`,
    X_URL && `- [${SITE_NAME} on X](${X_URL})`,
    INSTAGRAM_URL && `- [${SITE_NAME} on Instagram](${INSTAGRAM_URL})`,
  ].filter(Boolean);

  return [
    `# ${SITE_NAME}`,
    "",
    `> ${HOME_DESCRIPTION}`,
    "",
    `${SITE_NAME} (${origin}) is a free, independent, open-source fan site for the Audio Twin card in Spotify Wrapped 2026. It is not affiliated with Spotify. People looking for their Audio Twin start at ${url("/find")}.`,
    "",
    "- No Spotify login. People copy the clues from their twin's card (city, age, star sign, listening time, join date, the \"How you're connected\" and \"From your twin's library\" screens) and add a few things about themselves.",
    "- Screenshots of the Wrapped screens can fill the form in. They're read on the person's device and never uploaded or stored.",
    `- ${t.how.description}`,
    "- Twins find each other only once both have added their cards. Contact details stay hidden until both confirm the match, and contact exchange is 18+ only.",
    "- Answers are deleted after 60 days, or right away by the person who added them.",
    "",
    "## Pages",
    "",
    ...links,
    "",
    `## ${t.how.faqTitle}`,
    "",
    ...t.how.faq.flatMap(({ q, a }) => [`### ${q}`, "", a, ""]),
    "## Optional",
    "",
    ...elsewhere,
    "",
  ].join("\n");
}
