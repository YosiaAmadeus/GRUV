"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Crosshair, Magnet, Pause, Play, Plus, RotateCcw, Undo2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/app/PageBits";
import { Button } from "@/components/ui/Button";
import { CALIBRATION } from "@/lib/beats";
import { cn } from "@/lib/cn";
import {
  MIN_CLICK_GAP,
  addClick,
  evenClicks,
  formatTime,
  isFixed,
  moveClicks,
  moveClicksHalf,
  nearestBeat,
  removeClick,
  resetAllClicks,
  resetClicks,
  restoreClick,
  type ClickPlan,
  type PlanClick,
  type PracticeData,
} from "@/lib/practice";
import { practiceDataOf, practiceEnvelope, practiceHits, practiceTrack, usePractice } from "@/lib/store/practice";
import { toast } from "@/lib/store/toast";
import { usePracticePosition } from "@/lib/usePracticePosition";

const practice = usePractice.getState;

/** Bars shown at a time. */
const BARS = 2;
/** The strip's height (CSS px), and the band at its top where the beats' numbers go. */
const HEIGHT = 136;
const LABELS = 22;
/** How near its line (CSS px) a tap picks a click, and how near a hit of the band a dragged click goes onto it. */
const PICK_PX = 18;
const SNAP_PX = 8;
/** The bars played over and over start this much before their first beat (seconds), so its hit isn't cut. */
const PRE_ROLL = 0.12;
/** Undos kept. */
const UNDOS = 30;

/** The song's practice data as it is right now (just after a change, too). */
function dataNow(): PracticeData {
  return practiceDataOf(practiceTrack(practice().trackId), practice().draft);
}

/** What an undo checks is still as it left it: the fixes, and what they move along. */
const undoKey = (d: PracticeData) => JSON.stringify([d.pins, d.marks, d.one, d.shift, d.tempo, d.offbeat]);
/** The clicks added and taken out: while these stay the same, each click keeps its place in the count. */
const addsAndGaps = (d: PracticeData) => JSON.stringify(d.pins.filter((p) => p.at === null || p.to === null));

/** "+20 ms", "−10 ms". */
function signedMs(seconds: number) {
  const ms = Math.round(seconds * 1000);
  return `${ms > 0 ? "+" : ms < 0 ? "−" : ""}${Math.abs(ms)} ms`;
}

/** The first index of `values` (in order) at or after `t`. */
function lowerBound(values: readonly number[], t: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The click on the beat at `t` (not one between beats), or null where the click doesn't play. */
function clickAt(clicks: readonly PlanClick[], t: number): PlanClick | null {
  let lo = 0;
  let hi = clicks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (clicks[mid].t < t - 1e-6) lo = mid + 1;
    else hi = mid;
  }
  const c = clicks[lo];
  return c && c.sub === 0 && Math.abs(c.t - t) < 1e-6 ? c : null;
}

/** How far apart the beats come around beat i (the middle gap of up to four on each side). */
function paceAt(beats: readonly number[], i: number): number {
  const gaps: number[] = [];
  for (let k = Math.max(1, i - 4); k <= Math.min(beats.length - 1, i + 4); k++) gaps.push(beats[k] - beats[k - 1]);
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[gaps.length >> 1] : 0.5;
}

interface View {
  /** The first beat shown. */
  first: number;
  /** Where the bars shown start and end (seconds). */
  from: number;
  to: number;
  /** The stretch of the recording across the strip: the bars, and a little on each side. */
  start: number;
  end: number;
}

/** The bars shown from the beat nearest `at`: BARS bars along the beats (past the last one, on at the pace it ended at). */
function viewAt(plan: ClickPlan, at: number): View {
  const { beats } = plan;
  const n = beats.length;
  const first = Math.max(0, nearestBeat(beats, at));
  const last = first + BARS * plan.perBar * plan.step;
  const from = beats[first] ?? at;
  const to = last < n ? beats[last] : beats[n - 1] + (last - (n - 1)) * paceAt(beats, n - 1);
  const pad = 0.4 * paceAt(beats, first);
  return { first, from, to, start: from - pad, end: to + pad };
}

