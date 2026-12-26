"use client";

import { useEffect, useRef, useState } from "react";
import { Hand, LoaderCircle, Maximize2, Minus, Mic2, Pencil, Plus, RefreshCw, Play, Save, Square, Trash2, Volume2, VolumeX } from "lucide-react";
import { BeatBars } from "@/components/app/BeatBars";
import { CueBadge } from "@/components/app/CueBadge";
import { ConfirmDialog } from "@/components/app/PageBits";
import { PlaySetlistPanel } from "@/components/app/PlaySetlistPanel";
import { SongDialog } from "@/components/app/SongDialog";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { Switch } from "@/components/ui/Switch";
import { cn } from "@/lib/cn";
import {
  MAX_BPM,
  MIN_BPM,
  SOUND_KITS,
  TIME_SIGNATURES,
  bpmTyping,
  formatBpm,
  isSoundKit,
  meterInfo,
  parseBpm,
  parseSig,
  sigLabel,
  subdivisionLabel,
  subdivisionName,
  subdivisionsFor,
} from "@/lib/music";
import { useLibrary } from "@/lib/store/library";
import { hasUnsavedChanges, usePlayer } from "@/lib/store/player";
import { PLAYING_SONG_LOCKED, isPlayingTrack, useCurrentTrack } from "@/lib/store/selectors";
import { toast } from "@/lib/store/toast";
import { useUi } from "@/lib/store/ui";
import { LIMITS } from "@/lib/validation";

/**
 * Font size for the tempo: as big as the screen size allows (--bpm-max), but never wider than the room between the
 * - and + buttons, so "300" or "172.25" can't run over them. A digit of the mono font is 0.6 em wide.
 */
function bpmFont(chars: number) {
  return { fontSize: `min(var(--bpm-max), ${(100 / (Math.max(3, chars) * 0.62)).toFixed(2)}cqw)` };
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface-2 px-2 py-2 text-center">
      <div className="eyebrow">{label}</div>
      <div className="tabular font-mono text-2xl font-bold">{value}</div>
    </div>
  );
}

