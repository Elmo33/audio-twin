import type { Metadata } from "next";
import Link from "next/link";
import { CONTROLLER, LEGAL_UPDATED, LegalPage, PRIVACY_CONTACT_URL, PRIVACY_EMAIL, PRIVACY_V1_UPDATED, Section } from "@/components/Legal";

// The original policy, kept as it was: cards made under it (users.policy = 1, see lib/policy.ts) still
// follow it. Only the intro line and the version note above it are new. Don't edit the rest.
export const metadata: Metadata = {
  title: `Privacy Policy (cards made before ${LEGAL_UPDATED})`,
  description: `The original Audio Twin privacy policy, which cards made before ${LEGAL_UPDATED} still follow.`,
  alternates: { canonical: "/privacy/v1" },
};

const mail = <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;

export default function PrivacyV1() {
  return (
    <LegalPage title="Privacy Policy (previous version)" updated={PRIVACY_V1_UPDATED}>
      <p className="rounded-lg border border-white/10 px-4 py-3 text-sm text-muted">
        Cards made before {LEGAL_UPDATED} follow this version, unless you chose &ldquo;Keep looking for my
        twin&rdquo; on your matches page. Newer cards follow the <Link href="/privacy">current Privacy Policy</Link>.
      </p>
      <Section title="Who runs this">
        <p>
          Audio Twin is a free, non-commercial hobby project run by {CONTROLLER}, who is responsible for your data
          (the &quot;controller&quot; under the GDPR). Contact: {mail}, or the private{" "}
          <a href={PRIVACY_CONTACT_URL}>Report a problem</a> form (choose &ldquo;My data or privacy&rdquo;). Audio
          Twin is not affiliated with or endorsed by Spotify.
        </p>
      </Section>

      <Section title="What we store">
        <ul>
          <li>
            <b>Your twin&apos;s card:</b> what you type from your Audio Twin card, such as city, age, star sign, listening
            time, the year and month they joined, artists, genre, song and play counts. This describes another person
            (see <a href="#twins">If you&apos;re on someone&apos;s card</a>).
          </li>
          <li>
            <b>About you:</b> the same kind of fields about yourself. Only city and two other fields are required.
          </li>
          <li>
            <b>Optional:</b> a nickname, and contact details if you confirm you&apos;re 18 or older.
          </li>
          <li>
            <b>Your answers on matches:</b> who you said is your twin or audio cousin, and who you said isn&apos;t
            your twin. Someone you say no to isn&apos;t told. We use the no&apos;s only in total, to check how well
            matching works.
          </li>
          <li>
            <b>Match emails (optional):</b> if you ask for them, an email address we use only to tell you when someone
            says you&apos;re their twin or audio cousin, or when we find a twin whose card and yours match both
            ways, plus when we last emailed you and which twins we&apos;ve told you about. It&apos;s kept apart from your
            contact details and never shown to anyone. We send at most one email a day and 3 in all. Each email has a
            link to stop them, and its sign-in button works for 7 days. So nobody can sign someone else up, an address
            gets only one email until someone opens that email&apos;s button. For that we keep a one-way hash of the
            address, with when it got its first email and when it was confirmed. Unlike the rest, the hash isn&apos;t
            deleted with your card, so a deleted card can&apos;t be used to email that address again. Early on, a small number of people who had
            left an email address as their contact got one such email without asking for it; we no longer do that and
            have removed those addresses from the email list.
          </li>
          <li>
            <b>Story sign-ups (optional, 18+):</b> if you and your twin have both confirmed and you tell us you&apos;re
            up for sharing your story, the email you leave for that and which match it&apos;s about. We use it only
            to get in touch about featuring your story, and nothing is posted without your OK.
          </li>
          <li>
            <b>When you check your matches:</b> the days you opened your matches, and whether you came from a match
            email. We use this only in total, to count how many people come back. It&apos;s deleted with your card.
          </li>
          <li>
            <b>Missing city reports:</b> if you tell us a town is missing from the search, we keep the town, country and
            region you typed and how many people reported it, not who did.
          </li>
          <li>
            <b>Problem reports:</b> if you use Report a problem, we keep what you wrote, the type of problem, the page
            it came from, your browser name and version, and, only if you give them, an email for our reply and a link
            to your card so we can check it. Only the person running Audio Twin reads them.
          </li>
          <li>
            <b>Emails to {PRIVACY_EMAIL}:</b> the message and your address, to answer you.
          </li>
          <li>
            <b>Abuse protection:</b> a keyed one-way hash of your IP address, for rate limiting.
          </li>
          <li>
            <b>Visitor statistics:</b> daily totals we count ourselves (for example, how many cards were submitted),
            never linked to you. At times we also switch on Vercel Web Analytics, which records page views: the page
            (without match ids or anything after a &quot;?&quot;), the site you came from, your country, and your
            browser, operating system and device type. It sets no cookies, and the hash it uses to tell visits apart
            changes every day.
          </li>
        </ul>
        <p>
          We don&apos;t ask for a Spotify login, we never store screenshots (the screenshot reader runs on your device),
          and we don&apos;t sell data. We may show a clearly labeled partner box; clicking it opens the partner&apos;s
          page, and we never share anything about you with partners. We only count clicks in total.
        </p>
      </Section>

      <Section title="Cookies">
        <ul>
          <li>
            <b>Sign-in</b> (<code>twin_token</code>, 60 days): keeps you signed in to your card.
          </li>
          <li>
            <b>Has a card</b> (60 days): tells the pages that you have a saved card, so they load it.
          </li>
          <li>
            <b>Partner box</b> (60 days): remembers whether your card is old enough to see the partner box.
          </li>
          <li>
            <b>Old address check</b> (1 year): remembers that we already looked for a card you saved on our old web
            address, so it happens only once.
          </li>
        </ul>
        <p>
          None of them track you on other sites. If you arrive from a campaign link, its name stays in the page address
          (not a cookie) and is saved with a card you make in that visit, only to count cards per campaign.
        </p>
      </Section>

      <Section title="Why, and on what legal basis">
        <ul>
          <li>
            Your card, your answers and contact details: to find your audio twin, or an &quot;audio cousin&quot; if you
            both choose that, and to swap contacts once you both confirm. That&apos;s the service you ask for when you
            submit a card (GDPR Art. 6(1)(b)).
          </li>
          <li>
            Your twin&apos;s card: it describes someone else, so we rely on our legitimate interest in letting people
            find each other (Art. 6(1)(f)). We keep only what&apos;s needed for matching, show other users a value only
            when it matches theirs, and delete it with your card.
          </li>
          <li>
            Match emails and story sign-ups: your consent (Art. 6(1)(a)). You can withdraw it any time, with the link in
            each email or on your matches page.
          </li>
          <li>
            Sign-in and site cookies, rate limiting, server logs, problem reports, the days you check your matches and
            visitor statistics: to run the
            site, keep it secure and improve it, based on legitimate interest (Art. 6(1)(f)).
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
            Service providers that run the site for us: Vercel (hosting and Web Analytics, Frankfurt region), Neon
            (database, Frankfurt region) and Resend (sending match emails and receiving mail to {PRIVACY_EMAIL}). They
            may involve transfers outside the EU under standard contractual clauses.
          </li>
          <li>
            Donations go through GitHub Sponsors, Ko-fi or PayPal, under their own privacy policies. We never see your
            payment details, only what they show us, such as your name, the amount and any message.
          </li>
        </ul>
      </Section>

      <Section title="How long we keep it">
        <p>
          Everything you submit is deleted automatically 60 days after you create it, or straight away when you delete
          it yourself. The one exception is the hash of a match-email address (see above): it&apos;s deleted 60 days
          after we make it, even if you delete your card sooner. Problem reports are deleted after 60 days, and the link to your card goes as soon as you delete
          your card. IP hashes are kept for up to 1 day. Missing-city reports have nothing that identifies you and are
          kept until the town is added. Database backups can hold deleted data for up to 1 more day.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can view and edit your answers any time, and delete everything from <Link href="/matches">My matches</Link>{" "}
          by choosing Delete my data and confirming on the next page. You can also ask us for access, a copy of your
          data, correction or deletion, object to what we do based on legitimate interest, or withdraw consent, by
          writing to {mail} or using the <a href={PRIVACY_CONTACT_URL}>Report a problem</a> form. We answer within a
          month. Don&apos;t post personal details in GitHub issues: they are public. You have the right to complain to
          your local data protection authority.
        </p>
      </Section>

      <Section title="If you're on someone's card" id="twins">
        <p>
          If someone has your Spotify Audio Twin card, they may have typed what it shows about you (city, age, star sign,
          music) into Audio Twin to look for you. We never get your name or Spotify account, and the card is deleted
          after 60 days. If you think a card describes you and want it removed, write to {mail}.
        </p>
      </Section>

      <Section title="Age">
        <p>Audio Twin is for people aged 18 and over, the same as Spotify&apos;s Audio Twin feature.</p>
      </Section>
    </LegalPage>
  );
}
