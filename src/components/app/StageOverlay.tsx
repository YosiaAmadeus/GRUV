"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, Minimize2, Play, RefreshCw, Square, Volume2, VolumeX } from "lucide-react";
import { BeatBars } from "@/components/app/BeatBars";
import { CueBadge } from "@/components/app/CueBadge";
import { cn } from "@/lib/cn";
import { sigLabel } from "@/lib/music";
import { usePlayer } from "@/lib/store/player";
import { useCurrentTrack } from "@/lib/store/selectors";
import { useSettings } from "@/lib/store/settings";
import { toast } from "@/lib/store/toast";
import { useUi } from "@/lib/store/ui";

// Everything on this screen is sized with clamp() from the viewport's width and height, so it fits a
// 320px phone, a landscape phone, a tablet and a 4K display. Where the pieces sit (stacked, or actions
// in their own column on short landscape screens) is decided by .stage-grid in globals.css.
// Big on purpose: as tall as the tempo number and wide enough to hit without looking, mid-song.
const arrowButton =
  "grid h-(--num) min-h-14 w-(--aw) shrink-0 place-items-center rounded-2xl border border-border bg-surface touch-manipulation transition-colors hover:bg-accent active:bg-accent disabled:opacity-30 disabled:hover:bg-surface";
const arrowIcon = "size-[clamp(1.75rem,min(8vw,9vh),3rem)]";
// Written out in full (not built from pieces) so Tailwind can see the class names.
const playButton =
  "flex h-[clamp(3.75rem,13vh,7rem)] w-full items-center justify-center gap-3 rounded-2xl text-2xl font-extrabold touch-manipulation transition-colors lg:text-3xl [@media(orientation:landscape)_and_(max-height:480px)]:h-[clamp(5rem,34vh,8rem)]";
const secondaryButton =
  "flex h-[clamp(3rem,9vh,5rem)] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl text-sm font-bold touch-manipulation transition-colors @[14rem]:flex-row @[14rem]:gap-3 @[14rem]:text-xl";
const icon = "size-[clamp(1.25rem,4.5vh,2rem)] shrink-0";

const HOLD_MS = 1000;

/**
 * Leaves the stage. With `hold` the button has to be held down for a second (a fill shows the progress), so a
 * stray touch in the middle of a song can't throw you out. Letting go early shows a short hint. The Escape key
 * still leaves straight away, because pressing it is deliberate.
 */
function ExitButton({ hold, onExit }: { hold: boolean; onExit: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const begin = () => {
    clear();
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onExit();
    }, HOLD_MS);
  };
  const end = () => {
    if (timer.current === null) return; // not holding, or the hold already completed
    clear();
    setHolding(false);
    toast.info("Hold the Exit button to leave the stage.");
  };

  return (
    <button
      type="button"
      aria-label={hold ? "Exit stage mode (press and hold)" : "Exit stage mode"}
      title={hold ? "Hold to exit" : undefined}
      {...(hold
        ? {
            onPointerDown: (e: React.PointerEvent) => {
              if (e.pointerType === "mouse" && e.button !== 0) return;
              begin();
            },
            onPointerUp: end,
            onPointerLeave: end,
            onPointerCancel: end,
            onContextMenu: (e: React.MouseEvent) => e.preventDefault(), // a long press must not open the browser menu
            onKeyDown: (e: React.KeyboardEvent) => (e.key === "Enter" || e.key === " ") && !e.repeat && begin(),
            onKeyUp: end,
          }
        : { onClick: onExit })}
      className="stage-exit relative flex h-12 shrink-0 touch-none select-none items-center gap-2 overflow-hidden rounded-xl border border-border px-4 text-sm font-semibold text-muted-foreground hover:bg-accent [-webkit-touch-callout:none]"
    >
      {hold && (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 bg-primary/30 transition-[width] ease-linear"
          style={{ width: holding ? "100%" : "0%", transitionDuration: holding ? `${HOLD_MS}ms` : "120ms" }}
        />
      )}
      <Minimize2 className="relative size-5" /> <span className="relative">Exit</span>
    </button>
  );
}

