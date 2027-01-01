"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Crosshair, FileAudio, Flag, LoaderCircle, MapPin, NotebookPen, Pause, Pencil, Play, Plus, Repeat, SkipBack, SkipForward, Trash2, Upload } from "lucide-react";
import { BeatBars } from "@/components/app/BeatBars";
import { ClickFixer } from "@/components/app/ClickFixer";
import { ConfirmDialog, LibraryGate, PageHeader } from "@/components/app/PageBits";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { Switch } from "@/components/ui/Switch";
import { getPractice } from "@/lib/audio/engine";
import { DYNAMIC_GROUPS, PART_KINDS, SECTION_VARIANTS, chartBars, dynamicKinds, isDynamicKind, isFreeKind, isLetteredKind, layoutChart, type ChartSection } from "@/lib/chart";
import { cn } from "@/lib/cn";
import { MAX_BPM, MIN_BPM, bpmTyping, clampBpm, formatBpm, isValidBpm, parseBpm, sigLabel } from "@/lib/music";
import { SONG_END, UNNAMED, chartFromMarks, formatTime, labelMarks, partAt, roundTime, type ClickPlan, type PracticeData, type PracticeMark } from "@/lib/practice";
import { MAX_RECORDING_BYTES } from "@/lib/recordings";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { practiceDataOf, practiceMeter, usePractice } from "@/lib/store/practice";
import { PLAYING_SONG_LOCKED, isPlayingTrack } from "@/lib/store/selectors";
import { useSettings } from "@/lib/store/settings";
import { toast } from "@/lib/store/toast";
import type { Track } from "@/lib/types";
import { usePracticePosition } from "@/lib/usePracticePosition";
import { LIMITS } from "@/lib/validation";

const practice = usePractice.getState;
const edit = (change: (data: PracticeData) => PracticeData) => practice().edit(change);

/** A part found from where the recording is (the one it is in, the nearest ...). Renders only when the answer changes. */
function usePartAtPlayhead(find: (starts: readonly number[], t: number) => number, starts: readonly number[]): number {
  const playing = usePractice((s) => s.playing);
  const pausedAt = usePractice((s) => s.pausedAt);
  // The answer of the last frame, with the parts it was found in. When they change while playing (one deleted, all
  // cleared), that answer may point past them, so until the next frame it is found again in the new ones.
  const [live, setLive] = useState<{ starts: readonly number[]; index: number } | null>(null);
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    const frame = () => {
      const index = find(starts, getPractice().position());
      setLive((last) => (last && last.starts === starts && last.index === index ? last : { starts, index }));
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(id);
      setLive(null); // the next play starts from wherever it is then
    };
  }, [playing, starts, find]);
  if (!playing) return find(starts, pausedAt);
  return live && live.starts === starts ? live.index : find(starts, getPractice().position());
}

function hasChart(track: Track) {
  return (track.sections?.length ?? 0) > 0;
}

/** The mark at time `t` in the song's marks as they are now (after a change that may have put it elsewhere in the list). */
function markIndexAt(t: number, kind: string): number {
  const s = practice();
  const track = useLibrary
    .getState()
    .setlists.flatMap((l) => l.tracks)
    .find((x) => x.id === s.trackId);
  return practiceDataOf(track ?? null, s.draft).marks.findIndex((m) => Math.abs(m.t - t) < 0.0005 && m.kind === kind);
}

/** "+10 ms", "−20 ms", "0 ms". */
function shiftLabel(shift: number) {
  const ms = Math.round(shift * 1000);
  return ms === 0 ? "0 ms" : `${ms > 0 ? "+" : "−"}${Math.abs(ms)} ms`;
}

// ---------------------------------------------------------------------------

function SongPicker({ track }: { track: Track | null }) {
  const setlists = useLibrary((s) => s.setlists);
  const parts = track ? layoutChart(track.sections).length : 0;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="practice-song" className="eyebrow">
        Song
      </label>
      <Select id="practice-song" value={track?.id ?? ""} onChange={(e) => practice().selectTrack(e.target.value || null)}>
        <option value="">Pick a song</option>
        {setlists
          .filter((s) => s.tracks.length > 0)
          .map((s) => (
            <optgroup key={s.id} label={s.name}>
              {s.tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </optgroup>
          ))}
      </Select>
      {track && (
        <p className="font-mono text-xs text-muted-foreground">
          {formatBpm(track.bpm)} BPM · {sigLabel(track.timeSignature, track.beatUnit)} · {parts ? `chart with ${parts} part${parts === 1 ? "" : "s"}` : "no chart"}
        </p>
      )}
    </div>
  );
}

