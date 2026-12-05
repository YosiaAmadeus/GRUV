import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/app/PageBits";

export function ComingSoonView({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-5 md:px-8 md:py-8">
      <PageHeader eyebrow={eyebrow} title={title} />
      <div className="panel flex flex-col items-start gap-3 p-6">
        <div className="grid size-11 place-items-center rounded-xl bg-primary-soft text-primary">
          <Sparkles className="size-5" />
        </div>
        <h2 className="text-lg font-bold">Coming soon</h2>
        <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
