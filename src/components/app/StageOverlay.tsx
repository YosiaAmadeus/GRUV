"use client";

import { ChevronLeft, ChevronRight, Minimize2, Play, Square, Volume2, VolumeX } from "lucide-react";
import { BeatBars } from "@/components/app/BeatBars";
import { cn } from "@/lib/cn";
import { sigLabel } from "@/lib/music";
import { usePlayer } from "@/lib/store/player";
import { useCurrentTrack } from "@/lib/store/selectors";
import { useSettings } from "@/lib/store/settings";
import { useUi } from "@/lib/store/ui";

/** Full-screen live mode: huge tempo, big touch targets, nothing else. */
export function StageOverlay() {
  const setStage = useUi((s) => s.setStage);
  const bpm = usePlayer((s) => s.bpm);
  const beats = usePlayer((s) => s.beats);
  const unit = usePlayer((s) => s.beatUnit);
  const playing = usePlayer((s) => s.playing);
  const muted = usePlayer((s) => s.muted);
  const position = usePlayer((s) => s.position);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const step = usePlayer((s) => s.step);
  const highContrast = useSettings((s) => s.stageHighContrast);
  const showNext = useSettings((s) => s.stageShowNext);
  const { setlist, track, index, next, prev } = useCurrentTrack();

  const counting = playing && position?.countIn;

  return (
    <div
      role="dialog"
      aria-label="Stage mode"
      className={cn(
        "pt-safe pb-safe fixed inset-0 z-50 flex flex-col bg-background p-4 md:p-8 [@media(max-height:520px)]:p-3",
        highContrast && "[&_.text-muted-foreground]:text-foreground/80",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="eyebrow truncate">
            {setlist ? `${setlist.name} · ${index + 1}/${setlist.tracks.length}` : "Stage mode"}
          </div>
          <div className="truncate font-display text-2xl font-bold md:text-4xl [@media(max-height:520px)]:text-xl">{track?.title ?? "Free Tempo"}</div>
        </div>
        <button
          type="button"
          onClick={() => setStage(false)}
          className="flex h-12 shrink-0 items-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold text-muted-foreground touch-manipulation hover:bg-accent"
        >
          <Minimize2 className="size-5" /> Exit
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 sm:gap-6 [@media(max-height:520px)]:gap-1">
        <div className="flex items-center gap-3">
          <span className={cn("size-3 rounded-full", playing ? "glow bg-primary" : "bg-muted-foreground/40")} />
          <span className="tabular font-mono text-base font-bold sm:text-lg">
            {counting
              ? `COUNT-IN · ${sigLabel(beats, unit)}`
              : playing && position
                ? `BAR ${position.bar} · BEAT ${(unit === 8 ? position.slot : position.beat) + 1} · ${sigLabel(beats, unit)}`
                : `STOPPED · ${sigLabel(beats, unit)}`}
          </span>
        </div>

        <div
          className={cn(
            "tabular font-mono font-extrabold leading-none",
            counting ? "text-amber-400 text-[28vw] md:text-[14rem]" : "text-[30vw] md:text-[16rem]",
            // Short screens (landscape phones): size by height so nothing overlaps.
            "[@media(max-height:520px)]:text-[22vh]",
          )}
          style={counting ? { color: "var(--warning)" } : undefined}
          aria-live="off"
        >
          {counting ? (position?.countText ?? "•") : bpm}
        </div>

        <div className="w-full max-w-3xl">
          <BeatBars beats={beats} unit={unit} position={position} playing={playing} size="lg" />
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-3xl grid-cols-[auto_1fr_1fr_auto] gap-2 sm:gap-3">
        <button
          type="button"
          disabled={!prev}
          onClick={() => step(-1)}
          aria-label="Previous song"
          className="grid h-20 w-14 place-items-center rounded-2xl border border-border bg-surface touch-manipulation disabled:opacity-30 sm:h-24 sm:w-16 [@media(max-height:520px)]:h-14"
        >
          <ChevronLeft className="size-8" />
        </button>
        <button
          type="button"
          onClick={toggleMute}
          aria-pressed={muted}
          className={cn(
            "flex h-20 items-center justify-center gap-2 rounded-2xl border text-xl font-bold touch-manipulation sm:h-24 sm:gap-3 sm:text-2xl [@media(max-height:520px)]:h-14",
            muted ? "border-warning text-warning" : "border-border bg-surface-2",
          )}
        >
          {muted ? <VolumeX className="size-8" /> : <Volume2 className="size-8" />}
          {muted ? "MUTED" : "MUTE"}
        </button>
        <button
          type="button"
          onClick={togglePlay}
          className={cn(
            "flex h-20 items-center justify-center gap-2 rounded-2xl text-xl font-extrabold touch-manipulation sm:h-24 sm:gap-3 sm:text-2xl [@media(max-height:520px)]:h-14",
            playing ? "bg-stop text-stop-foreground" : "bg-primary text-primary-foreground",
          )}
        >
          {playing ? <Square className="size-8 fill-current" /> : <Play className="size-8 fill-current" />}
          {playing ? "STOP" : "PLAY"}
        </button>
        <button
          type="button"
          disabled={!next}
          onClick={() => step(1)}
          aria-label="Next song"
          className="grid h-20 w-14 place-items-center rounded-2xl border border-border bg-surface touch-manipulation disabled:opacity-30 sm:h-24 sm:w-16 [@media(max-height:520px)]:h-14"
        >
          <ChevronRight className="size-8" />
        </button>
      </div>

      {showNext && (
        <div className="mt-3 truncate text-center text-sm text-muted-foreground [@media(max-height:520px)]:mt-1 [@media(max-height:520px)]:text-xs">
          {next ? (
            <>
              Next: <span className="font-semibold text-foreground">{next.title}</span> · {next.bpm} BPM
            </>
          ) : setlist ? (
            "Last song in the setlist"
          ) : (
            " "
          )}
        </div>
      )}
    </div>
  );
}
