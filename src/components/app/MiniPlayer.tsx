"use client";

import Link from "next/link";
import { Play, Square, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatBpm, sigLabel } from "@/lib/music";
import { usePlayer } from "@/lib/store/player";
import { useCurrentTrack } from "@/lib/store/selectors";

/** Transport that stays reachable on every page, so you can stop the click without going back to Play. */
export function MiniPlayer({ vertical = false }: { vertical?: boolean }) {
  const bpm = usePlayer((s) => s.bpm);
  const beats = usePlayer((s) => s.beats);
  const unit = usePlayer((s) => s.beatUnit);
  const playing = usePlayer((s) => s.playing);
  const muted = usePlayer((s) => s.muted);
  const position = usePlayer((s) => s.position);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const { track } = useCurrentTrack();

  return (
    <div className={cn("flex items-center gap-2", vertical ? "panel flex-col items-stretch p-3" : "px-3 py-2")}>
      <Link href="/" className="min-w-0 flex-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="flex items-center gap-2">
          <span className={cn("size-2 shrink-0 rounded-full", playing ? "glow bg-primary" : "bg-muted-foreground/40")} />
          <span className="truncate text-sm font-semibold">{track?.title ?? "Free Tempo"}</span>
        </div>
        <div className="tabular truncate font-mono text-xs text-muted-foreground">
          {formatBpm(bpm)} BPM · {sigLabel(beats, unit)}
          {playing && position && !position.countIn && ` · ${position.bar}.${position.beat + 1}`}
        </div>
      </Link>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={muted}
          className={cn(
            "grid size-11 place-items-center rounded-lg border touch-manipulation",
            muted ? "border-warning/50 text-warning" : "border-border bg-surface-2",
          )}
        >
          {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
        </button>
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "Stop" : "Play"}
          className={cn(
            "grid h-11 place-items-center rounded-lg font-bold touch-manipulation",
            vertical ? "flex-1" : "w-14",
            playing ? "bg-stop text-stop-foreground" : "bg-primary text-primary-foreground",
          )}
        >
          {playing ? <Square className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
        </button>
      </div>
    </div>
  );
}
