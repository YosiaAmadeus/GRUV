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
              "min-w-0 flex-1 rounded-lg border transition-[background-color,box-shadow] duration-75",
              size === "lg" ? "max-w-32" : "max-w-20",
              first
                ? size === "lg" ? "h-24 sm:h-32 [@media(max-height:520px)]:h-12" : "h-16"
                : accent
                  ? size === "lg" ? "h-20 sm:h-24 [@media(max-height:520px)]:h-9" : "h-12"
                  : size === "lg" ? "h-14 sm:h-20 [@media(max-height:520px)]:h-7" : "h-10",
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
