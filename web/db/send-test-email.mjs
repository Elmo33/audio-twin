// Sends one sample match email, to check delivery and how it looks, without touching the database.
// The links in it are placeholders and lead nowhere.
//
// Usage (from web/):
//   RESEND_API_KEY=re_... EMAIL_FROM="Audio Twin <matches@audiotwinapp.com>" node db/send-test-email.mjs you@example.com [--once]
//
// --once sends the one-off version (for an email left as a contact) instead of the opt-in one.
// --perfect sends "we found your perfect twin" instead of "someone said yes".
// --unconfirmed adds the line an address nobody has confirmed gets in its one email.
import { register } from "node:module";

// The app's TypeScript imports its neighbours without the .ts extension (the bundler resolves them);
// this lets Node do the same for the template and the copy it uses.
register(
  "data:text/javascript," +
    encodeURIComponent(`
      export async function resolve(spec, ctx, next) {
        try { return await next(spec, ctx); }
        catch (e) { if (spec.startsWith(".") && !/\\.\\w+$/.test(spec)) return next(spec + ".ts", ctx); throw e; }
      }`),
);
const { matchEmail } = await import("../src/lib/email-template.ts");

const args = process.argv.slice(2);
const to = args.find((a) => !a.startsWith("--"));
if (!to || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
  console.error('Usage: RESEND_API_KEY=... EMAIL_FROM="Audio Twin <matches@your-domain>" node db/send-test-email.mjs you@example.com [--once] [--perfect] [--unconfirmed] [--v1]');
  process.exit(1);
}

const origin = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.audiotwinapp.com").replace(/\/+$/, "");
const email = matchEmail({
  twins: 1,
  cousins: 1,
  once: args.includes("--once"),
  perfect: args.includes("--perfect"),
  unconfirmed: args.includes("--unconfirmed"),
  signInUrl: `${origin}/r/test-link-does-nothing`,
  stopUrl: `${origin}/u/test-link-does-nothing`,
  policy: args.includes("--v1") ? 1 : 2,
});

const res = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    from: process.env.EMAIL_FROM,
    to: [to],
    subject: `[test] ${email.subject}`,
    html: email.html,
    text: email.text,
    headers: {
      "List-Unsubscribe": `<${origin}/u/test-link-does-nothing>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  }),
});
console.log(res.status, await res.text());
