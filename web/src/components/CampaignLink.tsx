"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentProps } from "react";
import { OLD_CAMPAIGN_COOKIE, withCampaign } from "@/lib/campaigns";

/**
 * A link that keeps the visit's campaign (`?ref=`) in its URL, so a card submitted on /find is
 * attributed to it without a cookie (see lib/campaigns.ts). Renders the plain link first: the landing
 * page is static, so the URL is only read in the browser.
 */
export function CampaignLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, "href"> & { href: string }) {
  const [to, setTo] = useState(href);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the URL after hydration
    setTo(withCampaign(href, location.search));
    // Attribution used to be kept in a 30-day cookie; clear it where it's still set.
    if (document.cookie.split("; ").some((c) => c.startsWith(`${OLD_CAMPAIGN_COOKIE}=`)))
      document.cookie = `${OLD_CAMPAIGN_COOKIE}=; max-age=0; path=/`;
  }, [href]);
  return (
    <Link href={to} {...rest} />
  );
}
