import { cn } from "@/lib/cn";
import { meterInfo } from "@/lib/music";
import type { Position } from "@/lib/store/player";

/**
 * /4 meters: one bar per beat (tall downbeat).
 * /8 meters: one bar per eighth note, so 6/8 reads as two groups of three (tall, short, short, medium, short, short).
 */
export function BeatBars({
  beats,
  unit,
  position,
  playing,
  size = "md",
}: {
  beats: number;
  unit: number;
  position: Position | null;
  playing: boolean;
  size?: "md" | "lg";
}) {
  const meter = meterInfo(beats, unit);
  const perEighth = unit === 8;
  const count = perEighth ? meter.totalEighths : meter.beatLengths.length;
  const activeIndex = playing && position ? (perEighth ? position.slot : position.beat) : -1;
  const dense = count > 8;

  return (
    <div
      role="img"
      aria-label={playing && position ? `Beat ${position.beat + 1} of ${meter.beatLengths.length}` : `${beats}/${unit}`}
      className={cn("flex w-full items-end justify-center", size === "lg" ? (dense ? "gap-1.5 sm:gap-3" : "gap-3") : dense ? "gap-1" : "gap-2")}
    >
      {Array.from({ length: count }).map((_, i) => {
        const active = i === activeIndex;
        const first = i === 0;
        const accent = perEighth && !first && meter.accentBeats.has(i);
        return (
          <div
            key={i}
            className={cn(
              // The light comes on at once, right with the click, and only fades on the way out.
              "min-w-0 flex-1 rounded-lg border",
              active ? "transition-none" : "transition-[background-color,box-shadow] duration-100",
              size === "lg" ? "max-w-32" : "max-w-20",
              // On a short landscape screen (a phone on its side) the bars are lower, to leave room for the bar note under them.
              first
                ? size === "lg" ? "h-[clamp(2.5rem,16vh,8rem)] [@media(orientation:landscape)_and_(max-height:480px)]:h-[clamp(1.75rem,11vh,8rem)]" : "h-16"
                : accent
                  ? size === "lg" ? "h-[clamp(2rem,12vh,6rem)] [@media(orientation:landscape)_and_(max-height:480px)]:h-[clamp(1.5rem,8vh,6rem)]" : "h-12"
                  : size === "lg" ? "h-[clamp(1.5rem,9vh,5rem)] [@media(orientation:landscape)_and_(max-height:480px)]:h-[clamp(1.25rem,6vh,5rem)]" : "h-10",
              active
                ? first
                  ? "glow border-primary bg-primary"
                  : "border-primary/70 bg-primary/70"
                : first
                  ? "border-primary/40 bg-primary-soft"
                  : "border-border bg-surface-2",
            )}
          />
        );
      })}
    </div>
  );
}
