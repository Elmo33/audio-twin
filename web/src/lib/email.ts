import { RejectedAddress, type OutgoingEmail } from "./notify";

/**
 * Sends through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email). Needs
 * RESEND_API_KEY and EMAIL_FROM, e.g. "Audio Twin <hello@your-domain>" on a domain verified in Resend.
 * Without them, emailConfigured() is false and the job sends nothing.
 */
export const emailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

/** Daily cap across all match emails. Resend's free plan allows 100 a day. */
export const dailyLimit = () => {
  const n = Number(process.env.EMAIL_DAILY_LIMIT);
  return Number.isInteger(n) && n >= 0 ? n : 100;
};

// Resend allows 2 requests a second by default.
const GAP_MS = 600;
let last = 0;

export async function sendWithResend(email: OutgoingEmail) {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: {
        "List-Unsubscribe": `<${email.unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    // 422 validation_error naming `to`: the address itself is refused, so retrying can't help.
    if (res.status === 422 && /`to`/.test(body)) throw new RejectedAddress(`Resend ${res.status}: ${body}`);
    throw new Error(`Resend ${res.status}: ${body}`);
  }
}
