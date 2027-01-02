import type { Metadata } from "next";
import Link from "next/link";
import { LegalView, SupportEmail } from "@/components/views/LegalView";

export const metadata: Metadata = { title: "Terms" };

const list = "list-disc space-y-1 pl-5";

export default function Page() {
  return (
    <LegalView
      title="Terms"
      intro={
        <>
          These terms are for using GRUV (gruv.web.id), made by Yosia Amadeus. By signing up or using GRUV you agree to them. How GRUV handles your
          data is in the{" "}
          <Link href="/privacy" className="font-semibold text-foreground underline underline-offset-2 hover:text-primary">
            Privacy Policy
          </Link>
          .
        </>
      }
      sections={[
        {
          heading: "Your account",
          body: (
            <p>
              You sign up and sign in with a Google account, and you are responsible for what is done with it in GRUV. One account is for one person.
            </p>
          ),
        },
        {
          heading: "Your music",
          body: (
            <p>
              Your setlists, charts and notes are yours. Recordings you add on the Practice page stay on your device; use only recordings you are
              allowed to use.
            </p>
          ),
        },
        {
          heading: "Using GRUV fairly",
          body: (
            <ul className={list}>
              <li>Don&apos;t try to get into other people&apos;s accounts, or to break, overload or copy the service.</li>
              <li>Don&apos;t use GRUV for anything unlawful.</li>
              <li>An account that does these things can be suspended or removed.</li>
            </ul>
          ),
        },
        {
          heading: "The service",
          body: (
            <>
              <p>
                GRUV is still being built. Features can change, come and go, and some may become paid later; GRUV will say so in the app before that
                happens. There are limits on how much each account can keep, shown in the app.
              </p>
              <p>
                GRUV is provided as it is, without a promise that it never fails, loses a setting or stops in the middle of a song. Keep your own copy
                of anything you can&apos;t lose, and don&apos;t rely on GRUV alone where a failure would cause harm. As far as the law allows, GRUV
                isn&apos;t liable for losses from using it.
              </p>
            </>
          ),
        },
        {
          heading: "Changes and contact",
          body: (
            <p>
              If these terms change, the new version is posted here with a new date, and using GRUV after that means you accept it. These terms
              follow the law of Indonesia. Questions: <SupportEmail />.
            </p>
          ),
        },
      ]}
    />
  );
}
