import { t } from "./copy";
import { HOME_DESCRIPTION, SITE_NAME } from "./seo";
import { INSTAGRAM_URL, REPO_URL, X_URL } from "./site";

/** Header and facts shared by /llms.txt and /llms-full.txt. */
function intro(origin: string): string[] {
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${HOME_DESCRIPTION}`,
    "",
    `${SITE_NAME} (${origin}) is a free, independent, open-source fan site for the Audio Twin card in Spotify Wrapped 2026. It is not affiliated with Spotify. People looking for their Audio Twin start at ${origin}/find.`,
    "",
    "- No Spotify login. People copy the clues from their twin's card (city, age, star sign, listening time, join date, the \"How you're connected\" and \"From your twin's library\" screens) and add a few things about themselves.",
    "- Screenshots of the Wrapped screens can fill the form in. They're read on the person's device and never uploaded or stored.",
    "- Twins find each other only once both have added their cards. Contact details stay hidden until both confirm the match, and contact exchange is 18+ only.",
    "- People can delete everything they submitted right away, and cards are deleted automatically once they're no longer used.",
    "",
  ];
}

/**
 * /llms.txt (https://llmstxt.org): what the site is and where its public pages are, for AI assistants
 * that answer "how do I find my Spotify Audio Twin?". Built from the site's own copy so it can't drift
 * from the pages. Public pages only, like the sitemap: never matches, private links or user content.
 * After the summary, sections are link lists only, as the format asks; the FAQ is in llmsFullText.
 */
export function llmsText(origin: string): string {
  const url = (path: string) => `${origin}${path}`;
  return [
    ...intro(origin),
    "## Pages",
    "",
    `- [${t.find.metaTitle}](${url("/find")}): ${t.find.metaDescription}`,
    `- [${t.how.metaTitle}](${url("/how-it-works")}): ${t.how.description}`,
    `- [${t.how.faqTitle}](${url("/how-it-works#faq")}): Answers about Audio Twins, privacy, picking the city and fields the card doesn't show.`,
    `- [${t.common.privacy}](${url("/privacy")}): What ${SITE_NAME} stores, why, for how long, and how to delete it.`,
    `- [${t.common.terms}](${url("/terms")}): The rules for using ${SITE_NAME}.`,
    "",
    "## Optional",
    "",
    `- [Full text with the FAQ](${url("/llms-full.txt")}): This file plus every FAQ answer, in one plain-text page.`,
    `- [Source code on GitHub](${REPO_URL}): The site is open source (MIT).`,
    ...[
      X_URL && `- [${SITE_NAME} on X](${X_URL})`,
      INSTAGRAM_URL && `- [${SITE_NAME} on Instagram](${INSTAGRAM_URL})`,
    ].filter((l): l is string => Boolean(l)),
    "",
  ].join("\n");
}

/** /llms-full.txt: the same introduction plus the full how-it-works FAQ, for assistants that read whole pages. */
export function llmsFullText(origin: string): string {
  return [
    ...intro(origin),
    `More: ${origin}/llms.txt lists the site's pages.`,
    "",
    `## ${t.how.faqTitle}`,
    "",
    ...t.how.faq.flatMap(({ q, a }) => [`### ${q}`, "", a, ""]),
  ].join("\n");
}