/** Where to show the bars from, for a time: the "1" the click plays at or before it (within a bar), else its beat. */
function barStart(plan: ClickPlan, t: number): number {
  const i = nearestBeat(plan.beats, t);
  if (i < 0) return t;
  const bar = paceAt(plan.beats, i) * plan.perBar * plan.step;
  let line: number | null = null;
  for (const c of plan.clicks) {
    if (c.t > t + 0.05) break;
    if (c.sub === 0 && c.tier === 1) line = c.t;
  }
  return line !== null && t - line < bar ? line : plan.beats[i];
}

/** The bars shown, a bar earlier (-1) or later (1). */
function stepView(plan: ClickPlan, view: View, by: 1 | -1): number {
  const i = Math.min(plan.beats.length - 1, Math.max(0, view.first + by * plan.perBar * plan.step));
  return plan.beats[i];
}

/** The bars shown, played over and over. */
const loopOf = (view: View) => ({ from: view.from - PRE_ROLL, to: view.to - PRE_ROLL });

/** Where the recording is, across the strip. While it plays on (nothing picked), the strip turns to the next bars with it. */
function Playhead({ view, width, follow, onLeave }: { view: View; width: number; follow: boolean; onLeave: (t: number) => void }) {
  const pos = usePracticePosition();
  const playing = usePractice((s) => s.playing);
  const leave = playing && follow && (pos >= view.to || pos < view.start);
  useEffect(() => {
    if (leave) onLeave(pos);
  }, [leave, pos, onLeave]);
  if (!width || pos < view.start || pos > view.end) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
      style={{ left: ((pos - view.start) / (view.end - view.start)) * width }}
    />
  );
}

/**
 * Fixing the click by hand, a few bars at a time: the clicks as lines (numbered by beat) over the band's hits (where new
 * sounds start in the recording). A click picked, or a run of them, moves by 10 ms or half a beat, is dragged or put onto
 * the hit near it, evened out, taken out, or one is added; only those change. The bars can be played over and over.
 */
