import { REPO_URL } from "@/lib/site";

/**
 * A link to a new public GitHub issue, prefilled from the bug form in .github/ISSUE_TEMPLATE/bug.yml
 * (GitHub fills fields whose id matches a query parameter). Only technical details go in: never a
 * private link, a card or contact details, because issues are public.
 */
export function githubIssueUrl(details: { page?: string | null; ref?: string | null; browser?: string | null }) {
  const q = new URLSearchParams({ template: "bug.yml" });
  if (details.page) q.set("page", details.page.split(/[?#]/)[0]);
  if (details.ref) q.set("ref", details.ref);
  if (details.browser) q.set("browser", details.browser.slice(0, 300));
  return `${REPO_URL}/issues/new?${q}`;
}