/** Full-screen live mode: huge tempo, big touch targets, nothing else. */
export function StageOverlay() {
  const setStage = useUi((s) => s.setStage);
  const bpm = usePlayer((s) => s.bpm);
  const beats = usePlayer((s) => s.beats);
  const unit = usePlayer((s) => s.beatUnit);
  const countIn = usePlayer((s) => s.countIn);
  const playing = usePlayer((s) => s.playing);
  const muted = usePlayer((s) => s.muted);
  const position = usePlayer((s) => s.position);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const sync = usePlayer((s) => s.sync);
  const step = usePlayer((s) => s.step);
  const highContrast = useSettings((s) => s.stageHighContrast);
  const showNext = useSettings((s) => s.stageShowNext);
  const holdToExit = useSettings((s) => s.stageHoldToExit);

  // Stage is on screen, so the pages hidden during a refresh restore can come back (hidden behind it).
  useEffect(() => document.documentElement.removeAttribute("data-stage-restore"), []);
  const { setlist, track, index, next, prev } = useCurrentTrack();

  const counting = playing && position?.countIn;
  const display = counting ? (position?.countText ?? "•") : String(bpm);
  // Long count-in words ("INTRO") shrink so they still fit between the arrows.
  const fit = display.length <= 3 ? 1 : 3 / display.length;

  return (
    <div
      role="dialog"
      aria-label="Stage mode"
      className="pt-safe pb-safe fixed inset-0 z-50 bg-background"
      // High contrast brightens every secondary text colour on this screen by overriding the theme colour here.
      style={highContrast ? ({ "--muted-foreground": "oklch(90% 0.008 240)", "--color-muted-foreground": "oklch(90% 0.008 240)" } as CSSProperties) : undefined}
    >
      <div className="stage-grid gap-y-[clamp(0.25rem,1.5vh,1rem)] px-[clamp(0.75rem,3vw,2rem)] py-[clamp(0.5rem,2vh,2rem)]">
        <div className="stage-header">
          <div className="eyebrow truncate">{setlist ? `${setlist.name} · ${index + 1}/${setlist.tracks.length}` : "Stage mode"}</div>
          <div className="truncate font-display text-[clamp(1.25rem,5vh,2.5rem)] font-bold leading-tight">{track?.title ?? "Free Tempo"}</div>
        </div>
        <ExitButton hold={holdToExit} onExit={() => setStage(false)} />

        <div className="stage-middle flex min-h-0 flex-col items-center justify-center gap-[clamp(0.25rem,2vh,1.5rem)]">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-3">
              <span className={cn("size-3 shrink-0 rounded-full", playing ? "glow bg-primary" : "bg-muted-foreground/40")} />
              <span className="tabular font-mono text-sm font-bold sm:text-lg">
                {counting
                  ? `COUNT-IN · ${sigLabel(beats, unit)}`
                  : playing && position
                    ? `BAR ${position.bar} · BEAT ${(unit === 8 ? position.slot : position.beat) + 1} · ${sigLabel(beats, unit)}`
                    : `STOPPED · ${sigLabel(beats, unit)}`}
              </span>
            </span>
            <CueBadge on={countIn} className="px-2.5 py-1" />
          </div>

          {/* Previous / tempo / next share one row, so the arrows sit level with the number. */}
          <div className="flex w-full max-w-5xl items-center justify-between gap-(--gap)">
            <button type="button" disabled={!prev} onClick={() => step(-1)} aria-label="Previous song" className={arrowButton}>
              <ChevronLeft className={arrowIcon} strokeWidth={2.5} />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <div
                className={cn("tabular font-mono font-extrabold leading-none", counting && "text-warning")}
                style={{ fontSize: `calc(var(--num) * ${fit})` }}
                aria-live="off"
              >
                {display}
              </div>
            </div>
            <button type="button" disabled={!next} onClick={() => step(1)} aria-label="Next song" className={arrowButton}>
              <ChevronRight className={arrowIcon} strokeWidth={2.5} />
            </button>
          </div>

          <div className="w-full max-w-3xl">
            <BeatBars beats={beats} unit={unit} position={position} playing={playing} size="lg" />
          </div>
        </div>

        {/* Play gets a row of its own above Mute and Sync, so it is the easiest thing to hit. */}
        <div className="stage-actions @container mx-auto flex w-full max-w-3xl flex-col gap-[clamp(0.5rem,1.5vh,1rem)]">
          <button
            type="button"
            onClick={togglePlay}
            className={cn(playButton, playing ? "bg-stop text-stop-foreground" : "bg-primary text-primary-foreground")}
          >
            {playing ? <Square className={cn(icon, "fill-current")} /> : <Play className={cn(icon, "fill-current")} />}
            {playing ? "STOP" : "PLAY"}
          </button>
          <div className="grid grid-cols-2 gap-[clamp(0.5rem,1.5vw,1rem)]">
            <button
              type="button"
              onClick={toggleMute}
              aria-pressed={muted}
              className={cn(secondaryButton, "border", muted ? "border-warning text-warning" : "border-border bg-surface-2")}
            >
              {muted ? <VolumeX className={icon} /> : <Volume2 className={icon} />}
              {muted ? "MUTED" : "MUTE"}
            </button>
            {/* Sync reacts on press, not release, so the downbeat lands where the finger did. */}
            <button
              type="button"
              disabled={!playing}
              onPointerDown={sync}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && sync()}
              aria-label="Sync: restart the bar on beat 1"
              className={cn(secondaryButton, "border border-border bg-surface-2 disabled:opacity-40")}
            >
              <RefreshCw className={icon} />
              SYNC
            </button>
          </div>
        </div>

        <div className="stage-next truncate text-center text-xs text-muted-foreground sm:text-sm">
          {showNext &&
            (next ? (
              <>
                Next: <span className="font-semibold text-foreground">{next.title}</span> · {next.bpm} BPM
              </>
            ) : setlist ? (
              "Last song in the setlist"
            ) : null)}
        </div>
      </div>
    </div>
  );
}
