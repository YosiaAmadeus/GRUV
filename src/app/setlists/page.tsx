import type { Metadata } from "next";
import { SetlistsView } from "@/components/views/SetlistsView";

export const metadata: Metadata = { title: "Setlists" };

export default function Page() {
  return <SetlistsView />;
}
