import { Mic2 } from "lucide-react";
import { cn } from "@/lib/cn";

/** Shows at a glance whether the spoken count-in is on. Display only, so it can't be toggled by accident on stage. */
export function CueBadge({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      title={on ? "Count-in cue is on: a spoken count-in before the click" : "Count-in cue is off: the click starts straight away"}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-xs font-bold",
        on ? "border-warning/40 bg-warning/10 text-warning" : "border-border text-muted-foreground",
        className,
      )}
    >
      <Mic2 aria-hidden className="size-3.5" />
      {on ? "CUE ON" : "CUE OFF"}
    </span>
  );
}
