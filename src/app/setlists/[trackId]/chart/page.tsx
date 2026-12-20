import type { Metadata } from "next";
import { ChartView } from "@/components/views/ChartView";

export const metadata: Metadata = { title: "Chart" };

export default async function Page({ params }: { params: Promise<{ trackId: string }> }) {
  const { trackId } = await params;
  return <ChartView trackId={trackId} />;
}
