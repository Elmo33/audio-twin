import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT, CONTACT_URL, LegalPage, PRIVACY_CONTACT_URL, Section } from "@/components/Legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Audio Twin stores, why, for how long, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <Section title="Who runs this">
        <p>
          Audio Twin is a free, non-commercial hobby project run by an individual. It is not affiliated with or endorsed
          by Spotify. Contact: <a href={CONTACT_URL}>{CONTACT}</a>.
        </p>
      </Section>

      <Section title="What we store">
        <ul>
          <li>
            <b>Your twin&apos;s card:</b> what you type from your Audio Twin card, such as city, age, star sign, listening
            time, the year and month they joined, artists, genre, song and play counts.
          </li>
          <li>
            <b>About you:</b> the same kind of fields about yourself. Only city and two other fields are required.
          </li>
          <li>
            <b>Optional:</b> a nickname, and contact details if you confirm you&apos;re 18 or older.
          </li>
          <li>
            <b>Match emails (optional):</b> if you ask for them, an email address we use only to tell you when someone
            says you&apos;re their twin or audio cousin, or when we find a twin whose card and yours match both
            ways, plus when we last emailed you and which twins we&apos;ve told you about. It&apos;s kept apart from your
            contact details and never shown to anyone. We send at most one email a day and 3 in all, and every email
            has a link to stop them. If you left an email address as your contact before match emails existed and
            someone was waiting on your answer, or we found a twin who matches you both ways, we may have used it
            once for the same kind of message; we won&apos;t use it
            again unless you turn match emails on.
          </li>
          <li>
            <b>Cookies:</b> a login cookie that keeps you signed in to your search (1 year), and a cookie that remembers
            which link brought you here (30 days), used only for aggregate counts.
          </li>
          <li>
            <b>Your answers on matches:</b> who you said is your twin or audio cousin, and who you said isn&apos;t
            your twin. Someone you say no to isn&apos;t told. We use the no&apos;s only in total, to check how well
            matching works.
          </li>
          <li>
            <b>Story sign-ups (optional, 18+):</b> if you and your twin have both confirmed and you tell us you&apos;re
            up for sharing your story, the email you leave for that and which match it&apos;s about. We use it only
            to get in touch about featuring your story, and nothing is posted without your OK.
          </li>
          <li>
            <b>Missing city reports:</b> if you tell us a town is missing from the search, we keep the town, country and
            region you typed and how many people reported it, not who did.
          </li>
          <li>
            <b>Problem reports:</b> if you use Report a problem, we keep what you wrote, the type of problem, the page
            it came from, your browser name and version, and, only if you give them, an email for our reply and a link
            to your card so we can check it. Only the person running Audio Twin reads them. They&apos;re deleted after
            60 days, and the link to your card goes as soon as you delete your card.
          </li>
          <li>
            <b>Abuse protection:</b> a one-way hash of your IP address for rate limiting, kept for up to 1 day.
          </li>
        </ul>
        <p>
          We don&apos;t ask for a Spotify login, we never store screenshots, and we don&apos;t sell data. We may show a clearly labeled partner box; clicking it opens the partner&apos;s page, and we never share anything about you with partners. We only count clicks in total.
          Donations go through GitHub Sponsors, and we never see your payment details.
        </p>
      </Section>

      <Section title="Why, and on what legal basis">
        <ul>
          <li>Your answers and contact details: to find your audio twin, or an &quot;audio cousin&quot; if you both choose that, based on your consent (GDPR Art. 6(1)(a)).</li>
          <li>Story sign-ups: to get in touch about featuring your story, based on your consent (Art. 6(1)(a)).</li>
          <li>
            Match emails: to tell you when someone is waiting on your answer or we find your twin, based on your consent (Art. 6(1)(a)). You
            can withdraw it any time with the link in each email or on your matches page.
          </li>
          <li>
            Login cookie, rate limiting and server logs: to run the site securely, based on legitimate interest (Art.
            6(1)(f)).
          </li>
          <li>
            Visitor statistics: daily totals only (for example, how many cards were submitted), never linked to you.
          </li>
        </ul>
      </Section>

      <Section title="Who can see your data">
        <ul>
          <li>
            Other users whose cards could match yours see your nickname and the answers used for matching. They
            don&apos;t see your contact details.
          </li>
          <li>Contact details are shown only after you and the other person both confirm the match and are both 18+.</li>
          <li>
            Service providers that host the site: Vercel (hosting, Frankfurt region) and Neon (database, Frankfurt
            region), and Resend, which delivers match emails if you ask for them. They may involve transfers outside
            the EU under standard contractual clauses.
          </li>
        </ul>
      </Section>

      <Section title="How long we keep it">
        <p>
          Everything you submit is deleted automatically 60 days after you create it, or straight away when you delete
          it yourself.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can view and edit your answers any time, and delete everything from <Link href="/matches">My matches</Link>{" "}
          by choosing Delete my data and confirming on the next page. You can also ask us for access, correction or deletion, or withdraw consent, via{" "}
          <a href={PRIVACY_CONTACT_URL}>{CONTACT}</a> (choose &ldquo;My data or privacy&rdquo;). It&apos;s private; leave
          an email there if you want an answer. The delete button removes everything without needing to contact us.
          Don&apos;t post personal details in GitHub issues: they are public. You have the right to complain to your local
          data protection authority.
        </p>
      </Section>

      <Section title="Age">
        <p>Audio Twin is for people aged 16 and over. Contact exchange is limited to people aged 18 and over.</p>
      </Section>
    </LegalPage>
  );
}
