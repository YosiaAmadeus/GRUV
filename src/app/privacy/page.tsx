import type { Metadata } from "next";
import { LegalView, SupportEmail } from "@/components/views/LegalView";

export const metadata: Metadata = { title: "Privacy Policy" };

const list = "list-disc space-y-1 pl-5";
const link = "font-semibold text-foreground underline underline-offset-2 hover:text-primary";

// Google reviews this page before it shows GRUV's name and logo on its sign-in screen: it has to say plainly which Google
// user data GRUV gets, what for, how it is kept, shared and deleted, and that GRUV follows Google's Limited Use rules.
export default function Page() {
  return (
    <LegalView
      title="Privacy Policy"
      intro={
        <>
          GRUV (gruv.web.id) is a metronome and chart sequencer for drummers, made by Yosia Amadeus. This policy explains what information GRUV
          collects, including the information it receives from Google when you sign in, how that information is used, stored, shared and
          protected, and how you can have it deleted. GRUV shows no ads, sells no data and doesn&apos;t track you across other sites.
        </>
      }
      sections={[
        {
          heading: "Information GRUV collects",
          body: (
            <>
              <p>
                <strong className="text-foreground">From your Google account.</strong> GRUV signs you in with Google. When you choose to
                continue with Google, you allow GRUV to receive, through Google Sign-In (the &ldquo;openid&rdquo;, &ldquo;email&rdquo; and
                &ldquo;profile&rdquo; permissions), only:
              </p>
              <ul className={list}>
                <li>your name;</li>
                <li>your email address;</li>
                <li>your profile picture;</li>
                <li>your Google account ID and the sign-in tokens Google returns, which keep you signed in.</li>
              </ul>
              <p>GRUV doesn&apos;t ask for and can&apos;t see your contacts, files, emails, calendar or anything else in your Google account.</p>
              <p>
                <strong className="text-foreground">What you make in GRUV.</strong> Your setlists and songs, with their tempo, time signature,
                chart, bar notes, and the marks and click fixes you make on the Practice page.
              </p>
              <p>
                <strong className="text-foreground">Technical information.</strong> Like most websites, GRUV&apos;s hosting provider keeps
                standard server logs, such as IP address, browser type and the pages requested, to run the service and keep it secure.
              </p>
            </>
          ),
        },
        {
          heading: "How GRUV uses your information",
          body: (
            <>
              <ul className={list}>
                <li>
                  Your name, email address and Google account ID: to create your GRUV account, recognise you each time you sign in, and keep your
                  data in your account only.
                </li>
                <li>Your name and profile picture: to show you which account you are signed in with.</li>
                <li>Your email address: to answer you when you write to support.</li>
                <li>What you make in GRUV: to save it to your account so it is the same on every device you sign in on.</li>
              </ul>
              <p>
                GRUV doesn&apos;t use your information for advertising, doesn&apos;t sell it, doesn&apos;t build profiles from it and doesn&apos;t
                use it to train AI models.
              </p>
            </>
          ),
        },
        {
          heading: "Google user data",
          body: (
            <>
              <p>
                GRUV&apos;s use and transfer of information received from Google APIs adheres to the{" "}
                <a href="https://developers.google.com/terms/api-services-user-data-policy" className={link} target="_blank" rel="noreferrer">
                  Google API Services User Data Policy
                </a>
                , including the Limited Use requirements.
              </p>
              <ul className={list}>
                <li>It is used only to provide GRUV&apos;s sign-in and account features described above.</li>
                <li>
                  It is not transferred to anyone else, except the service providers below that GRUV needs to run, when the law requires it, or
                  with your consent.
                </li>
                <li>No person reads it, except with your permission, for security, or when the law requires it.</li>
              </ul>
              <p>
                You can remove GRUV&apos;s access to your Google account at any time at{" "}
                <a href="https://myaccount.google.com/permissions" className={link} target="_blank" rel="noreferrer">
                  myaccount.google.com/permissions
                </a>
                .
              </p>
            </>
          ),
        },
        {
          heading: "What stays on your device",
          body: (
            <ul className={list}>
              <li>Song recordings you add on the Practice page. They are never uploaded: GRUV finds the beat in them on your device.</li>
              <li>Your settings, and a copy of your setlists so GRUV works without a connection.</li>
            </ul>
          ),
        },
        {
          heading: "Who your information is shared with",
          body: (
            <>
              <p>GRUV shares your information only with the service providers it runs on, and only so they can run it:</p>
              <ul className={list}>
                <li>Google, for signing in.</li>
                <li>Netlify, which hosts the app.</li>
                <li>TiDB Cloud, which stores your account and what you make in a database in the United States.</li>
              </ul>
              <p>GRUV may also share information when the law requires it. It is never sold or given to advertisers.</p>
            </>
          ),
        },
        {
          heading: "How your information is stored and protected",
          body: (
            <ul className={list}>
              <li>Everything between your device, GRUV and its database travels over encrypted connections (HTTPS/TLS).</li>
              <li>
                The database can only be opened with private credentials held by GRUV, and in the app each account can only read and change its
                own data.
              </li>
              <li>No system is perfectly secure, but GRUV keeps only what it needs, which limits what could ever be exposed.</li>
            </ul>
          ),
        },
        {
          heading: "How long it is kept, and deleting it",
          body: (
            <>
              <p>
                Your information is kept while your account exists. Deleting a setlist or a song in GRUV deletes it from your account straight
                away.
              </p>
              <p>
                To delete your whole account, use Delete account in Settings: your account, the information received from Google and
                everything you made in GRUV are deleted straight away, with the song recordings on that device. You can also email{" "}
                <SupportEmail /> from the address you sign in with, and it is done within 30 days. Recordings and settings on another device can
                be removed on the Practice page or by clearing the site&apos;s data in that browser.
              </p>
            </>
          ),
        },
        {
          heading: "Your choices",
          body: (
            <p>
              You can ask to see, correct, get a copy of, or delete the information GRUV holds about you by emailing <SupportEmail />. You can
              also stop GRUV&apos;s access to your Google account at any time, as described above.
            </p>
          ),
        },
        {
          heading: "Cookies and local storage",
          body: (
            <p>
              GRUV uses only the cookies it needs to sign you in and keep you signed in, and your browser&apos;s local storage for your settings and
              offline copy. It uses no advertising or analytics cookies.
            </p>
          ),
        },
        {
          heading: "Children",
          body: (
            <p>
              GRUV isn&apos;t meant for children under 13 and doesn&apos;t knowingly collect their information. If you believe a child has signed
              up, email <SupportEmail /> and the account will be deleted.
            </p>
          ),
        },
        {
          heading: "Changes and contact",
          body: (
            <p>
              If this policy changes, the new version is posted here with a new date. Questions about this policy or your data: <SupportEmail />.
            </p>
          ),
        },
      ]}
    />
  );
}
