"use client";

import { useEffect, useState } from "react";

const HERO_CTA = "[data-sticky-mobile-cta-hero]";
const STOP_TARGETS = "[data-sticky-mobile-cta-stop]";

/** Show the sticky CTA once the hero button scrolls past, until the final CTA/footer reaches view. */
export function useStickyMobileCtaVisibility() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const heroButton = document.querySelector<HTMLElement>(HERO_CTA);
    if (!heroButton || !("IntersectionObserver" in window)) return;

    const stopTargets = Array.from(
      document.querySelectorAll<HTMLElement>(STOP_TARGETS)
    );
    const targets = [heroButton, ...stopTargets];
    const latestEntries = new Map<Element, IntersectionObserverEntry>();

    // Keep the sticky CTA up while the final CTA/footer is still underneath the fixed bar.
    // The bottom inset moves the stop boundary above the bar, so it only hides once the stop
    // target reaches the unobscured part of the screen.
    const observer = new IntersectionObserver(
      (batch) => {
        for (const entry of batch) {
          latestEntries.set(entry.target, entry);
        }
        if (latestEntries.size !== targets.length) return;

        const heroEntry = latestEntries.get(heroButton);
        if (!heroEntry) return;

        const heroButtonPassed =
          !heroEntry.isIntersecting && heroEntry.boundingClientRect.top < 0;
        const reachedStopTarget = stopTargets.some((target) => {
          const entry = latestEntries.get(target);
          return !!entry && (entry.isIntersecting || entry.boundingClientRect.top < 0);
        });

        setVisible(heroButtonPassed && !reachedStopTarget);
      },
      { rootMargin: "0px 0px -104px 0px" },
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  return visible;
}