export function ClickFixer({ data, plan, unit, onClose }: { data: PracticeData; plan: ClickPlan; unit: 4 | 8; onClose: () => void }) {
  const playing = usePractice((s) => s.playing);
  const stretch = usePractice((s) => s.stretch);
  const { beats } = plan;
  const [at, setAt] = useState(() => barStart(plan, practice().position()));
  const view = viewAt(plan, at);
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const [ghost, setGhost] = useState<number | null>(null);
  const [runMode, setRunMode] = useState(false);
  const [runFrom, setRunFrom] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ a: number; b: number; dt: number } | null>(null);
  const [undo, setUndo] = useState<{ before: PracticeData; after: PracticeData }[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; x: number; i: number; ghost: number | null; a: number; b: number; moved: boolean; dt: number } | null>(null);

  // What is picked, while it is there (a change elsewhere can take beats away).
  const pick = sel && sel.b < beats.length ? sel : null;
  const gone = ghost !== null ? (plan.fixes.removed.find((r) => r.pin === ghost) ?? null) : null;
  const looping = playing && stretch !== null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Closed: the bars stop going round (the recording plays on).
  useEffect(
    () => () => {
      if (practice().stretch) practice().loopStretch(null);
    },
    [],
  );

  const span = view.end - view.start;
  const xOf = (t: number) => ((t - view.start) / span) * width;
  const firstShown = lowerBound(beats, view.start);
  const lastShown = lowerBound(beats, view.end) - 1;
  const { typical, hits } = practiceHits(view.start, view.end);

  /** Show the bars from `t` on (and go round those, when the bars shown are going round). */
  function go(t: number) {
    setAt(t);
    if (looping) practice().loopStretch(loopOf(viewAt(plan, t)));
  }
  const follow = !pick && !gone && !drag && !looping;
  const onLeave = useCallback((pos: number) => setAt(barStart(plan, pos)), [plan]);

  /** Make a change, so it can be undone. */
  function record(perform: () => boolean): boolean {
    const before = dataNow();
    if (!perform()) return false;
    const after = dataNow();
    if (undoKey(after) !== undoKey(before)) setUndo((u) => [...u.slice(1 - UNDOS), { before, after }]);
    return true;
  }
  const fix = (change: (plan: ClickPlan, data: PracticeData) => PracticeData | string) => record(() => practice().fixClicks(change));

  function undoLast() {
    const last = undo[undo.length - 1];
    if (!last) return;
    if (undoKey(dataNow()) !== undoKey(last.after)) {
      setUndo([]);
      toast.info("The click was changed elsewhere since, so this can't be undone here.");
      return;
    }
    practice().edit(() => last.before);
    setUndo(undo.slice(0, -1));
    // Undoing a move leaves the same clicks picked; undoing an added or taken out click counts the clicks after it anew.
    if (addsAndGaps(last.before) !== addsAndGaps(last.after)) setSel(null);
    setGhost(null);
  }

  function tap(i: number, g: number | null) {
    if (g !== null) {
      setGhost(g);
      setSel(null);
      setRunFrom(null);
      return;
    }
    setGhost(null);
    if (i < 0) {
      if (!runMode) setSel(null);
      return;
    }
    if (!runMode) setSel({ a: i, b: i });
    else if (runFrom === null) {
      setRunFrom(i);
      setSel({ a: i, b: i });
    } else {
      setSel({ a: Math.min(runFrom, i), b: Math.max(runFrom, i) });
      setRunFrom(null);
    }
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let i = -1;
    let g: number | null = null;
    let best = PICK_PX;
    for (let k = firstShown; k <= lastShown; k++) {
      const d = Math.abs(xOf(beats[k]) - px);
      if (d < best) [best, i] = [d, k];
    }
    for (const r of plan.fixes.removed) {
      const d = Math.abs(xOf(r.t) - px);
      if (d < best) [best, i, g] = [d, -1, r.pin];
    }
    // A click of the run picked drags the whole run.
    const inRun = !!pick && i >= pick.a && i <= pick.b;
    press.current = { id: e.pointerId, x: px, i, ghost: g, a: inRun ? pick!.a : i, b: inRun ? pick!.b : i, moved: false, dt: 0 };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId || p.i < 0 || !width) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    if (!p.moved) {
      if (Math.abs(px - p.x) < 6) return;
      p.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setGhost(null);
      if (!(pick && p.i >= pick.a && p.i <= pick.b)) {
        setSel({ a: p.i, b: p.i });
        setRunFrom(null);
      }
    }
    let dt = ((px - p.x) / width) * span;
    // One click goes onto a hit of the band near where it is dragged (with the Timing shift, as the beats found have it).
    if (p.a === p.b) {
      const want = beats[p.a] + dt;
      let snap: number | null = null;
      for (const h of hits) {
        const t = h.t + data.shift;
        if (Math.abs(xOf(t) - xOf(want)) <= SNAP_PX && (snap === null || Math.abs(t - want) < Math.abs(snap - want))) snap = t;
      }
      if (snap !== null) dt = snap - beats[p.a];
    }
    // Never past the clicks next to it, nor before the recording starts (a ms short, as the time saved is rounded to one).
    const room = MIN_CLICK_GAP + 0.001;
    const lo = Math.max(-beats[p.a], p.a > 0 ? beats[p.a - 1] + room - beats[p.a] : -Infinity);
    const hi = p.b + 1 < beats.length ? beats[p.b + 1] - room - beats[p.b] : Infinity;
    p.dt = Math.min(hi, Math.max(lo, dt));
    setDrag({ a: p.a, b: p.b, dt: p.dt });
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    if (!p.moved) return tap(p.i, p.ghost);
    setDrag(null);
    if (Math.abs(p.dt) >= 0.0005) fix((pl, d) => moveClicks(pl, d, p.a, p.b, p.dt));
  }

  function onPointerCancel() {
    press.current = null;
    setDrag(null);
  }

  /** Arrow keys pick the click before or after; with Shift, they make the run longer. */
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || !beats.length) return;
    e.preventDefault();
    const by = e.key === "ArrowLeft" ? -1 : 1;
    const n = beats.length;
    let next: { a: number; b: number };
    if (!pick) {
      const i = Math.min(n - 1, Math.max(0, firstShown));
      next = { a: i, b: i };
    } else if (e.shiftKey) next = by < 0 ? { a: Math.max(0, pick.a - 1), b: pick.b } : { a: pick.a, b: Math.min(n - 1, pick.b + 1) };
    else {
      const i = Math.min(n - 1, Math.max(0, (by < 0 ? pick.a : pick.b) + by));
      next = { a: i, b: i };
    }
    setSel(next);
    setGhost(null);
    setRunFrom(null);
    const t = beats[by < 0 ? next.a : next.b];
    if (t < view.from - 1e-6 || t >= view.to - 1e-6) go(barStart(plan, t));
  }

  function toggleLoop() {
    if (looping) {
      practice().pause();
      practice().loopStretch(null);
    } else practice().loopStretch(loopOf(view));
  }

  // The band's hits under the clicks: how strongly new sound starts, from the bottom up (a typical beat's at 40%).
  const env = practiceEnvelope();
  let shape = "";
  if (env && width) {
    const frame = (t: number) => (t - CALIBRATION - env.start) * env.fps;
    const f0 = Math.max(0, Math.floor(frame(view.start)));
    const f1 = Math.min(env.all.length - 1, Math.ceil(frame(view.end)));
    const base = HEIGHT;
    const room = HEIGHT - LABELS - 8;
    const scale = typical > 0 ? 0.4 / typical : 0.1;
    const xAt = (f: number) => xOf(env.start + f / env.fps + CALIBRATION).toFixed(1);
    const points = [`M${xAt(f0)},${base}`];
    for (let f = f0; f <= f1; f++) points.push(`L${xAt(f)},${(base - Math.min(1, env.all[f] * scale) * room).toFixed(1)}`);
    points.push(`L${xAt(f1)},${base}Z`);
    shape = points.join("");
  }

  const one = !!pick && pick.a === pick.b;
  const count = pick ? pick.b - pick.a + 1 : 0;
  const pickedFixed =
    !!pick &&
    (Array.from({ length: count }, (_, k) => pick.a + k).some((i) => isFixed(plan, i)) ||
      plan.fixes.removed.some((r) => r.t >= beats[pick.a] - 0.001 && r.t <= beats[pick.b] + 0.001));
  const label = (c: PlanClick) => (unit === 8 ? c.slot : c.beat) + 1;

  let info: string;
  if (gone) info = `A click taken out, at ${formatTime(gone.t)}.`;
  else if (!pick) info = runMode ? "Tap the first click of the run." : "Tap a click to pick it.";
  else if (runMode && runFrom !== null) info = `From ${formatTime(beats[runFrom] ?? 0)}: now tap the last click of the run.`;
  else if (one) {
    const c = clickAt(plan.clicks, beats[pick.a]);
    const origin = plan.fixes.origin[pick.a];
    const what = c ? `Beat ${label(c)} of bar ${c.bar}` : "No click plays here";
    const fixed = origin === null ? " · added by hand" : isFixed(plan, pick.a) ? ` · moved ${signedMs(beats[pick.a] - origin)}` : "";
    info = `${what} · ${formatTime(beats[pick.a])}${fixed}`;
  } else {
    const fixed = Array.from({ length: count }, (_, k) => pick.a + k).filter((i) => isFixed(plan, i)).length;
    info = `${count} clicks · ${formatTime(beats[pick.a])} to ${formatTime(beats[pick.b])}${fixed ? ` · ${fixed} fixed` : ""}`;
  }

  // What is drawn, left to right: where GRUV had a moved click, the clicks taken out, the clicks and those past the band's last hit.
  const shownAt = (i: number) => (drag && i >= drag.a && i <= drag.b ? beats[i] + drag.dt : beats[i]);
  const lines: { key: string; x: number; text: string; kind: "beat" | "one" | "silent" | "picked" | "fixed" | "origin" | "removed" | "tail" }[] = [];
  const shown = (t: number) => t >= view.start && t <= view.end;
  for (let i = firstShown; i <= lastShown; i++) {
    const origin = plan.fixes.origin[i];
    if (isFixed(plan, i) && origin !== null && shown(origin)) lines.push({ key: `o${i}`, x: xOf(origin), text: "", kind: "origin" });
  }
  for (const r of plan.fixes.removed) {
    if (shown(r.t)) lines.push({ key: `r${r.pin}`, x: xOf(r.t), text: "×", kind: r.pin === ghost ? "picked" : "removed" });
  }
  const lastBeat = beats[beats.length - 1] ?? Infinity;
  for (const c of plan.clicks) {
    if (c.sub === 0 && c.t > lastBeat + 1e-6 && shown(c.t)) lines.push({ key: `t${c.t}`, x: xOf(c.t), text: String(label(c)), kind: "tail" });
  }
  for (let i = firstShown; i <= lastShown; i++) {
    const c = clickAt(plan.clicks, beats[i]);
    const picked = !!pick && i >= pick.a && i <= pick.b;
    const kind = picked ? "picked" : isFixed(plan, i) ? "fixed" : !c ? "silent" : c.tier === 1 ? "one" : "beat";
    lines.push({ key: `b${i}`, x: xOf(shownAt(i)), text: plan.fixes.origin[i] === null && !c ? "+" : c ? String(label(c)) : "", kind });
  }
  const stroke = {
    beat: "stroke-foreground/45",
    one: "stroke-foreground/80",
    silent: "stroke-foreground/25",
    picked: "stroke-primary",
    fixed: "stroke-warning",
    origin: "stroke-warning/50",
    removed: "stroke-stop/70",
    tail: "stroke-foreground/30",
  } as const;
  const fill = {
    beat: "fill-muted-foreground",
    one: "fill-foreground",
    silent: "fill-muted-foreground",
    picked: "fill-primary-foreground",
    fixed: "fill-warning",
    origin: "fill-transparent",
    removed: "fill-stop",
    tail: "fill-muted-foreground/60",
  } as const;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <div className="flex items-center gap-1.5">
        <Button variant="surface" size="icon" className="shrink-0" aria-label="A bar earlier" onClick={() => go(stepView(plan, view, -1))}>
          <ChevronLeft />
        </Button>
        <Button variant={looping ? "active" : "surface"} className="min-w-0 flex-1" aria-pressed={looping} onClick={toggleLoop}>
          {looping ? <Pause /> : <Play />}
          <span className="truncate">
            {looping ? (
              "Stop"
            ) : (
              <>
                Play<span className="max-[399px]:hidden"> these</span> bars
              </>
            )}
          </span>
        </Button>
        <Button variant="surface" size="icon" className="shrink-0" aria-label="A bar later" onClick={() => go(stepView(plan, view, 1))}>
          <ChevronRight />
        </Button>
        <Button
          variant="surface"
          size="icon"
          className="shrink-0"
          aria-label="To where the recording is"
          title="To where the recording is"
          onClick={() => go(barStart(plan, practice().position()))}
        >
          <Crosshair />
        </Button>
      </div>

      <div>
        <div
          ref={box}
          tabIndex={0}
          role="group"
          aria-label="The clicks over the band's hits. Arrow keys pick a click; with Shift, a run."
          className={cn(
            "relative w-full cursor-pointer touch-pan-y select-none overflow-hidden rounded-md bg-surface-2",
            "outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
          style={{ height: HEIGHT }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onKeyDown={onKeyDown}
        >
          {width > 0 && (
            <svg width={width} height={HEIGHT} className="block" aria-hidden>
              {shape && <path d={shape} className="fill-muted-foreground/35" />}
              {lines.map((l) => (
                <g key={l.key}>
                  <line
                    x1={l.x}
                    x2={l.x}
                    y1={LABELS}
                    y2={HEIGHT}
                    strokeWidth={l.kind === "picked" ? 3 : l.kind === "one" || l.kind === "fixed" ? 2 : 1.5}
                    strokeDasharray={l.kind === "origin" || l.kind === "removed" || l.kind === "tail" || l.kind === "silent" ? "4 4" : undefined}
                    className={stroke[l.kind]}
                  />
                  {l.kind === "picked" && l.text && <rect x={l.x - 10} y={2} width={20} height={18} rx={9} className="fill-primary" />}
                  {l.text && (
                    <text x={l.x} y={15} textAnchor="middle" className={cn("font-mono text-[11px] font-bold", fill[l.kind])}>
                      {l.text}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          )}
          <Playhead view={view} width={width} follow={follow} onLeave={onLeave} />
        </div>
        <div className="tabular mt-1 flex justify-between font-mono text-xs text-muted-foreground">
          <span>{formatTime(view.from)}</span>
          <span>{formatTime(view.to)}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="What a tap picks">
          {[false, true].map((run) => (
            <Button
              key={String(run)}
              variant={runMode === run ? "active" : "ghost"}
              size="sm"
              aria-pressed={runMode === run}
              onClick={() => {
                setRunMode(run);
                setRunFrom(null);
              }}
            >
              {run ? "A run" : "One click"}
            </Button>
          ))}
        </div>
        <p className="min-w-0 flex-1 text-sm" aria-live="polite">
          {info}
        </p>
      </div>

      {pick && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                ["−½ beat", "half a beat earlier", () => fix((p, d) => moveClicksHalf(p, d, pick.a, pick.b, -1))],
                ["−10 ms", "10 ms earlier", () => fix((p, d) => moveClicks(p, d, pick.a, pick.b, -0.01))],
                ["+10 ms", "10 ms later", () => fix((p, d) => moveClicks(p, d, pick.a, pick.b, 0.01))],
                ["+½ beat", "half a beat later", () => fix((p, d) => moveClicksHalf(p, d, pick.a, pick.b, 1))],
              ] as const
            ).map(([text, said, act]) => (
              <Button
                key={text}
                variant="surface"
                size="sm"
                className="px-1 font-mono"
                aria-label={`${one ? "This click" : "These clicks"} ${said}`}
                onClick={act}
              >
                {text}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="surface" size="sm" onClick={() => record(() => practice().clicksToHits(pick.a, pick.b))}>
              <Magnet /> {one ? "Onto the hit" : "Onto the hits"}
            </Button>
            {count >= 3 && (
              <Button variant="surface" size="sm" onClick={() => fix((p, d) => evenClicks(p, d, pick.a, pick.b))}>
                Even out
              </Button>
            )}
            {one && (
              <Button variant="surface" size="sm" onClick={() => fix((p, d) => removeClick(p, d, pick.a)) && setSel(null)}>
                <X /> Take out
              </Button>
            )}
            {one && pick.a + 1 < beats.length && (
              <Button variant="surface" size="sm" onClick={() => fix((p, d) => addClick(p, d, pick.a)) && setSel({ a: pick.a + 1, b: pick.a + 1 })}>
                <Plus /> Add one after
              </Button>
            )}
            {pickedFixed && (
              <Button variant="surface" size="sm" onClick={() => fix((p, d) => resetClicks(p, d, pick.a, pick.b)) && setSel(null)}>
                <RotateCcw /> As GRUV found {one ? "it" : "them"}
              </Button>
            )}
          </div>
        </div>
      )}
      {gone && (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="surface" size="sm" onClick={() => fix((p, d) => restoreClick(p, d, gone.pin)) && setGhost(null)}>
            <RotateCcw /> Put it back
          </Button>
        </div>
      )}
      {!pick && !gone && (
        <p className="text-xs text-muted-foreground">
          The lines are the clicks, numbered by beat; the shapes under them are the band&apos;s hits. Pick a click that&apos;s off the band and
          move it onto its hit (drag it, or use the buttons). Only the clicks you pick change. For several in a row, pick A run: tap its first
          and last click.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" disabled={!undo.length} onClick={undoLast}>
          <Undo2 /> Undo
        </Button>
        {data.pins.length > 0 && (
          <Button variant="ghost" size="sm" className="text-stop" onClick={() => setConfirmReset(true)}>
            Put all back
          </Button>
        )}
        <Button variant="surface" size="sm" className="ml-auto" onClick={onClose}>
          Done
        </Button>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Put every click back?"
        description={`Every click you fixed goes back where GRUV found it (${data.pins.length} fix${data.pins.length === 1 ? "" : "es"}).`}
        confirmLabel="Put all back"
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          if (fix((p, d) => resetAllClicks(p, d))) {
            setSel(null);
            setGhost(null);
          }
        }}
      />
    </div>
  );
}
