import type { Metadata } from "next";
import Link from "next/link";
import { CONTROLLER, LEGAL_UPDATED, LegalPage, PRIVACY_CONTACT_URL, PRIVACY_EMAIL, Section } from "@/components/Legal";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Audio Twin stores, why, for how long, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

const mail = <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>;

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <p className="rounded-lg border border-white/10 px-4 py-3 text-sm text-muted">
        Made your card before {LEGAL_UPDATED}? It follows the <Link href="/privacy/v1">previous version</Link>, unless
        you chose &ldquo;Keep looking for my twin&rdquo; on your matches page.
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
            your twin. Someone you say no to isn&apos;t told. We use these answers, the no&apos;s included, to improve
            matching.
          </li>
          <li>
            <b>Match emails (optional):</b> if you ask for them, an email address we use only to tell you when someone
            says you&apos;re their twin or audio cousin, or when we find a twin whose card and yours match both
            ways, plus when we last emailed you and which twins we&apos;ve told you about. It&apos;s kept apart from your
            contact details and never shown to anyone. We keep these emails rare. Each email has a link to stop them, and its sign-in button works for 7 days. So nobody can sign someone else up, an address
            gets only one email until someone opens that email&apos;s button. For that we keep a one-way hash of the
            address, with when it got its first email and when it was confirmed. Unlike the rest, the hash isn&apos;t
            deleted with your card, so a deleted card can&apos;t be used to email that address again. Early on, a small number of people who had
            left an email address as their contact got one such email without asking for it; we no longer do that and
            have removed those addresses from the email list.
          </li>
          <li>
            <b>Audio Twin news (optional):</b> if you also tick it, we use your match-email address to tell you when
            Audio Twin adds new ways to meet people, a few times a year at most. It stops when you turn it off or stop
            match emails.
          </li>
          <li>
            <b>Your choices:</b> when you turned on something that needs your consent (news emails, or keeping a
            card made under the previous version), and when you turned it off, as a record of what you agreed to.
            Deleted with your card.
          </li>
          <li>
            <b>The music check:</b> after you say someone is your twin, we may ask you to pick the two artists and the
            song on their card from a short list, without showing you which ones are theirs. We keep whether your
            picks matched, not the picks. It&apos;s deleted with your card or theirs.
          </li>
          <li>
            <b>Story sign-ups (optional, 18+):</b> if you&apos;ve said a match is your twin (you don&apos;t have to
            wait for their yes) and you tell us you&apos;re up for sharing your story, the email you leave for that
            and which match it&apos;s about. Until they say yes too, we won&apos;t share anything that identifies
            them. We use it only
            to get in touch about featuring your story, and nothing is posted without your OK.
          </li>
          <li>
            <b>When you use your card:</b> the days you opened your matches, whether you came from a match email, and
            when you last opened your matches or saved your card. We use this to know when a card is no longer used
            (see <a href="#how-long">How long we keep it</a>) and to understand how people use Audio Twin and improve
            it. It&apos;s deleted with your card.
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
          page. We don&apos;t share your personal data with partners unless you ask us to (for example, by choosing
          to connect with a partner&apos;s app). We only count partner-box clicks in total.
        </p>
      </Section>

      <Section title="Cookies">
        <ul>
          <li>
            <b>Sign-in</b> (<code>twin_token</code>, 1 year from when you last signed in or saved your card): keeps you
            signed in to your card.
          </li>
          <li>
            <b>Has a card</b> (1 year): tells the pages that you have a saved card, so they load it.
          </li>
          <li>
            <b>Partner box</b> (1 year): remembers whether your card is old enough to see the partner box.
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
            when it matches theirs (with one exception, the music check, described under Who can see your data), and
            delete it with your card.
          </li>
          <li>
            Improving matching from your answers, and understanding how the site is used: our legitimate interest in
            making Audio Twin work better (Art. 6(1)(f)). You can object at any time.
          </li>
          <li>
            Match emails, Audio Twin news and story sign-ups, and keeping a card made under the previous version: your
            consent (Art. 6(1)(a)). You can withdraw it any time, with the link in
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
          <li>
            For the music check, the two artists and the gifted song on your twin&apos;s card may be shown to someone
            that card could describe, mixed in with artists and songs from other people&apos;s cards, so they can show
            they&apos;re the person on it. They aren&apos;t told which ones are from your card, or whose cards the
            others are from. The song on your card is no longer shown on its own.
          </li>
          <li>Contact details are shown only after you and the other person both confirm the match and are both 18+.</li>
          <li>
            Service providers that run the site for us: Vercel (hosting and Web Analytics), Neon (database) and Resend
            (sending emails and receiving mail to {PRIVACY_EMAIL}). Your data is stored in the EU. Providers may
            involve transfers outside it, under standard contractual clauses or an adequacy decision.
          </li>
          <li>
            Audio Twin no longer takes donations. Earlier ones went through GitHub Sponsors, Ko-fi or PayPal, under
            their own privacy policies. We never saw payment details, only what they showed us, such as a name, the
            amount and any message.
          </li>
        </ul>
      </Section>

      <Section title="If Audio Twin changes hands">
        <p>
          If Audio Twin, or running it, is transferred to someone else (for example a company), your data may pass to
          them so they can keep running it under this policy. We&apos;ll tell you on the site beforehand, and you can
          delete your data before it moves. That isn&apos;t selling your data.
        </p>
      </Section>

      <Section title="How long we keep it" id="how-long">
        <p>
          Your card and everything that goes with it are kept while you use Audio Twin. They&apos;re deleted
          automatically 24 months after you last opened your matches or saved your card, or straight away when you
          delete them yourself. Your twin&apos;s card is deleted with yours. The hash of a match-email address (see
          above) is deleted 60 days after we make it, even if you delete your card sooner. Problem reports are deleted
          after 60 days, and the link to your card goes as soon as you delete your card. IP hashes are kept for up to 1
          day. Missing-city reports have nothing that identifies you and are kept until the town is added. Database
          backups can hold deleted data for up to 1 more day.
        </p>
        <p>
          Statistics that can&apos;t identify anyone, such as how many cards were made or the most-matched genres by
          city, may be kept and published after your data is deleted.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can view and edit your answers any time, and delete everything from <Link href="/matches">My matches</Link>{" "}
          by choosing Delete my data and confirming on the next page. If you kept a card made under the previous version,
          the line next to Delete my data takes that back. You can also ask us for access, a copy of your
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
          with the card of the person who added it, at the latest 24 months after they last used Audio Twin. If you
          think a card describes you and want it removed, write to {mail}.
        </p>
      </Section>

      <Section title="Age">
        <p>Audio Twin is for people aged 18 and over, the same as Spotify&apos;s Audio Twin feature.</p>
      </Section>

      <Section title="Changes to this policy">
        <p>
          If we change this policy in a way that matters, we&apos;ll say so on the site, and by email if you have
          match emails on, before it applies, and ask for your consent where the law requires. Earlier versions stay
          online, like the <Link href="/privacy/v1">previous version</Link>.
        </p>
      </Section>
    </LegalPage>
  );
}
