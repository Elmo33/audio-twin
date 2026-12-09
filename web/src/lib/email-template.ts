import { fmt, t } from "./copy";

/**
 * The match email. Says how many people are waiting and nothing about who they are: their nickname
 * and answers are only shown on the site, after signing in. Nothing typed into a card goes in it
 * either, not even the card's own nickname: whoever made the card chose the address too.
 */
export function matchEmail(o: {
  twins: number;
  cousins: number;
  /** people this card said yes to who have said yes back, unseen (see yesBacks in notify.ts) */
  backs?: number;
  /** how many of those are twin pairs (both said twin); the rest are audio cousins */
  backTwins?: number;
  /** the retired one-off email to an address left as a contact (no such rows remain; see schema.sql) */
  once: boolean;
  /** "we found your perfect twin" instead of "someone said yes" */
  perfect: boolean;
  /** the one email to an address nobody has confirmed yet (see notify.ts) */
  unconfirmed: boolean;
  signInUrl: string;
  stopUrl: string;
  /** the card's privacy policy (lib/policy.ts): sets what the footer says about deletion and how often */
  policy: 1 | 2;
}) {
  const e = t.email;
  const backs = o.perfect ? 0 : (o.backs ?? 0);
  // A yes back is the news once there is one: the contact is unlocked, which beats one more person asking.
  const subject = o.perfect
    ? e.subjectPerfect
    : backs > 0
      ? (o.backTwins ?? 0) > 0
        ? e.subjectBack
        : e.subjectBackCousin
      : o.twins > 1
        ? fmt(e.subjectTwinMany, { n: o.twins })
        : o.twins === 1
          ? e.subjectTwinOne
          : e.subjectCousin;

  const lines: string[] = [];
  const waiting = o.twins + o.cousins;
  if (backs > 0) lines.push(backs === 1 ? e.back : fmt(e.backMany, { n: backs }), e.backOpen);
  if (o.perfect) {
    lines.push(e.perfect, e.perfectNobody);
  } else if (backs > 0 && waiting === 0) {
    // Only the yes back: nobody is waiting on an answer, so there's nothing to add.
  } else if (o.twins > 0) {
    lines.push(o.twins === 1 ? e.twinOne : fmt(e.twinMany, { n: o.twins }));
    if (o.cousins > 0) lines.push(fmt(e.cousins, { n: o.cousins }));
  } else {
    lines.push(o.cousins > 1 ? fmt(e.cousinsOnly, { n: o.cousins }) : e.cousinsOnlyOne);
  }
  if (o.perfect) lines.push(e.perfectUnlock);
  else if (waiting > 0) lines.push(e.unlock);
  const button = backs > 0 ? e.buttonBack : e.button;
  const why = o.once ? e.whyOnce : o.policy === 2 ? e.whyOptInV2 : e.whyOptIn;
  const deleted = o.policy === 2 ? e.deletedV2 : e.deleted;

  const text = [
    `${e.hi} ${lines.join(" ")}`,
    `${button}: ${o.signInUrl}`,
    e.keepPrivate,
    ...(o.unconfirmed ? [e.unconfirmed] : []),
    "—",
    why,
    `${e.stop}: ${o.stopUrl}`,
    deleted,
    e.footer,
  ].join("\n\n");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#121212;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td style="border-radius:16px;padding:28px;background:#7b2ff7;background-image:linear-gradient(135deg,#3b1d6e,#7b2ff7,#c23cc9)">
<p style="margin:0 0 6px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#ffffffcc">Audio Twin</p>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;font-weight:900">${esc(subject)}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5">${esc(e.hi)} ${lines.map(esc).join(" ")}</p>
<a href="${esc(o.signInUrl)}" style="display:inline-block;padding:12px 28px;border-radius:999px;background:#1ed760;color:#000000;font-weight:700;font-size:16px;text-decoration:none">${esc(button)}</a>
<p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#ffffffcc">${esc(e.keepPrivate)}</p>${
    o.unconfirmed ? `\n<p style="margin:12px 0 0;font-size:13px;line-height:1.5;color:#ffffffcc">${esc(e.unconfirmed)}</p>` : ""
  }
</td></tr>
<tr><td style="padding:20px 8px;font-size:12px;line-height:1.5;color:#b3b3b3">
<p style="margin:0 0 8px">${esc(why)} <a href="${esc(o.stopUrl)}" style="color:#b3b3b3">${esc(e.stop)}</a>.</p>
<p style="margin:0">${esc(deleted)} ${esc(e.footer)}</p>
</td></tr></table></td></tr></table></body></html>`;

  return { subject, html, text };
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
