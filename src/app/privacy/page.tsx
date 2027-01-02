import type { Metadata } from "next";
import { LegalView, SupportEmail } from "@/components/views/LegalView";

export const metadata: Metadata = { title: "Privacy Policy" };

const list = "list-disc space-y-1 pl-5";

export default function Page() {
  return (
    <LegalView
      title="Privacy Policy"
      intro={
        <>
          GRUV (gruv.web.id) is a metronome and chart sequencer for drummers, made by Yosia Amadeus. This page says what GRUV keeps about you,
          where, and why. In short: only what it needs to save your music to your account. No ads, no selling data, no tracking.
        </>
      }
      sections={[
        {
          heading: "What GRUV keeps in your account",
          body: (
            <ul className={list}>
              <li>
                From Google, when you sign up or sign in: your name, email address and profile picture, and the sign-in details Google gives
                back so your sign-in keeps working. GRUV asks Google for nothing else.
              </li>
              <li>
                What you make in GRUV: your setlists and songs, with their tempo, time signature, chart, bar notes, and the marks and click fixes
                you make on the Practice page.
              </li>
            </ul>
          ),
        },
        {
          heading: "What stays on your device",
          body: (
            <ul className={list}>
              <li>Song recordings you add on the Practice page. They are never uploaded: GRUV finds the beat in them on your device.</li>
              <li>Your settings, and a copy of your setlists so GRUV works without a connection.</li>
              <li>A sign-in cookie, used only to keep you signed in.</li>
            </ul>
          ),
        },
        {
          heading: "Who handles it",
          body: (
            <>
              <p>Your account is used only to run GRUV for you. It is not sold or shared, except with the services GRUV runs on:</p>
              <ul className={list}>
                <li>Google, for signing in.</li>
                <li>Netlify, which hosts the app.</li>
                <li>TiDB Cloud, which stores the account data in a database in the United States.</li>
              </ul>
            </>
          ),
        },
        {
          heading: "Deleting your data",
          body: (
            <p>
              Deleting a setlist or a song in GRUV deletes it from your account. To delete your whole account and everything in it, email{" "}
              <SupportEmail /> from the address you sign in with. Recordings on your device can be removed on the Practice page or by clearing
              the site&apos;s data in your browser.
            </p>
          ),
        },
        {
          heading: "Changes and contact",
          body: (
            <p>
              If this policy changes, the new version is posted here with a new date. Questions: <SupportEmail />.
            </p>
          ),
        },
      ]}
    />
  );
}