export function PlayView() {
  const p = usePlayer();
  const setStage = useUi((s) => s.setStage);
  const updateTrackSettings = useLibrary((s) => s.updateTrackSettings);
  const updateTrack = useLibrary((s) => s.updateTrack);
  const addTrack = useLibrary((s) => s.addTrack);
  const deleteTrack = useLibrary((s) => s.deleteTrack);
  const pending = useLibrary((s) => s.pending);
  const { setlist, track, index } = useCurrentTrack();

  const [songDialog, setSongDialog] = useState<"new" | "edit" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [tapFlash, setTapFlash] = useState(false);
  const flashTimer = useRef<number | null>(null);
  useEffect(() => () => void (flashTimer.current && window.clearTimeout(flashTimer.current)), []);

  const counting = p.playing && p.position?.countIn;
  // The words that lead into the next section show like the count-in does.
  const cueing = p.playing && !!p.position?.cueing && !!p.position.cueText;
  // A beat ("1", "2") is as big as the tempo. A word ("INTRO", "PRE-CHORUS 2A") is smaller, and shrinks to the width
  // between the buttons, measured on its longest line: a cue with a dynamic has two ("VERSE 2", "ALL IN").
  const bigText = counting ? (p.position?.countText ?? "•") : (p.position?.cueText ?? "");
  const longest = Math.max(1, ...bigText.split("\n").map((line) => line.length));
  const wordFont = longest > 3 ? { fontSize: `min(var(--word-max), ${(100 / (longest * 0.62)).toFixed(2)}cqw)` } : undefined;
  // A song stopped (or synced) partway picks up where it was, so say so and offer the way back to the top.
  const pickedUp = !p.playing && p.guideOff && !!track && (p.countIn || !!track.notes?.length);
  const dirty = hasUnsavedChanges(p, track);
  const unit = p.beatUnit;

  function commitBpm() {
    const n = parseBpm(draft);
    if (!(n >= MIN_BPM && n <= MAX_BPM)) toast.error(`BPM must be between ${MIN_BPM} and ${MAX_BPM}, like 72 or 72.5`);
    else p.setBpm(n);
    setEditing(false);
  }

  function onTap() {
    if (!p.tap()) return;
    setTapFlash(true);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setTapFlash(false), 90);
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-5 md:px-8 md:py-8 lg:grid-cols-[1fr_300px]">
      <section className="flex min-w-0 flex-col gap-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {setlist && <div className="eyebrow truncate">{index >= 0 ? `${setlist.name} · ${index + 1} of ${setlist.tracks.length}` : setlist.name}</div>}
            <div className={cn("flex min-w-0 items-center gap-1", setlist && "mt-1")}>
              <h1 className="min-w-0 truncate text-2xl font-bold md:text-4xl">{track?.title ?? (setlist ? "No song selected" : "Free Tempo")}</h1>
              {/* The song that is playing can't be changed until the metronome stops; a tap says so instead. */}
              {track && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label="Edit song"
                    aria-disabled={p.playing || undefined}
                    title={p.playing ? PLAYING_SONG_LOCKED : "Edit song"}
                    onClick={() => (p.playing ? toast.info(PLAYING_SONG_LOCKED) : setSongDialog("edit"))}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 text-stop"
                    aria-label="Delete song"
                    aria-disabled={p.playing || undefined}
                    title={p.playing ? PLAYING_SONG_LOCKED : "Delete song"}
                    onClick={() => (p.playing ? toast.info(PLAYING_SONG_LOCKED) : setConfirmDelete(true))}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <CueBadge on={p.countIn} />
            <div
              role="status"
              className={cn(
                "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-xs font-bold",
                p.playing ? "border-primary/40 bg-primary-soft text-primary" : "border-border text-muted-foreground",
              )}
            >
              <span className={cn("size-2 rounded-full", p.playing ? "animate-pulse bg-primary" : "bg-muted-foreground/50")} />
              {p.playing ? (p.muted ? "PLAYING · MUTED" : "PLAYING") : "STOPPED"}
            </div>
          </div>
        </div>

        <div className="panel flex flex-col items-center gap-5 p-4 sm:p-5 md:p-8">
          <div className="flex w-full items-center justify-between gap-2 sm:gap-3">
            <Button variant="surface" size="xl" className="w-16 shrink-0 px-0 sm:w-20 xl:w-24" aria-label="Decrease BPM" onClick={() => p.nudgeBpm(-1)}>
              <Minus />
            </Button>
            {/* A container, so the tempo and a long cue word can be sized to the room between the buttons (cqw). */}
            <div className="@container flex min-w-0 flex-1 flex-col items-center [--bpm-max:3.75rem] sm:[--bpm-max:4.5rem] md:[--bpm-max:8rem]">
              {counting || cueing ? (
                <div
                  className={cn(
                    "tabular whitespace-pre-line text-center font-mono font-extrabold leading-none text-warning",
                    wordFont ? "[--word-max:1.875rem] sm:[--word-max:2.25rem] md:[--word-max:3.75rem]" : "text-6xl sm:text-7xl md:text-9xl",
                  )}
                  style={wordFont}
                  aria-live="polite"
                >
                  {bigText}
                </div>
              ) : editing ? (
                <input
                  autoFocus
                  inputMode="decimal"
                  aria-label="BPM"
                  value={draft}
                  onChange={(e) => setDraft(bpmTyping(e.target.value))}
                  onBlur={commitBpm}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitBpm();
                    if (e.key === "Escape") setEditing(false);
                  }}
                  className="tabular max-w-full rounded-lg bg-transparent text-center font-mono font-extrabold leading-none outline-none ring-2 ring-primary"
                  style={{ ...bpmFont(draft.length), width: `${Math.max(3, draft.length) + 0.4}ch` }}
                />
              ) : (
                <button
                  type="button"
                  aria-label={`Edit BPM, currently ${formatBpm(p.bpm)}`}
                  onClick={() => {
                    setDraft(formatBpm(p.bpm));
                    setEditing(true);
                  }}
                  className="tabular rounded-lg font-mono font-extrabold leading-none"
                  style={bpmFont(formatBpm(p.bpm).length)}
                >
                  {formatBpm(p.bpm)}
                </button>
              )}
              <span className="eyebrow mt-2 text-center">{counting || cueing ? (
                counting ? "Count-in" : "Next section"
              ) : (
                <>
                  BPM <span className="font-sans text-base normal-case leading-none">{meterInfo(p.beats, unit).bpmSymbol}</span>
                  {unit === 8 && p.beats === 6 && <> (♩. = {formatBpm(Math.round((p.bpm / 3) * 10) / 10)})</>} · tap to edit
                </>
              )}</span>
            </div>
            <Button variant="surface" size="xl" className="w-16 shrink-0 px-0 sm:w-20 xl:w-24" aria-label="Increase BPM" onClick={() => p.nudgeBpm(1)}>
              <Plus />
            </Button>
          </div>

          <div className="flex w-full items-center gap-3">
            <span className="font-mono text-xs text-muted-foreground">{MIN_BPM}</span>
            <Slider min={MIN_BPM} max={MAX_BPM} value={p.bpm} onValueChange={p.setBpm} aria-label="Tempo" />
            <span className="font-mono text-xs text-muted-foreground">{MAX_BPM}</span>
          </div>

          <BeatBars beats={p.beats} unit={unit} position={p.position} playing={p.playing} />

          <div className="grid w-full grid-cols-3 gap-2 sm:gap-3">
            <Readout label="Bar" value={p.playing && p.position ? (counting ? "CUE" : String(p.position.bar)) : "—"} />
            <Readout label="Beat" value={p.playing && p.position ? String((unit === 8 ? p.position.slot : p.position.beat) + 1) : "—"} />
            <div className="rounded-lg bg-surface-2 px-1 py-2 text-center min-[360px]:px-2">
              <label htmlFor="time-signature" className="eyebrow block max-[359px]:text-[0.55rem] max-[359px]:tracking-[0.04em] max-[259px]:text-[0.45rem]">
                Time Signature
              </label>
              <Select
                id="time-signature"
                value={sigLabel(p.beats, unit)}
                disabled={p.playing}
                onChange={(e) => {
                  const sig = parseSig(e.target.value);
                  if (sig) p.setTimeSignature(sig.beats, sig.unit);
                }}
                wrapperClassName="mx-auto w-full max-w-24"
                className="h-8 min-w-0 border-0 bg-transparent px-0 pr-5 text-center font-mono text-lg font-bold [text-align-last:center] sm:text-xl"
                chevronClassName="right-0 size-3.5"
              >
                {TIME_SIGNATURES.map((s) => (
                  <option key={sigLabel(s.beats, s.unit)} value={sigLabel(s.beats, s.unit)}>
                    {sigLabel(s.beats, s.unit)}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        {dirty && track && (
          <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <span className="font-semibold">Changed from the saved song.</span>{" "}
              <span className="text-muted-foreground">Save to keep these settings for “{track.title}”.</span>
            </p>
            <div className="flex gap-2">
              <Button variant="surface" size="sm" disabled={p.playing || pending} onClick={() => p.applyTrack(track)}>
                Revert
              </Button>
              <Button
                size="sm"
                disabled={pending}
                onClick={() =>
                  void updateTrackSettings(track.id, {
                    bpm: p.bpm,
                    timeSignature: p.beats,
                    beatUnit: unit,
                    subdivision: p.subdivision,
                    countIn: p.countIn,
                  })
                }
              >
                {pending ? <LoaderCircle className="animate-spin" /> : <Save />} Save to song
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Button variant={p.playing ? "surface" : "play"} size="xl" onClick={p.play} disabled={p.playing}>
            <Play className="fill-current" /> {p.playing ? "Playing" : "Start"}
          </Button>
          <Button variant="stop" size="xl" onClick={p.stop} disabled={!p.playing}>
            <Square className="fill-current" /> STOP
          </Button>
        </div>

        {pickedUp && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/40 px-4 py-2.5">
            <p className="text-sm text-muted-foreground">Start picks the song up where you stopped, with no count-in.</p>
            <Button variant="surface" size="sm" onClick={p.startOver}>
              Start over
            </Button>
          </div>
        )}

        <div className="grid grid-cols-4 gap-2 sm:gap-3">
          <Button
            variant={p.muted ? "outline" : "surface"}
            size="touch"
            onClick={p.toggleMute}
            aria-pressed={p.muted}
            aria-label={p.muted ? "Unmute" : "Mute"}
            className={cn("px-2", p.muted && "border-warning text-warning hover:text-warning")}
          >
            {p.muted ? <VolumeX /> : <Volume2 />} <span className="hidden min-[380px]:inline">{p.muted ? "Muted" : "Mute"}</span>
          </Button>
          {/* Tap and Sync react on press, not release, so the beat lands where the finger did. */}
          <Button
            variant={tapFlash ? "active" : "surface"}
            size="touch"
            onPointerDown={onTap}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && onTap()}
            aria-label="Tap tempo"
            disabled={p.playing}
            className="px-2"
          >
            <Hand /> <span className="hidden min-[380px]:inline">Tap</span>
          </Button>
          <Button
            variant="surface"
            size="touch"
            onPointerDown={p.sync}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.repeat && p.sync()}
            disabled={!p.playing || !!counting || cueing}
            aria-label="Sync: restart the bar on beat 1"
            className="px-2"
            title="Restart the bar on beat 1"
          >
            <RefreshCw /> <span className="hidden min-[380px]:inline">Sync</span>
          </Button>
          <Button variant="surface" size="touch" onClick={() => setStage(true)} aria-label="Stage mode" className="px-2">
            <Maximize2 /> <span className="hidden min-[380px]:inline">Stage</span>
          </Button>
        </div>

        <div className="panel grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-1 min-[1400px]:grid-cols-2">
          <div>
            <label htmlFor="click-sound" className="eyebrow mb-2 block">
              Click sound
            </label>
            <Select id="click-sound" value={p.sound} disabled={p.playing} onChange={(e) => isSoundKit(e.target.value) && p.setSound(e.target.value)}>
              {SOUND_KITS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <div className="eyebrow mb-2 flex justify-between">
              <label htmlFor="volume">Volume</label>
              <span>{Math.round(p.volume * 100)}%</span>
            </div>
            <div className="flex h-12 items-center gap-3 rounded-md bg-surface-2 px-4">
              <Volume2 className="size-4 shrink-0 text-muted-foreground" />
              <Slider id="volume" min={0} max={1} step={0.01} value={p.volume} onValueChange={p.setVolume} />
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-1 min-[1400px]:col-span-2">
            <div className="eyebrow mb-2">Subdivision</div>
            <div role="radiogroup" aria-label="Subdivision" className={cn("grid gap-1 rounded-xl bg-surface-2 p-1", "grid-cols-5")}>
              {subdivisionsFor(unit).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-label={subdivisionName(v, unit)}
                  title={subdivisionName(v, unit)}
                  aria-checked={p.subdivision === v}
                  disabled={p.playing}
                  onClick={() => p.setSubdivision(v)}
                  className={cn(
                    "h-10 rounded-lg border text-xs font-bold tracking-wide touch-manipulation transition-colors disabled:opacity-50 sm:text-sm",
                    p.subdivision === v ? "border-primary/40 bg-primary-soft text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {subdivisionLabel(v, unit)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2.5 sm:col-span-2 lg:col-span-1 min-[1400px]:col-span-2">
            <label htmlFor="count-in" className="flex items-center gap-3 text-sm">
              <Mic2 className={cn("size-4", p.countIn ? "text-warning" : "text-muted-foreground")} />
              <span>
                <span className="block font-semibold">Count-in cue</span>
                <span className="text-xs text-muted-foreground">Spoken count-in before the click.</span>
              </span>
            </label>
            <Switch id="count-in" checked={p.countIn} disabled={p.playing} onCheckedChange={p.setCountIn} />
          </div>
        </div>

        <p className="hidden text-center text-xs text-muted-foreground md:block">
          Shortcuts: Space play/stop · M mute · Esc stop. Actual latency depends on your device.
        </p>
      </section>

      <PlaySetlistPanel onSaveNew={() => setSongDialog("new")} saveNewDisabled={!setlist || setlist.tracks.length >= LIMITS.tracksPerSetlist || pending} />

      <SongDialog
        open={songDialog !== null}
        track={songDialog === "edit" ? track : null}
        prefillFromPlayer={songDialog === "new"}
        onClose={() => setSongDialog(null)}
        onSubmit={async (input) => {
          if (!setlist) return false;
          if (songDialog === "edit" && track) {
            const ok = await updateTrack(track.id, input);
            // Show the saved values right away, but never change meter under a song that is playing.
            if (ok && !usePlayer.getState().playing) usePlayer.getState().loadTrack(setlist.id, track.id);
            return ok;
          }
          const id = await addTrack(setlist.id, input);
          if (id) usePlayer.getState().loadTrack(setlist.id, id);
          return !!id;
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete song?"
        description={<>“{track?.title}” will be permanently deleted from this setlist.</>}
        busy={pending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (track && isPlayingTrack(track.id)) {
            toast.info(PLAYING_SONG_LOCKED);
            return setConfirmDelete(false);
          }
          if (track && (await deleteTrack(track.id))) setConfirmDelete(false);
        }}
      />
    </div>
  );
}
