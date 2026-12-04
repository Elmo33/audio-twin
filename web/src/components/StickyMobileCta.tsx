"use client";

import { track } from "@vercel/analytics";
import { CampaignLink } from "@/components/CampaignLink";
import { useStickyMobileCtaVisibility } from "@/components/useStickyMobileCtaVisibility";
import { t } from "@/lib/copy";

export function StickyMobileCta() {
  const visible = useStickyMobileCtaVisibility();

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-base/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.3)] backdrop-blur transition-all duration-200 md:hidden motion-reduce:transition-none ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0"
      }`}
    >
      <CampaignLink
        href="/find"
        tabIndex={visible ? undefined : -1}
        onClick={() => track("sticky_mobile_cta_click")}
        className="btn-primary min-h-12 w-full px-4 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-base"
      >
        {t.landing.cta}
      </CampaignLink>
    </div>
  );
}
