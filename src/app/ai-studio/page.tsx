import type { Metadata } from "next";
import { ComingSoonView } from "@/components/views/ComingSoonView";

export const metadata: Metadata = { title: "AI Studio" };

export default function Page() {
  return (
    <ComingSoonView
      eyebrow="Experimental"
      title="AI Studio"
      description="Smart tools for building and tuning your setlists are on the way. Your metronome, setlists and library keep working in the meantime."
    />
  );
}
