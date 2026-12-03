"use client";

import Image from "next/image";
import { Fragment, useSyncExternalStore } from "react";
import { trackEvent } from "@/app/actions";
import { t } from "@/lib/copy";
import { EQUALS_URL, equalsVariant, type PartnerVariant } from "@/lib/partners";
import { ADULT_FLAG, SESSION_FLAG } from "@/lib/session-flag";

const p = t.partner;

/** Draws {brand} and {n} in the body bold. */
function Body() {
  const bold: Record<string, string> = { brand: p.brand, n: p.n };
  return (
    <>
      {p.body.split(/(\{\w+\})/).map((part, i) => {
        const key = part.match(/^\{(\w+)\}$/)?.[1];
        return key && bold[key] ? (
          <strong key={i} className="font-bold">
            {bold[key]}
          </strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        );
      })}
    </>
  );
}

function onClick() {
  void trackEvent("partner_equals_click");
}

/**
 * The Equals partner box. "minimal" is text and a button; "big" adds three app screenshots.
 * Render it only for adults: Equals is a chat app with strangers, so the box is 18+ only.
 */
export function PartnerEquals({ variant }: { variant: PartnerVariant }) {
  const big = variant === "big";
  return (
    <section
      aria-labelledby={`partner-equals-${variant}`}
      className={
        big
          ? "rounded-2xl bg-[#1010ff] p-5 text-center text-white sm:p-8"
          : "rounded-xl border border-white/10 bg-elevated p-5 text-center sm:p-8"
      }
    >
      <p
        className={`mx-auto w-fit rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
          big ? "border-white/50 text-white" : "border-white/25 text-muted"
        }`}
      >
        {p.label}
      </p>
      <h2 id={`partner-equals-${variant}`} className="mt-3 text-2xl font-black tracking-tight sm:text-3xl">
        {p.title}
      </h2>
      <p className={`mx-auto mt-3 max-w-xl ${big ? "text-white" : "text-white/85"}`}>
        <Body />
      </p>
      <a
        href={EQUALS_URL}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={onClick}
        className={`btn mt-5 rounded-full px-7 ${big ? "bg-white text-[#1010ff] hover:bg-white/90" : "bg-white text-black hover:bg-white/85"}`}
      >
        <span>
          {p.ctaBefore} <strong className="font-black">{p.brand}</strong>!
        </span>
      </a>
      {big && (
        <a
          href={EQUALS_URL}
          target="_blank"
          rel="sponsored noopener noreferrer"
          onClick={onClick}
          tabIndex={-1}
          aria-hidden
          className="mt-6 grid grid-cols-3 gap-2 sm:gap-3"
        >
          {p.shots.map((s) => (
            <Image
              key={s.src}
              src={s.src}
              alt=""
              width={480}
              height={1041}
              unoptimized
              loading="lazy"
              className="h-auto w-full rounded-xl"
            />
          ))}
        </a>
      )}
      <p className={`mt-4 text-xs ${big ? "text-white/80" : "text-muted"}`}>{p.note}</p>
    </section>
  );
}

const hasCookie = (name: string) => document.cookie.split("; ").includes(`${name}=1`);
const noop = () => () => {};

/**
 * Landing-page slot. The page is static, so it shows the box only once the browser says this visitor
 * has a saved card marked 18+ (cookies set by the matches page). Everyone else sees nothing.
 */
export function PartnerLanding() {
  const adult = useSyncExternalStore(noop, () => hasCookie(SESSION_FLAG) && hasCookie(ADULT_FLAG), () => false);
  const variant = equalsVariant();
  if (!adult || !variant) return null;
  return <PartnerEquals variant={variant} />;
}
