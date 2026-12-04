"use client";

import { useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { t } from "@/lib/copy";
import { githubIssueUrl } from "@/lib/github-issue";
import { SESSION_FLAG } from "@/lib/session-flag";

type Kind = (typeof t.report.kinds)[number]["id"];
type State = "idle" | "sending" | "sent" | "short" | "email" | "limited" | "failed";

const noSubscribe = () => () => {};
const KINDS = t.report.kinds.map((k) => k.id) as readonly string[];

/** The private "Report a problem" form. Sends to /api/report; nothing here is ever made public. */
export function ReportForm() {
  const L = t.report;
  const params = useSearchParams();
  // Only a path on this site, and never a private link (/r/…, /u/…).
  const fromParam = params.get("from");
  const from = fromParam?.startsWith("/") && !/^\/(r|u)\//.test(fromParam) ? fromParam.split(/[?#]/)[0] : null;
  const ref = params.get("ref")?.slice(0, 64) ?? null;
  const askedKind = params.get("kind");

  const [kind, setKind] = useState<Kind | null>(askedKind && KINDS.includes(askedKind) ? (askedKind as Kind) : ref ? "bug" : null);
  const [message, setMessage] = useState("");
  const [replyTo, setReplyTo] = useState("");
  // Browser-only details, read after hydration (the page is static).
  const hasCard = useSyncExternalStore(noSubscribe, () => document.cookie.split("; ").includes(`${SESSION_FLAG}=1`), () => false);
  const browser = useSyncExternalStore(noSubscribe, () => navigator.userAgent, () => null);
  const [includeCard, setIncludeCard] = useState<boolean | null>(null);
  const [state, setState] = useState<State>("idle");

  // Ticked by default only for matching problems, where we can't check anything without the card.
  const withCard = hasCard && (includeCard ?? kind === "matching");

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!kind || message.trim().length < 5) return setState("short");
    setState("sending");
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, message, replyTo, page: from, ref, userAgent: browser, includeCard: withCard }),
        signal: AbortSignal.timeout?.(15_000),
      });
      if (res.ok) return setState("sent");
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setState(res.status === 429 ? "limited" : body?.error === "bad_email" ? "email" : res.status === 422 ? "short" : "failed");
    } catch {
      setState("failed");
    }
  }

  if (state === "sent")
    return (
      <p role="status" className="mt-8 rounded-xl bg-elevated p-5 text-lg sm:p-6">
        {L.thanks}
      </p>
    );

  const error =
    state === "short" ? L.tooShort : state === "email" ? L.badEmail : state === "limited" ? L.limited : state === "failed" ? L.failed : null;

  return (
    <>
      <form onSubmit={send} className="mt-8 space-y-6 rounded-xl bg-elevated p-5 sm:p-6">
        <fieldset>
          <legend className="font-bold">{L.kindLabel}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {t.report.kinds.map((k) => (
              <label
                key={k.id}
                className={`flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm ${
                  kind === k.id ? "border-accent bg-accent/10" : "border-white/15 hover:border-white/40"
                }`}
              >
                <input type="radio" name="kind" value={k.id} checked={kind === k.id} onChange={() => setKind(k.id)} />
                {k.label}
              </label>
            ))}
          </div>
          {kind === "privacy" && <p className="mt-3 text-sm text-muted">{L.privacyNote}</p>}
        </fieldset>

        <label className="block font-bold">
          {L.message}
          <span className="mt-1 block text-sm font-normal text-muted">{L.messageHint}</span>
          <textarea
            className="field mt-2 min-h-32 py-2 text-sm"
            value={message}
            maxLength={2000}
            onChange={(e) => setMessage(e.target.value)}
            required
          />
        </label>

        <label className="block font-bold">
          {L.replyTo} <span className="font-normal text-white/70">({t.find.optional})</span>
          <span className="mt-1 block text-sm font-normal text-muted">{L.replyToHint}</span>
          <input
            type="email"
            className="field mt-2 py-2 text-sm"
            value={replyTo}
            maxLength={254}
            autoComplete="email"
            onChange={(e) => setReplyTo(e.target.value)}
          />
        </label>

        {hasCard && (
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={withCard} onChange={(e) => setIncludeCard(e.target.checked)} />
            <span>
              <span className="font-bold">{L.includeCard}</span>
              <span className="mt-1 block text-muted">{L.includeCardHint}</span>
            </span>
          </label>
        )}

        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <button type="submit" disabled={state === "sending"} className="btn-primary">
          {state === "sending" ? L.sending : L.send}
        </button>
      </form>

      <section className="mt-8 rounded-xl border border-white/10 p-5 text-sm sm:p-6">
        <h2 className="font-bold">{L.githubTitle}</h2>
        <p className="mt-2 text-muted">{L.githubBody}</p>
        <a
          href={githubIssueUrl({ page: from, ref, browser })}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-block font-bold underline hover:text-white"
        >
          {L.githubLink}
        </a>
      </section>
    </>
  );
}
