import type { Metadata } from "next";
import { PlayView } from "@/components/views/PlayView";

// The home page is the app itself, so its tab title is just the brand name.
export const metadata: Metadata = { title: { absolute: "GRUV" } };

export default function Page() {
  return <PlayView />;
}
