import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/PageBits";

/** Where people reach GRUV: on the privacy policy and the terms (Google's sign-in screen links to both). */
export const SUPPORT_EMAIL = "support@gruv.web.id";

/** The date both pages were last changed. */
export const LEGAL_UPDATED = "2 January 2027";

export function SupportEmail() {
  return (
    <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-foreground underline underline-offset-2 hover:text-primary">
      {SUPPORT_EMAIL}
    </a>
  );
}

/** The privacy policy and the terms: a title and short sections of plain text. */
export function LegalView({ title, intro, sections }: { title: string; intro: ReactNode; sections: { heading: string; body: ReactNode }[] }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 md:px-8 md:py-8">
      <Link href="/settings" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Settings
      </Link>
      <PageHeader eyebrow={`Last updated ${LEGAL_UPDATED}`} title={title} />
      <div className="panel flex flex-col gap-5 p-5 text-sm leading-relaxed text-muted-foreground sm:p-6">
        <p>{intro}</p>
        {sections.map((s) => (
          <section key={s.heading} className="flex flex-col gap-2">
            <h2 className="text-base font-bold text-foreground">{s.heading}</h2>
            {s.body}
          </section>
        ))}
      </div>
    </div>
  );
}
