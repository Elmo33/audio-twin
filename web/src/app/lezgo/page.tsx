import type { Metadata } from "next";
import { PhoneShot } from "@/components/PhoneShot";
import { t } from "@/lib/copy";
import { publicPage } from "@/lib/seo";
import { LezgoLinks } from "./LezgoLinks";

const L = t.lezgo;

export const metadata: Metadata = {
  title: L.metaTitle,
  ...publicPage("/lezgo", L.metaTitle, L.metaDescription),
};

/** The stop between the home page's "help me" and the app: how to use Lezgo with nothing in your city. */
export default function LezgoPage() {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-12 pt-6 sm:px-5 sm:pt-10">
      <h1 className="max-w-4xl text-5xl font-black leading-[0.95] tracking-tight sm:text-7xl">{L.title}</h1>
      <div className="mt-10 grid gap-10 md:grid-cols-2 md:gap-6">
        <section>
          <h2 className="text-2xl font-black">{L.beforeTitle}</h2>
          <p className="mt-1 text-muted">{L.beforeBody}</p>
          <ul className="mt-5 space-y-3">
            {L.chats.map((c, i) => (
              <li key={i} className="rounded-2xl bg-elevated p-4">
                <p className="text-sm font-bold text-muted">{c.who}</p>
                <p className="ml-auto mt-1 w-fit rounded-2xl bg-subtle px-3.5 py-2">{c.you}</p>
                <p className="mt-2 w-fit rounded-2xl bg-black/40 px-3.5 py-2">{c.them}</p>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="text-2xl font-black text-[#ff8255]">{L.afterTitle}</h2>
          <p className="mt-1 text-muted">{L.afterBody}</p>
          <PhoneShot src="/lezgo/chat.webp" alt={L.chatAlt} className="mt-5 max-w-[310px]" />
        </section>
      </div>
      <section className="mt-12 rounded-3xl bg-[#ff6b35] p-6 text-black sm:p-10">
        <h2 className="max-w-2xl text-3xl font-black leading-tight tracking-tight sm:text-4xl">{L.emptyTitle}</h2>
        <p className="mt-3 max-w-2xl text-lg font-semibold">{L.emptyBody}</p>
        <LezgoLinks />
        <p className="mt-4 text-sm font-semibold text-black/80">{L.need}</p>
      </section>
    </div>
  );
}