function RecordingCard({ track, data }: { track: Track; data: PracticeData }) {
  const status = usePractice((s) => s.status);
  const recording = usePractice((s) => s.recording);
  const error = usePractice((s) => s.error);
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const input = (
    <input
      ref={fileRef}
      type="file"
      accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ""; // the same file can be picked again
        if (file) void practice().addRecording(file);
      }}
    />
  );

  // "none" too: the page has only just opened and is about to look for the recording.
  if (status === "loading" || status === "none") {
    return (
      <div className="panel flex items-center gap-3 p-5 text-sm text-muted-foreground" role="status">
        <LoaderCircle className="size-5 animate-spin" /> Opening the recording…
      </div>
    );
  }

  if (status !== "ready" || !recording) {
    return (
      <div className="panel flex flex-col items-start gap-3 p-5">
        <h2 className="text-lg font-bold">Add a recording</h2>
        {status === "error" && <p className="text-sm text-stop">{error}</p>}
        <p className="max-w-prose text-sm text-muted-foreground">
          An mp3 of “{track.title}” (or m4a, wav), up to {MAX_RECORDING_BYTES / 1048576}&nbsp;MB. GRUV finds its beat so the click follows it. The file
          stays on this device and isn&apos;t uploaded, so on another phone or laptop you add it there too. Your marks and click fixes are saved with the
          song.
        </p>
        {data.file && (
          <p className="text-xs text-muted-foreground">
            The marks were set on “{data.file.name}” ({formatTime(data.file.duration)}).
          </p>
        )}
        <Button size="lg" onClick={() => fileRef.current?.click()}>
          <Upload /> Choose a recording
        </Button>
        {input}
      </div>
    );
  }

  const mismatch =
    data.marks.length > 0 && !!data.file && (data.file.name !== recording.name || Math.abs(data.file.duration - recording.duration) > 0.5);
  return (
    <div className="panel flex flex-col gap-3 p-4">
      <div className="flex items-center gap-3">
        <FileAudio className="size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{recording.name}</div>
          <div className="font-mono text-xs text-muted-foreground">
            {formatTime(recording.duration)} · <span className="whitespace-nowrap">on this device</span>
          </div>
        </div>
        <Button variant="surface" size="sm" onClick={() => fileRef.current?.click()}>
          Change
        </Button>
        <Button variant="ghost" size="icon" className="shrink-0 text-stop" aria-label="Remove the recording from this device" onClick={() => setConfirmRemove(true)}>
          <Trash2 />
        </Button>
        {input}
      </div>
      {mismatch && (
        <div className="flex flex-col gap-2 rounded-lg border border-warning/40 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            The marks were set on “{data.file!.name}” ({formatTime(data.file!.duration)}). Check that they still fit this recording.
          </p>
          <Button
            variant="surface"
            size="sm"
            className="shrink-0"
            onClick={() => edit((d) => ({ ...d, file: { name: recording.name, duration: roundTime(recording.duration) } }))}
          >
            They fit
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={confirmRemove}
        title="Remove the recording?"
        description={<>“{recording.name}” is removed from this device. The marks stay with the song.</>}
        confirmLabel="Remove"
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => {
          setConfirmRemove(false);
          void practice().removeRecording();
        }}
      />
    </div>
  );
}

function SeekBar({ plan, marks, duration }: { plan: ClickPlan; marks: readonly PracticeMark[]; duration: number }) {
  const pos = usePracticePosition();
  // While a finger (or the mouse) holds the bar, it shows where it is being dragged to, not where the recording plays;
  // the recording moves there when it is let go. Arrow keys move it right away.
  const held = useRef(false);
  const dragged = useRef<number | null>(null);
  /** When it was let go: the browser's own "change" comes just after, with the place it showed then (not where it went). */
  const letGoAt = useRef(0);
  const [drag, setDrag] = useState<number | null>(null);
  const value = Math.min(drag ?? pos, duration);
  const hold = () => {
    held.current = true;
  };
  const letGo = () => {
    if (!held.current) return;
    held.current = false;
    letGoAt.current = performance.now();
    if (dragged.current !== null) practice().seek(dragged.current);
    dragged.current = null;
    setDrag(null);
  };
  return (
    <div className="flex w-full flex-col gap-1">
      <div className="relative">
        <Slider
          min={0}
          max={duration || 1}
          step={0.01}
          value={value}
          aria-label="Place in the recording"
          aria-valuetext={formatTime(value)}
          // Sideways drags belong to the bar, so the page doesn't take the touch over for scrolling halfway through.
          className="touch-pan-y"
          onPointerDown={hold}
          onTouchStart={hold}
          onValueChange={(v) => {
            if (!held.current) {
              if (performance.now() - letGoAt.current > 300) practice().seek(v);
              return;
            }
            dragged.current = v;
            setDrag(v);
          }}
          onPointerUp={letGo}
          onTouchEnd={letGo}
          onTouchCancel={letGo}
          onBlur={letGo}
        />
        {/* The marks along the bar (inside the thumb's half width at each end, where the thumb's middle can reach). */}
        <div aria-hidden className="pointer-events-none absolute inset-x-[9px] top-1/2 h-3.5 -translate-y-1/2">
          {duration > 0 &&
            plan.starts.map((t, i) => (
              <span
                key={`${t}-${marks[i]?.kind}`}
                className={cn("absolute top-0 h-3.5 w-0.5 -translate-x-1/2 rounded-full", marks[i]?.kind === SONG_END ? "bg-stop" : "bg-foreground/70")}
                style={{ left: `${Math.min(100, (t / duration) * 100)}%` }}
              />
            ))}
        </div>
      </div>
      <div className="tabular flex justify-between font-mono text-xs text-muted-foreground">
        <span>{formatTime(value)}</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}

/**
 * The handlers of a button that acts on the place in the recording: the place is taken when the finger lands (where the
 * tap was meant), and it acts once the finger is let go, as a tap. A touch that turns into a scroll is no tap, so it
 * doesn't act; nor does one that lands on the button on its way up or down the page.
 */
function useTapAt(act: (at: number) => void) {
  const at = useRef<number | null>(null);
  return {
    onPointerDown: () => {
      at.current = practice().position();
    },
    onPointerCancel: () => {
      at.current = null;
    },
    // Also the keyboard's Enter and Space, which press a button with no finger (the place is where it is then).
    onClick: () => {
      const t = at.current ?? practice().position();
      at.current = null;
      act(t);
    },
  };
}

/**
 * The button that marks the recording where it is: bar 1 of the chart (which marks every part from there), or a new
 * mark. The mark lands where the finger did (see useTapAt); GRUV puts it on the beat that was meant.
 */
function MarkButton({ track, data, plan }: { track: Track; data: PracticeData; plan: ClickPlan }) {
  const beat = usePractice((s) => s.beat.status);
  const chart = hasChart(track) && !data.marks.length;
  const waiting = chart && beat === "working" && plan.beats.length < 2;
  const barOne = chart && plan.beats.length >= 2;
  const tap = useTapAt((at) => (barOne ? practice().tapBarOne(at) : practice().tapMark(at)));
  return (
    <Button
      variant="active"
      size="touch"
      className="w-full min-w-0"
      disabled={waiting}
      {...tap}
    >
      {waiting ? <LoaderCircle className="animate-spin" /> : barOne ? <Flag /> : <MapPin />}
      <span className="truncate">{waiting ? "Finding the beat…" : barOne ? "Bar 1 is here" : "Mark a part here"}</span>
    </Button>
  );
}

function PlayerPanel({ track, data, plan, labels }: { track: Track; data: PracticeData; plan: ClickPlan; labels: string[] }) {
  const playing = usePractice((s) => s.playing);
  const tick = usePractice((s) => s.tick);
  const loop = usePractice((s) => s.loop);
  const beat = usePractice((s) => s.beat.status);
  const duration = usePractice((s) => s.recording?.duration ?? 0);
  const current = usePartAtPlayhead(partAt, plan.starts);
  const meter = practiceMeter(track);
  const counting = playing && !!tick?.countIn;
  /** The next part's name (then the count) said over the click, as the recording plays on into it. */
  const cue = playing && !counting && tick?.cueing ? tick.cueText : null;
  const unit = meter.eighthsPerBpmBeat === 1 ? 8 : 4;
  // Whether the click plays where the recording is (a part can have it off, and before the first beat there is none).
  const part = current >= 0 ? plan.parts[current] : null;
  const clickHere = part ? !part.silent && part.beats > 0 : plan.beats.length > 0 && (!tick || tick.part === -1);
  const showTick = playing && !!tick && (counting || clickHere);

  const big = counting
    ? (tick?.countText ?? "•")
    : cue
      ? cue
      : ((current >= 0 ? labels[current] : undefined) ?? (data.marks.length ? "Before the first mark" : "No marks yet"));
  const line = !playing
    ? "PAUSED"
    : counting
      ? "COUNT-IN"
      : showTick && tick
        ? `BAR ${tick.bar}${tick.bars && tick.bar <= tick.bars ? `/${tick.bars}` : ""} · BEAT ${(unit === 8 ? tick.slot : tick.beat) + 1}`
        : beat === "working"
          ? "FINDING THE BEAT…"
          : "NO CLICK HERE";

  const seekOrPlay = (index: number) => (practice().playing ? practice().playMark(index) : practice().seek(plan.starts[index]));
  function previous() {
    const pos = getPractice().position();
    const i = partAt(plan.starts, pos);
    // Back to the start of this part, or to the part before when this one has only just started.
    const target = i < 0 ? -1 : pos - plan.starts[i] > 2 ? i : i - 1;
    if (target < 0) practice().seek(0);
    else seekOrPlay(target);
  }
  function next() {
    const pos = getPractice().position();
    const i = plan.starts.findIndex((t, k) => t > pos + 0.05 && data.marks[k]?.kind !== SONG_END);
    if (i >= 0) seekOrPlay(i);
  }
  const loopable = current >= 0 && data.marks[current]?.kind !== SONG_END;

  return (
    <div className="panel flex flex-col items-center gap-4 p-4 sm:p-5">
      <div className="flex min-h-20 w-full flex-col items-center justify-center text-center">
        <div
          className={cn(
            "whitespace-pre-line font-mono text-3xl font-extrabold leading-tight wrap-break-word sm:text-4xl",
            counting || cue ? "text-warning" : current >= 0 ? "text-foreground" : "text-xl text-muted-foreground sm:text-2xl", // a state, not a part
          )}
          aria-live="polite"
        >
          {counting || cue ? big : big.replace(" · ", "\n")}
        </div>
        <div className="eyebrow mt-1">{line}</div>
      </div>
      <BeatBars beats={meter.beatLengths.length} unit={unit} position={showTick ? tick : null} playing={showTick} />
      <SeekBar plan={plan} marks={data.marks} duration={duration} />
      <div className="grid w-full grid-cols-[auto_1fr_auto] gap-2">
        <Button variant="surface" size="touch" className="px-4" aria-label="Previous part" onClick={previous}>
          <SkipBack />
        </Button>
        <Button variant={playing ? "surface" : "play"} size="touch" onClick={() => practice().toggle()}>
          {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />} {playing ? "Pause" : "Play"}
        </Button>
        <Button variant="surface" size="touch" className="px-4" aria-label="Next part" onClick={next}>
          <SkipForward />
        </Button>
      </div>
      <div className="grid w-full grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        <MarkButton track={track} data={data} plan={plan} />
        <Button
          variant={loop !== null ? "active" : "surface"}
          size="touch"
          className="min-w-0"
          aria-pressed={loop !== null}
          disabled={loop === null && !loopable}
          onClick={() => practice().setLoop(loop !== null ? null : current)}
        >
          <Repeat />
          <span className="truncate">{loop !== null ? `Looping “${labels[loop] ?? ""}”` : "Loop this part"}</span>
        </Button>
      </div>
    </div>
  );
}

/** The steady tempo, typed like the song's (72.5). Remounted (by key) when it changes elsewhere. */
function SteadyTempo({ track, bpm }: { track: Track; bpm: number }) {
  const [text, setText] = useState(formatBpm(bpm));
  function commit() {
    const n = parseBpm(text);
    if (!(n >= MIN_BPM && n <= MAX_BPM)) {
      setText(formatBpm(bpm));
      return;
    }
    if (n !== bpm) practice().setSteady(n);
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        id="practice-steady"
        aria-label="Steady tempo"
        inputMode="decimal"
        autoComplete="off"
        className="w-24 font-mono"
        value={text}
        onChange={(e) => setText(bpmTyping(e.target.value))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      <span className="font-mono text-sm text-muted-foreground">BPM</span>
      {bpm !== track.bpm && (
        <Button variant="ghost" size="sm" onClick={() => practice().setSteady(track.bpm)}>
          Use the song&apos;s ({formatBpm(track.bpm)})
        </Button>
      )}
    </div>
  );
}

function ClickPanel({ track, data, plan }: { track: Track; data: PracticeData; plan: ClickPlan }) {
  const beat = usePractice((s) => s.beat);
  const [fixing, setFixing] = useState(false);
  const steady = data.tempo.kind === "steady";
  const scale = data.tempo.kind === "found" ? data.tempo.scale : 1;
  const hasBeats = plan.beats.length >= 2;
  const setScale = (s: 1 | 2 | 0.5) => practice().setScale(scale === s ? 1 : s);
  const tapOne = useTapAt((at) => practice().tapOne(at));
  // One tempo all through is shown as it is; a tempo that moves, as the song's average.
  const shown = plan.even ? plan.bpm : (plan.average ?? plan.bpm);

  let status: ReactNode;
  if (steady) status = <>A steady click at the tempo below, the same all through.</>;
  else if (beat.status === "working" || (beat.status === "none" && !hasBeats))
    status = (
      <span className="flex items-center gap-2" role="status">
        <LoaderCircle className="size-4 shrink-0 animate-spin" /> Finding the beat in the recording… {Math.round(beat.progress * 100)}%
      </span>
    );
  else if (beat.status === "failed")
    status = (
      <span className="flex flex-wrap items-center gap-2">
        Couldn&apos;t look for the beat in this recording.
        <Button variant="surface" size="sm" onClick={() => practice().findBeat()}>
          Try again
        </Button>
      </span>
    );
  else if (!hasBeats) status = <>No steady beat was found in this recording. Use a steady tempo, or play it without the click.</>;
  else
    status = (
      <>
        Follows the recording · {plan.even ? "" : "about "}
        <span className="font-mono font-semibold text-foreground">{shown !== null ? formatBpm(shown) : "?"}</span>&nbsp;BPM{plan.even ? "" : " on average"}{" "}
        <span className="whitespace-nowrap">(the song is set to {formatBpm(track.bpm)})</span>
      </>
    );
  // The song's tempo was only a guess: offer what the click goes at, at any speed, as it was found (100.03 too).
  const suggest = !steady && hasBeats && shown !== null && isValidBpm(shown) && Math.abs(shown - track.bpm) >= 0.01 ? shown : null;
  const offbeat = !steady && data.offbeat;
  // Clicks fixed by hand, and fixes that find no click as it goes now (they come back with the speed they were made at).
  const waiting = steady ? 0 : plan.fixes.unused;
  const fixed = steady ? 0 : data.pins.length - waiting;
  const unit = practiceMeter(track).eighthsPerBpmBeat === 1 ? 8 : 4;

  return (
    <section className="panel flex flex-col gap-3 p-4" aria-labelledby="click-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="click-title" className="text-lg font-bold">
          Click
        </h2>
        <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="How the click goes">
          <Button variant={steady ? "ghost" : "active"} size="sm" aria-pressed={!steady} onClick={() => steady && practice().setSteady(null)}>
            Follow the recording
          </Button>
          <Button variant={steady ? "active" : "ghost"} size="sm" aria-pressed={steady} onClick={() => !steady && practice().setSteady(clampBpm(plan.bpm ?? track.bpm))}>
            Steady
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{status}</p>
      {suggest !== null && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
          <span className="min-w-0 flex-1">
            The recording goes at {plan.even ? "" : "about "}
            {formatBpm(suggest)} BPM{plan.even ? "" : " on average"}. Set the song to that, for the Play page too?
          </span>
          <Button variant="active" size="sm" onClick={() => void practice().setSongBpm(suggest)}>
            Use {formatBpm(suggest)} BPM
          </Button>
        </div>
      )}

      {steady && data.tempo.kind === "steady" && <SteadyTempo key={data.tempo.bpm} track={track} bpm={data.tempo.bpm} />}

      {!steady && hasBeats && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="eyebrow">Speed</span>
          <div className="flex items-center gap-1.5">
            <Button variant={scale === 0.5 ? "active" : "surface"} size="sm" aria-pressed={scale === 0.5} onClick={() => setScale(0.5)}>
              Half speed
            </Button>
            <Button variant={scale === 2 ? "active" : "surface"} size="sm" aria-pressed={scale === 2} onClick={() => setScale(2)}>
              Double speed
            </Button>
          </div>
        </div>
      )}

      {hasBeats && (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="active"
                className="min-w-0"
                aria-describedby="this-is-1-help"
                {...tapOne}
              >
                <Flag /> This is 1
              </Button>
              {/* The tapped "1" counts the bars only while no part is marked (each mark is a "1" of its own). */}
              {!steady && data.one !== null && (!data.marks.length || data.marks[0].kind === SONG_END) && (
                <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  You tapped the &ldquo;1&rdquo; at <span className="font-mono">{formatTime(data.one)}</span>
                  <Button variant="ghost" size="sm" onClick={() => edit((d) => ({ ...d, one: null }))}>
                    Let GRUV find it
                  </Button>
                </span>
              )}
            </div>
            <p id="this-is-1-help" className="text-xs text-muted-foreground">
              {steady ? (
                <>Accent on the wrong beat? While it plays, tap this on any &ldquo;1&rdquo;: the click lines up there. It doesn&apos;t add a mark.</>
              ) : (
                <>
                  Accent on the wrong beat? While it plays, tap this on any &ldquo;1&rdquo;. Inside a part, that part&apos;s mark moves to fit,
                  which fixes a part in yellow. Tapped before the click starts (a quiet intro), the click starts there, with its count-in. It
                  doesn&apos;t add a mark.
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="eyebrow">Timing</span>
            {/* The two buttons and the value stay on one line (the label goes above them when the screen is narrow). */}
            <div className="flex items-center gap-1.5">
              <Button variant="surface" size="sm" className="font-mono" aria-label="Click 10 ms earlier" onClick={() => practice().nudgeShift(-0.01)}>
                −10 ms
              </Button>
              <span className="tabular min-w-16 text-center font-mono text-sm">{shiftLabel(data.shift)}</span>
              <Button variant="surface" size="sm" className="font-mono" aria-label="Click 10 ms later" onClick={() => practice().nudgeShift(0.01)}>
                +10 ms
              </Button>
            </div>
            {!steady && (
              <Button variant={offbeat ? "active" : "surface"} size="sm" aria-pressed={offbeat} onClick={() => practice().setOffbeat(!offbeat)}>
                Half a beat
              </Button>
            )}
          </div>
          {!steady && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="eyebrow">By hand</span>
              <Button variant={fixing ? "active" : "surface"} size="sm" aria-expanded={fixing} onClick={() => setFixing(!fixing)}>
                <Pencil /> Fix clicks
              </Button>
              {(fixed > 0 || waiting > 0) && (
                <span className="text-xs text-muted-foreground">
                  {fixed > 0 && `${fixed} click${fixed === 1 ? "" : "s"} fixed`}
                  {fixed > 0 && waiting > 0 && " · "}
                  {waiting > 0 && `${waiting} fix${waiting === 1 ? " waits" : "es wait"}: made at another speed or with Half a beat`}
                </span>
              )}
            </div>
          )}
          {!steady && fixing && <ClickFixer data={data} plan={plan} unit={unit} onClose={() => setFixing(false)} />}
        </>
      )}

      {!steady && (
        <p className="text-xs text-muted-foreground">
          If the click runs at twice the song&apos;s speed (or half), use the speed buttons. If every click sits a little early or late, move them with
          Timing. If it sits right between the beats (on the &ldquo;and&rdquo;: Double speed sounds right but normal speed doesn&apos;t), turn on Half
          a beat. If only some clicks are off the band (around a fill, an accent, a held chord), fix just those with Fix clicks.
        </p>
      )}
    </section>
  );
}

function MarkDialog({ data, plan, labels, index, onIndex, onClose }: { data: PracticeData; plan: ClickPlan; labels: string[]; index: number; onIndex: (index: number) => void; onClose: () => void }) {
  const m = data.marks[index];
  if (!m) return null;
  const isLast = index === data.marks.length - 1;
  const hasEnd = data.marks.some((x, i) => x.kind === SONG_END && i !== index);
  // As in the chart: a part (with a letter on Intro, Verse, Pre-Chorus and Chorus) and a dynamic, or a dynamic on its own.
  const special = m.kind === UNNAMED || m.kind === SONG_END;
  const part = special ? m.kind : isDynamicKind(m.kind) ? "" : m.kind;
  const dynamic = isDynamicKind(m.kind) ? m.kind : m.dynamic;
  const onBeat = plan.parts[index]?.anchor !== null && plan.parts[index]?.anchor !== undefined;
  const from = plan.starts[index] ?? m.t;
  const update = (patch: Partial<PracticeMark>) => edit((d) => ({ ...d, marks: d.marks.map((x, i) => (i === index ? { ...x, ...patch } : x)) }));

  function setPart(value: string) {
    if (value === "") update({ kind: dynamic || "allin", variant: "", dynamic: "" });
    else if (value === UNNAMED || value === SONG_END) update({ kind: value, variant: "", dynamic: "" });
    else update({ kind: value, variant: isLetteredKind(value) ? m.variant : "", dynamic: isDynamicKind(m.kind) ? m.kind : m.dynamic });
  }
  function follow(t: number | null) {
    if (t !== null) onIndex(markIndexAt(t, m.kind));
  }

  return (
    <Dialog open onClose={onClose} title={labels[index] ?? "Mark"} description={<>Starts at {formatTime(from)} in the recording.</>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Select aria-label="Part" wrapperClassName="min-w-0 flex-1" className="h-11" value={part} onChange={(e) => setPart(e.target.value)}>
              <option value={UNNAMED}>Mark (no name)</option>
              {PART_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
              <option value="">Dynamics only</option>
              <option value={SONG_END} disabled={!isLast || hasEnd}>
                End of song
              </option>
            </Select>
            {isLetteredKind(part) && (
              <Select
                aria-label="Letter"
                title="Letter, like the A in Verse 2A"
                wrapperClassName="w-16 shrink-0"
                className="h-11 pr-7"
                chevronClassName="right-2"
                value={m.variant}
                onChange={(e) => update({ variant: e.target.value })}
              >
                <option value="">—</option>
                {SECTION_VARIANTS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </Select>
            )}
          </div>
          {!special && (
            <Select
              aria-label="Dynamic"
              className="h-11"
              value={dynamic}
              onChange={(e) => (part === "" ? update({ kind: e.target.value || "allin" }) : update({ dynamic: e.target.value }))}
            >
              {part !== "" && <option value="">No dynamics</option>}
              {DYNAMIC_GROUPS.map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {dynamicKinds(g.id).map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
          {m.kind === SONG_END ? (
            <p className="text-xs text-muted-foreground">The click stops here, and the part before loops up to here.</p>
          ) : isFreeKind(m.kind) ? (
            <p className="text-xs text-muted-foreground">A free part: no click until the next mark.</p>
          ) : (
            <label className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2.5">
              <span className="text-sm">
                <span className="block font-semibold">Click in this part</span>
                <span className="text-xs text-muted-foreground">Off to just listen here, like a free intro.</span>
              </span>
              <Switch checked={m.click} onCheckedChange={(v) => update({ click: v })} />
            </label>
          )}
          {/* The first part is counted in (it names it), as is any part jumped to: the 1 2 3 4 is the cue's as the song plays on. */}
          {!special && !isFreeKind(m.kind) && m.click && index > 0 && (
            <label className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2.5">
              <span className="text-sm">
                <span className="block font-semibold">1 2 3 4 before it</span>
                <span className="text-xs text-muted-foreground">
                  As the song plays on into it: its name two bars before, then <span className="whitespace-nowrap">1 2 3 4</span> in the bar
                  before. Off: only its name, and on a one-bar break the next part is counted in over the break. A tap on the mark or Play
                  from here counts it in as set in Settings.
                </span>
              </span>
              <Switch checked={m.count} onCheckedChange={(v) => update({ count: v })} />
            </label>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="tabular font-mono text-2xl font-bold">{formatTime(from)}</span>
            <Button variant="surface" size="sm" onClick={() => follow(practice().markToHere(index))}>
              <Crosshair /> To where it is
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="surface" onClick={() => follow(practice().stepMark(index, -1))}>
              <ChevronLeft /> {onBeat ? "A beat earlier" : "50 ms earlier"}
            </Button>
            <Button variant="surface" onClick={() => follow(practice().stepMark(index, 1))}>
              {onBeat ? "A beat later" : "50 ms later"} <ChevronRight />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">A mark is the first beat of its part: the click counts the part&apos;s bars from there.</p>
        </div>

        <div className="flex gap-2">
          {m.kind !== SONG_END && (
            <Button variant="surface" size="lg" className="flex-1" onClick={() => practice().playMark(index)}>
              <Play /> Play from here
            </Button>
          )}
          <Button
            variant="destructive"
            size="lg"
            className={cn(m.kind === SONG_END && "flex-1")}
            onClick={() => {
              edit((d) => ({ ...d, marks: d.marks.filter((_, i) => i !== index) }));
              onClose();
            }}
          >
            <Trash2 /> Delete
          </Button>
        </div>
        <Button size="lg" onClick={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

/** The song's chart as two lists compare: the same parts, letters, dynamics, bars and cues. */
function sameChart(a: readonly ChartSection[], b: readonly ChartSection[]) {
  // The first section's cue is the count-in, the same either way.
  const key = (s: ChartSection, i: number) =>
    `${s.kind}|${s.variant ?? ""}|${s.dynamic ?? ""}|${s.bars}|${i === 0 || s.count !== false}`;
  return a.length === b.length && a.every((s, i) => key(s, i) === key(b[i], i));
}

/** "Save as chart": the marks become the song's chart for the Play page, each part as many bars as are counted here. */
function ChartDialog({ track, data, plan, onClose }: { track: Track; data: PracticeData; plan: ClickPlan; onClose: () => void }) {
  const pending = useLibrary((s) => s.pending);
  const made = chartFromMarks(plan, data.marks, { sections: LIMITS.sectionsPerTrack, sectionBars: LIMITS.sectionBarsMax, totalBars: LIMITS.chartBarsMax });
  const now: readonly ChartSection[] = track.sections ?? [];
  const same = typeof made !== "string" && sameChart(made.sections, now);
  const layout = typeof made === "string" ? [] : layoutChart(made.sections);

  async function save() {
    if (typeof made === "string" || same) return;
    if (isPlayingTrack(track.id)) return toast.info(PLAYING_SONG_LOCKED);
    const notes = (track.notes ?? []).map((n) => ({ bar: n.bar, text: n.text }));
    const noteMode = track.noteMode === "manual" ? "manual" : "auto";
    if (await useLibrary.getState().saveTrackChart(track.id, { sections: made.sections, notes, noteMode })) onClose();
  }

  return (
    <Dialog open onClose={onClose} title="Save as the song's chart?" description="For the Play page: each part as many bars as the click counts in it here.">
      {typeof made === "string" ? (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm">{made}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <ol className="flex flex-col gap-1">
            {layout.map((s, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                <span className="min-w-0 font-semibold wrap-break-word">{s.label}</span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {i > 0 && s.count === false && <span className="line-through">1 2 3 4</span>}
                  {i > 0 && s.count === false && " · "}
                  {s.free ? "free" : `${s.bars} bar${s.bars === 1 ? "" : "s"}`}
                </span>
              </li>
            ))}
          </ol>
          <p className="font-mono text-xs text-muted-foreground">
            {chartBars(made.sections)} bars · {sigLabel(track.timeSignature, track.beatUnit)} · played at {formatBpm(track.bpm)} BPM on the Play page
          </p>
          {made.notes.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
              {made.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted-foreground">
            {same
              ? "The song's chart is this already."
              : now.length
                ? `It replaces the chart the song has now (${now.length} part${now.length === 1 ? "" : "s"}, ${chartBars(now)} bars). Bar notes stay on their bars.`
                : "The song has no chart yet. Bar notes can be added on its chart page afterwards."}
          </p>
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <Button variant="surface" size="lg" className="flex-1" onClick={onClose}>
          {typeof made === "string" || same ? "Close" : "Cancel"}
        </Button>
        {typeof made !== "string" && !same && (
          <Button size="lg" className="flex-1" disabled={pending} onClick={save}>
            {pending ? <LoaderCircle className="animate-spin" /> : "Save as chart"}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

function PartsPanel({ track, data, plan, labels }: { track: Track; data: PracticeData; plan: ClickPlan; labels: string[] }) {
  const loop = usePractice((s) => s.loop);
  const current = usePartAtPlayhead(partAt, plan.starts);
  const [editing, setEditing] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<"clear" | "refill" | null>(null);
  const [makingChart, setMakingChart] = useState(false);
  const tapMark = useTapAt((at) => practice().tapMark(at));
  const chart = hasChart(track);
  const hasBeats = plan.beats.length >= 2;
  const named = data.marks.some((m) => m.kind !== UNNAMED && m.kind !== SONG_END);

  function detail(i: number) {
    const m = data.marks[i];
    const p = plan.parts[i];
    if (m.kind === SONG_END) return "the click stops here";
    if (isFreeKind(m.kind)) return "free · no click";
    if (!p) return "";
    if (p.silent) return "no click";
    if (!p.beats) return hasBeats ? "no beat found here" : "";
    // A narrow row breaks the line between the two, never inside "4 bars" or "120 BPM".
    const bars = Math.floor(p.beats / plan.perBar);
    const rest = p.beats % plan.perBar;
    const count = [bars ? `${bars}\u00a0bar${bars === 1 ? "" : "s"}` : "", rest ? `${rest}\u00a0beat${rest === 1 ? "" : "s"}` : ""].filter(Boolean).join(" + ");
    return p.bpm !== null ? `${count} · ${formatBpm(p.bpm)}\u00a0BPM` : count;
  }
  /** A part that isn't whole bars: its mark (or the next one) is likely a beat off. */
  function offBar(i: number) {
    const p = plan.parts[i];
    const m = data.marks[i];
    const runsOut = i === data.marks.length - 1; // the last part, with no end of the song marked, runs on to wherever the beats stop
    // The band stops in it: its last bar is the last hit alone (a final "1"), and no count comes after it to put off.
    const lastBeat = plan.beats[plan.beats.length - 1];
    const songEnds = !!p && data.marks[i + 1]?.kind === SONG_END && lastBeat >= p.from && lastBeat < p.to;
    return !!p && !runsOut && !songEnds && !p.silent && m.kind !== SONG_END && p.beats > 0 && p.beats % plan.perBar !== 0;
  }
  const anyOffBar = data.marks.some((_, i) => offBar(i));

  return (
    <section className="panel flex flex-col gap-3 p-4" aria-labelledby="parts-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="parts-title" className="text-lg font-bold">
          Parts {data.marks.length > 0 && <span className="font-mono text-sm text-muted-foreground">({data.marks.length})</span>}
        </h2>
        <div className="flex flex-wrap gap-2">
          {/* The big button marks bar 1 of the chart until there are marks: this one marks a single part instead. */}
          {chart && !data.marks.length && hasBeats && (
            <Button variant="surface" size="sm" {...tapMark}>
              <Plus /> Mark here
            </Button>
          )}
          {chart && data.marks.length > 0 && hasBeats && (
            <Button variant="surface" size="sm" onClick={() => setConfirm("refill")}>
              Mark from chart
            </Button>
          )}
          {named && hasBeats && (
            <Button variant="surface" size="sm" onClick={() => setMakingChart(true)}>
              <NotebookPen /> Save as chart
            </Button>
          )}
          {data.marks.length > 0 && (
            <Button variant="ghost" size="sm" className="text-stop" onClick={() => setConfirm("clear")}>
              Clear
            </Button>
          )}
        </div>
      </div>

      {data.marks.length === 0 ? (
        <div className="rounded-lg bg-surface-2 px-4 py-4 text-sm text-muted-foreground">
          {chart ? (
            <p>
              Play the recording and tap <span className="font-semibold text-foreground">Bar 1 is here</span> on the first beat of the song. Every part of
              the chart is marked from there, counting the bars along the beat GRUV found, so a band that speeds up is followed.
            </p>
          ) : (
            <p>
              While the recording plays, tap <span className="font-semibold text-foreground">Mark a part here</span> as each part starts. The mark goes on
              the beat you meant; name it here afterwards. Or{" "}
              <Link href={`/setlists/${track.id}/chart`} className="font-semibold text-primary underline-offset-4 hover:underline">
                make a chart
              </Link>{" "}
              for the song, and its parts are marked for you from bar 1.
            </p>
          )}
        </div>
      ) : (
        <>
          <ol className="flex flex-col gap-1">
            {data.marks.map((m, i) => (
              <li key={`${m.t}-${m.kind}`} className={cn("flex items-center gap-1 rounded-lg pr-1", i === current ? "bg-primary-soft" : "bg-surface-2")}>
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2.5 text-left touch-manipulation"
                  aria-label={m.kind === SONG_END ? `Go to the end of the song, ${formatTime(plan.starts[i] ?? m.t)}` : `Play ${labels[i]}, from ${formatTime(plan.starts[i] ?? m.t)}`}
                  onClick={() => (m.kind === SONG_END ? practice().seek(plan.starts[i] ?? m.t) : practice().playMark(i))}
                >
                  <span className="tabular w-16 shrink-0 font-mono text-xs text-muted-foreground">{formatTime(plan.starts[i] ?? m.t)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block font-semibold leading-tight wrap-break-word", i === current && "text-primary")}>{labels[i]}</span>
                    <span className={cn("block font-mono text-xs", offBar(i) ? "text-warning" : "text-muted-foreground")}>{detail(i)}</span>
                  </span>
                </button>
                {m.kind !== SONG_END && (
                  <Button
                    variant={loop === i ? "active" : "ghost"}
                    size="icon"
                    className="shrink-0"
                    aria-label={`Loop ${labels[i]}`}
                    aria-pressed={loop === i}
                    onClick={() => practice().setLoop(loop === i ? null : i)}
                  >
                    <Repeat />
                  </Button>
                )}
                <Button variant="ghost" size="icon" className="shrink-0" aria-label={`Edit ${labels[i]}`} onClick={() => setEditing(i)}>
                  <Pencil />
                </Button>
              </li>
            ))}
          </ol>
          {anyOffBar && (
            <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-warning">
              A part in yellow isn&apos;t whole bars, so the count goes back to 1 too soon or too late there. Its mark, or the next one, is
              likely a beat off: open it and move it a beat, or, while it plays, tap This is 1 on a first beat in that part.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Tap a part to play it after a count-in, or loop it. Each mark is the first beat of its part: if one is a beat off, move it a beat in its
            edit.
          </p>
        </>
      )}

      {makingChart && <ChartDialog track={track} data={data} plan={plan} onClose={() => setMakingChart(false)} />}
      {editing !== null && (
        <MarkDialog data={data} plan={plan} labels={labels} index={editing} onIndex={(i) => setEditing(i >= 0 ? i : null)} onClose={() => setEditing(null)} />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "clear" ? "Clear all marks?" : "Mark the parts from the chart?"}
        description={
          confirm === "clear"
            ? "Every mark of this song's recording is removed."
            : `The marks are placed again from the chart, from the first mark (${plan.starts[0] !== undefined ? formatTime(plan.starts[0]) : ""}), counting bars along the beat. Marks you moved by hand are replaced.`
        }
        confirmLabel={confirm === "clear" ? "Clear" : "Mark from chart"}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === "clear") edit((d) => ({ ...d, marks: [] }));
          else practice().markFromChart();
          setConfirm(null);
        }}
      />
    </section>
  );
}

function MixPanel() {
  const volume = usePractice((s) => s.volume);
  const spoken = usePractice((s) => s.spoken);
  const muted = usePlayer((s) => s.muted);
  const clickVolume = usePlayer((s) => s.volume);
  const countInBars = useSettings((s) => s.countInBars);
  return (
    <section className="panel grid gap-4 p-4 sm:grid-cols-2" aria-label="Sound">
      <div>
        <div className="eyebrow mb-2 flex justify-between">
          <label htmlFor="practice-volume">Recording</label>
          <span>{Math.round(volume * 100)}%</span>
        </div>
        <div className="flex h-12 items-center rounded-md bg-surface-2 px-4">
          <Slider id="practice-volume" min={0} max={1} step={0.01} value={volume} onValueChange={(v) => practice().setVolume(v)} />
        </div>
      </div>
      <div>
        <div className="eyebrow mb-2 flex items-center justify-between">
          <label htmlFor="practice-click">Click</label>
          <span>{muted ? "off" : `${Math.round(clickVolume * 100)}%`}</span>
        </div>
        <div className="flex h-12 items-center gap-3 rounded-md bg-surface-2 px-4">
          <Switch id="practice-click" aria-label="Click on" checked={!muted} onCheckedChange={() => usePlayer.getState().toggleMute()} />
          <Slider aria-label="Click volume" min={0} max={1} step={0.01} value={clickVolume} disabled={muted} onValueChange={(v) => usePlayer.getState().setVolume(v)} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-lg bg-surface-2 px-3 py-2.5 sm:col-span-2">
        <label htmlFor="practice-spoken" className="text-sm">
          <span className="block font-semibold">Spoken cues</span>
          <span className="text-xs text-muted-foreground">
            Says each part&apos;s name and dynamic, then counts in, before it: after a jump, in {countInBars} bar{countInBars === 1 ? "" : "s"} (set in
            Settings), and as the song plays on into it, in two bars (only the name where its mark has 1 2 3 4 off).
          </span>
        </label>
        <Switch id="practice-spoken" checked={spoken} onCheckedChange={(v) => practice().setSpoken(v)} />
      </div>
    </section>
  );
}

function Content() {
  const setlists = useLibrary((s) => s.setlists);
  const trackId = usePractice((s) => s.trackId);
  const draft = usePractice((s) => s.draft);
  const status = usePractice((s) => s.status);
  const spoken = usePractice((s) => s.spoken);
  const loop = usePractice((s) => s.loop);
  const plan = usePractice((s) => s.plan);
  const countInBars = useSettings((s) => s.countInBars);
  const track = useMemo(() => setlists.flatMap((s) => s.tracks).find((t) => t.id === trackId) ?? null, [setlists, trackId]);
  const data = useMemo(() => practiceDataOf(track, draft), [track, draft]);
  const labels = useMemo(() => labelMarks(data.marks).map((l) => l.label), [data.marks]);
  const songs = setlists.reduce((n, s) => n + s.tracks.length, 0);

  // Pick up the song from last time; on the way out, stop and save.
  useEffect(() => {
    void Promise.resolve(usePractice.persist.rehydrate()).then(() => practice().enter());
    return () => practice().leave();
  }, []);

  // The player follows the song as it is now: its marks and click fixes, its tempo and meter, the count-in, the loop.
  useEffect(() => practice().sync(), [track, data, spoken, loop, countInBars, status]);

  // Space plays and pauses the recording here (elsewhere it starts and stops the metronome).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName) || el.isContentEditable || el.getAttribute("role") === "switch" || el.closest("dialog[open]"))) return;
      e.preventDefault();
      practice().toggle();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  if (songs === 0) {
    return <div className="panel p-6 text-sm text-muted-foreground">Your songs show up here once you add them to a setlist.</div>;
  }
  return (
    <>
      <SongPicker track={track} />
      {track ? (
        <>
          <RecordingCard track={track} data={data} />
          {status === "ready" && plan && (
            <>
              <PlayerPanel track={track} data={data} plan={plan} labels={labels} />
              <ClickPanel track={track} data={data} plan={plan} />
              <PartsPanel track={track} data={data} plan={plan} labels={labels} />
              <MixPanel />
            </>
          )}
        </>
      ) : (
        <div className="panel p-6 text-sm text-muted-foreground">Pick a song, then add its recording from this device.</div>
      )}
    </>
  );
}

export function PracticeView() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-5 md:px-8 md:py-8">
      <PageHeader
        eyebrow="Learn a song"
        title="Practice"
        description="Play along with a song's recording: the click follows its beat, and you can jump to a part or loop it."
      />
      <LibraryGate>
        <Content />
      </LibraryGate>
    </div>
  );
}
