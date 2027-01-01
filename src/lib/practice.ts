// Practice: playing along with a recording of a song. The recording stays on the device that added it (recordings.ts),
// and so does where its beats are (beats.ts finds them there). What is saved with the song is how the click goes with
// those beats (the fixes: double or half speed, where a "1" is, a shift, clicks fixed one by one, or a steady tempo
// instead) and where each part starts in the recording (a mark). Times are seconds into the recording. Safe to import on
// client and server.

import { cueSay, isDynamicKind, isFreeKind, isLetteredKind, isSectionKind, isSectionVariant, layoutChart, type ChartSection, type CueSay } from "./chart";
import { beatClickOffsets, isValidBpm, type MeterInfo } from "./music";

/** A mark that isn't named yet: tapped while listening, to be named afterwards. Practice only, never said. */
export const UNNAMED = "mark";
/** Where the song is over in the recording: the click stops there, and the last part loops up to it. Practice only. */
export const SONG_END = "songend";

export interface PracticeMark {
  /** Seconds into the recording, to the millisecond: the beat the part starts on (the "1" of its first bar). */
  t: number;
  /** A section kind from chart.ts, UNNAMED or SONG_END. */
  kind: string;
  /** "" or the letter of a numbered part (Verse 2A). */
  variant: string;
  /** "" or the dynamic that goes with a part. */
  dynamic: string;
  /** The click plays in this part. Off for a part to only listen to (a free intro). A free part (Worship) has none anyway. */
  click: boolean;
  /**
   * Whether the cue into this part, as the recording plays on into it, counts the bar before it ("Chorus 1", then "1 2 3
   * 4"). Off: only its name is said. A jump to the part is counted in either way (the count-in of Settings).
   */
  count: boolean;
}

/**
 * A click fixed by hand: where GRUV put it (`at`) and where it goes instead (`to`), in seconds into the recording as the
 * click is heard (with the Timing shift in). `at` null: a click added by hand. `to` null: a click taken out.
 */
export interface ClickPin {
  at: number | null;
  to: number | null;
}

/** The beats found, at the speed found (1), at double (2: they were found at half the song's speed) or at half (0.5). */
export type TempoScale = 1 | 2 | 0.5;

export type PracticeTempo =
  /**
   * The beats found in the recording: they follow a band that speeds up or drags. `findAt` is the BPM they are looked for
   * at instead of the song's, kept when the song's BPM was set from the click at double or half speed: the song's BPM
   * picks half or double the tempo found, and the beats have to stay the ones that were found.
   */
  | { kind: "found"; scale: TempoScale; findAt?: number }
  /** A steady tempo, for a recording whose beat can't be found (no drums, a free song). */
  | { kind: "steady"; bpm: number };

export interface PracticeData {
  tempo: PracticeTempo;
  /**
   * Where a "1" is (seconds) when it was set by hand; null = the one guessed from the recording. Counts the bars before the
   * first mark. Before the first beat found (a quiet intro), the beats go back to it (see clickBeats).
   */
  one: number | null;
  /** Seconds the whole click is moved by (+ later, − earlier), when the beats found sit a little off the band. */
  shift: number;
  /** The click goes halfway between the beats found: they were found on the "and" (as strong as the beat in some songs). */
  offbeat: boolean;
  /** In order of time. */
  marks: PracticeMark[];
  /**
   * Clicks fixed one by one (moved onto the band, taken out, added), in order of time: only those change, the rest stay
   * where the beats were found. They go with the beats found, not a steady tempo, and only where the click goes as it did
   * when they were made: at another speed or with Half a beat the clicks are elsewhere, and the fixes wait.
   */
  pins: ClickPin[];
  /** The recording the marks were set on, so another recording of the song can be told apart. */
  file: { name: string; duration: number } | null;
}

export const EMPTY_PRACTICE: PracticeData = {
  tempo: { kind: "found", scale: 1 },
  one: null,
  shift: 0,
  offbeat: false,
  marks: [],
  pins: [],
  file: null,
};

export const PRACTICE_LIMITS = { marks: 60, pins: 500, maxSeconds: 60 * 60, fileName: 120, shift: 0.2 } as const;

/** Rounded to the millisecond, which is as close as a mark can be set. */
export const roundTime = (t: number) => Math.round(t * 1000) / 1000;

/**
 * A mark as it is kept: a letter only on a part that takes one (Intro, Verse, Pre-Chorus, Chorus), a dynamic only with a
 * part (not on a dynamic, a plain mark or the end), and how its cue goes only on a named part (the others have no cue).
 */
export function normalizeMark(m: PracticeMark): PracticeMark {
  const named = m.kind !== UNNAMED && m.kind !== SONG_END;
  return {
    t: roundTime(m.t),
    kind: m.kind,
    variant: named && isLetteredKind(m.kind) ? m.variant : "",
    dynamic: named && !isDynamicKind(m.kind) ? m.dynamic : "",
    click: m.kind === SONG_END ? true : m.click !== false,
    count: named ? m.count !== false : true,
  };
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const isTime = (t: unknown): t is number => typeof t === "number" && Number.isFinite(t) && t >= 0 && t <= PRACTICE_LIMITS.maxSeconds;

function parseTempo(raw: unknown): PracticeTempo | null {
  if (raw == null) return { kind: "found", scale: 1 };
  if (typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  if (t.kind === "found") {
    const scale = t.scale ?? 1;
    if (!(scale === 1 || scale === 2 || scale === 0.5)) return null;
    if (t.findAt == null) return { kind: "found", scale };
    return isValidBpm(t.findAt) ? { kind: "found", scale, findAt: t.findAt } : null;
  }
  if (t.kind === "steady") return isValidBpm(t.bpm) ? { kind: "steady", bpm: t.bpm } : null;
  return null;
}

/** Where a click fix is in the recording: where GRUV put its click, or where one added by hand is. For their order. */
const pinOrder = (p: ClickPin) => p.at ?? p.to ?? 0;

/** The click fixes of saved data, in order; the same click fixed twice is kept once. A reason when they can't be read. */
function parsePins(raw: unknown): ClickPin[] | string {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return "Invalid click fixes.";
  if (raw.length > PRACTICE_LIMITS.pins) return `Up to ${PRACTICE_LIMITS.pins} clicks can be fixed in a recording.`;
  const pins: ClickPin[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") return "Invalid click fixes.";
    const { at = null, to = null } = item as Record<string, unknown>;
    if ((at !== null && !isTime(at)) || (to !== null && !isTime(to)) || (at === null && to === null)) return "Invalid click fix.";
    const pin = { at: at === null ? null : roundTime(at), to: to === null ? null : roundTime(to) };
    const key = pin.at === null ? `+${pin.to}` : `${pin.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pins.push(pin);
  }
  return pins.sort((a, b) => pinOrder(a) - pinOrder(b));
}

/**
 * Checks saved practice data (also what a client sends to be saved). Marks come back sorted by time. Data saved before
 * the beats were found in the recording (a tempo of its own, marks without a click switch) reads as the beats found.
 */
export function parsePractice(raw: unknown): Parsed<PracticeData> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid practice data." };
  const r = raw as Record<string, unknown>;
  const tempo = parseTempo(r.tempo);
  if (!tempo) return { ok: false, error: "Invalid click tempo." };
  const one = r.one ?? null;
  if (one !== null && !isTime(one)) return { ok: false, error: "Invalid first beat." };
  const shift = r.shift ?? 0;
  if (typeof shift !== "number" || !Number.isFinite(shift) || Math.abs(shift) > PRACTICE_LIMITS.shift + 1e-9) return { ok: false, error: "Invalid click shift." };
  const offbeat = r.offbeat ?? false;
  if (typeof offbeat !== "boolean") return { ok: false, error: "Invalid half-beat setting." };
  if (!Array.isArray(r.marks)) return { ok: false, error: "Invalid marks." };
  if (r.marks.length > PRACTICE_LIMITS.marks) return { ok: false, error: `A recording can have up to ${PRACTICE_LIMITS.marks} marks.` };
  const marks: PracticeMark[] = [];
  for (const item of r.marks) {
    if (!item || typeof item !== "object") return { ok: false, error: "Invalid marks." };
    const { t, kind, variant = "", dynamic = "", click = true, count = true } = item as Record<string, unknown>;
    if (!isTime(t)) return { ok: false, error: "Invalid mark time." };
    if (!(isSectionKind(kind) || kind === UNNAMED || kind === SONG_END)) return { ok: false, error: "Unknown part." };
    if (!isSectionVariant(variant)) return { ok: false, error: "Unknown part letter." };
    if (dynamic !== "" && !isDynamicKind(dynamic)) return { ok: false, error: "Unknown dynamic." };
    if (typeof click !== "boolean") return { ok: false, error: "Invalid click switch." };
    if (typeof count !== "boolean") return { ok: false, error: "Invalid count switch." };
    marks.push(normalizeMark({ t, kind, variant, dynamic, click, count }));
  }
  marks.sort((a, b) => a.t - b.t);
  for (let i = 1; i < marks.length; i++) {
    if (marks[i].t - marks[i - 1].t < 0.05) return { ok: false, error: "Two marks are at the same time." };
  }
  const end = marks.findIndex((m) => m.kind === SONG_END);
  if (end >= 0 && end !== marks.length - 1) return { ok: false, error: "The end of the song has to be the last mark." };
  const pins = parsePins(r.pins);
  if (typeof pins === "string") return { ok: false, error: pins };
  let file: PracticeData["file"] = null;
  if (r.file != null) {
    const f = r.file as Record<string, unknown>;
    const name = typeof f.name === "string" ? f.name.trim().slice(0, PRACTICE_LIMITS.fileName) : "";
    const duration = f.duration;
    if (!name || typeof duration !== "number" || !Number.isFinite(duration) || duration < 0 || duration > 24 * 60 * 60) {
      return { ok: false, error: "Invalid recording details." };
    }
    file = { name, duration: roundTime(duration) };
  }
  return { ok: true, value: { tempo, one: one === null ? null : roundTime(one), shift: roundTime(shift), offbeat, marks, pins, file } };
}

/** The practice data saved with a song, or none when there isn't any (or it can't be read). */
export function readPractice(raw: unknown): PracticeData {
  if (raw == null) return EMPTY_PRACTICE;
  const parsed = parsePractice(raw);
  return parsed.ok ? parsed.value : EMPTY_PRACTICE;
}

export interface MarkLabel {
  /** "Verse 2A · All In", "Mark 3", "End of song". */
  label: string;
  /** What the count-in says before the mark, or null for a mark without a spoken name. */
  say: CueSay | null;
}

/** Name the marks the way a chart names its sections (Verse 1, Verse 2 ...). Unnamed marks are numbered on their own. */
export function labelMarks(marks: readonly PracticeMark[]): MarkLabel[] {
  const named = marks.filter((m) => m.kind !== UNNAMED && m.kind !== SONG_END);
  const layout = layoutChart(named.map((m) => ({ kind: m.kind, bars: 1, variant: m.variant, dynamic: m.dynamic })));
  let n = 0;
  let k = 0;
  return marks.map((m) => {
    if (m.kind === SONG_END) return { label: "End of song", say: null };
    if (m.kind === UNNAMED) return { label: `Mark ${++n}`, say: null };
    const section = layout[k++];
    return { label: section.label, say: cueSay(section) };
  });
}

// ---------------------------------------------------------------------------
// The beats the click goes on

/** Every beat counted (2) or every other one (1 of 2, at half speed). */
export function stepOf(data: PracticeData): 1 | 2 {
  return data.tempo.kind === "found" && data.tempo.scale === 0.5 ? 2 : 1;
}

/**
 * Where the click is set to start before the first beat found (in a quiet intro the finder leaves out, a guitar or keys
 * alone): the first part's mark, or with no part marked, a "1" tapped there. Null when there is neither.
 */
function startSet(data: PracticeData): number | null {
  if (data.marks.length && data.marks[0].kind !== SONG_END) return data.marks[0].t;
  return data.one;
}

/** How far apart the first beats come (the middle of up to eight gaps): the pace the beats go back at, before them. */
function firstPace(beats: readonly number[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < beats.length && gaps.length < 8; i++) gaps.push(beats[i] - beats[i - 1]);
  return gaps.length ? median(gaps) : 0;
}

/**
 * The beat at `t` before the first one (going back from it at the pace the first ones come at), when `t` is more than
 * half a beat before it; else null. Never before the recording starts.
 */
export function beatBefore(beats: readonly number[], t: number): number | null {
  const pace = firstPace(beats);
  if (!(pace > 0) || t >= beats[0] - pace / 2) return null;
  let k = Math.round((beats[0] - t) / pace);
  while (k > 1 && beats[0] - k * pace < -0.001) k--;
  const at = beats[0] - k * pace;
  return k >= 1 && at >= -0.001 ? Math.max(0, at) : null;
}

/**
 * The beats the click goes on as GRUV puts them, before any is fixed by hand: those found in the recording (or halfway
 * between them, see `offbeat`; with one between each two at double speed; half speed counts every other one, see
 * stepOf), or a steady tempo's from its "1", all moved by the shift. When the click is set to start before the first beat
 * found (startSet), the beats go back to there at the pace of the first ones: a song recorded to a click keeps its grid.
 */
function gridBeats(found: readonly number[] | null, data: PracticeData, duration: number): number[] {
  const out: number[] = [];
  if (data.tempo.kind === "steady") {
    const period = 60 / data.tempo.bpm;
    // The "1" moves with the shift (see shiftClick), so it is the grid's anchor as it is.
    const anchor = data.one ?? (found?.length ? found[0] + data.shift : 0);
    const first = anchor - Math.floor(anchor / period) * period;
    for (let k = 0; first + k * period < duration; k++) out.push(first + k * period);
    return out;
  }
  if (!found || found.length < 2) return out;
  const base = data.offbeat ? found.slice(1).map((t, i) => (found[i] + t) / 2) : found;
  for (let i = 0; i < base.length; i++) {
    out.push(base[i] + data.shift);
    if (data.tempo.scale === 2 && i + 1 < base.length) out.push((base[i] + base[i + 1]) / 2 + data.shift);
  }
  const from = startSet(data);
  const pace = firstPace(out);
  if (from !== null && out.length >= 2 && pace > 0 && from < out[0] - pace / 2) {
    // Back to a beat at or a little before where it is set (it was put on one of these beats, see beatBefore).
    const k = Math.ceil((out[0] - from) / pace - 0.01);
    const lead: number[] = [];
    for (let j = k; j >= 1; j--) if (out[0] - j * pace >= -0.001) lead.push(Math.max(0, out[0] - j * pace));
    return [...lead, ...out];
  }
  return out;
}

/** Two clicks closer than this are one: a fix never puts one on top of another (a click every 60 ms is 1000 BPM). */
export const MIN_CLICK_GAP = 0.06;
/** Whether a click at b is far enough after one at a (a click dragged right up to the limit, give or take rounding, is). */
const roomAfter = (a: number, b: number) => b - a > MIN_CLICK_GAP - 1e-6;
/**
 * How far a fix looks for the click it was made on (and a quarter of a beat at most): GRUV may find a beat a few ms off
 * where it did, after an update. Further than that it isn't the click that was fixed any more, and the fix waits.
 */
const PIN_REACH = 0.04;

/** Which of the beats the click goes on were fixed by hand. */
export interface BeatFixes {
  /** Per beat: where GRUV put its click (seconds; the beat itself when it isn't fixed), or null for one added by hand. */
  origin: (number | null)[];
  /** Per beat: its fix (an index into the data's pins), or -1. */
  pin: number[];
  /** The clicks taken out by hand: where GRUV had them, and their fix. */
  removed: { t: number; pin: number }[];
  /** Fixes that find no click as it goes now (made at another speed, or with Half a beat): they wait. */
  unused: number;
}

const unfixed = (beats: readonly number[], unused: number): BeatFixes => ({ origin: [...beats], pin: beats.map(() => -1), removed: [], unused });

/** The clicks with the fixes in: each finds its click (the nearest within reach; of two on one click, the nearer one). */
function applyPins(grid: readonly number[], pins: readonly ClickPin[]): { beats: number[]; fixes: BeatFixes } {
  const fixOf = new Map<number, number>();
  let unused = 0;
  pins.forEach((p, k) => {
    if (p.at === null) return;
    const i = nearestBeat(grid, p.at);
    if (i < 0 || Math.abs(grid[i] - p.at) > Math.min(PIN_REACH, 0.25 * gapAt(grid, i)) + 1e-6) {
      unused++;
      return;
    }
    const other = fixOf.get(i);
    if (other !== undefined) {
      unused++;
      if (Math.abs(grid[i] - pins[other].at!) <= Math.abs(grid[i] - p.at)) return;
    }
    fixOf.set(i, k);
  });
  const items: { t: number; origin: number | null; pin: number }[] = [];
  const removed: BeatFixes["removed"] = [];
  grid.forEach((t, i) => {
    const k = fixOf.get(i);
    if (k === undefined) items.push({ t, origin: t, pin: -1 });
    else if (pins[k].to === null) removed.push({ t, pin: k });
    else items.push({ t: pins[k].to!, origin: t, pin: k });
  });
  pins.forEach((p, k) => {
    if (p.at === null && p.to !== null) items.push({ t: p.to, origin: null, pin: k });
  });
  items.sort((a, b) => a.t - b.t);
  // Never one click on top of another: of two this close, the one fixed by hand stays.
  const kept: typeof items = [];
  for (const item of items) {
    const last = kept[kept.length - 1];
    if (!last || roomAfter(last.t, item.t)) kept.push(item);
    else if (item.pin >= 0 && last.pin < 0) kept[kept.length - 1] = item;
    else if (item.pin >= 0) unused++;
  }
  return { beats: kept.map((x) => x.t), fixes: { origin: kept.map((x) => x.origin), pin: kept.map((x) => x.pin), removed, unused } };
}

/**
 * The beats the click goes on (seconds, in order; see gridBeats), with the clicks fixed by hand (see PracticeData.pins),
 * and which those are. The fixes go with the beats found only: a steady tempo is even all through.
 */
export function fixedBeats(found: readonly number[] | null, data: PracticeData, duration: number): { beats: number[]; fixes: BeatFixes } {
  const grid = gridBeats(found, data, duration);
  if (data.tempo.kind !== "found") return { beats: grid, fixes: unfixed(grid, data.pins.length) };
  return data.pins.length ? applyPins(grid, data.pins) : { beats: grid, fixes: unfixed(grid, 0) };
}

/** The beats the click goes on (seconds, in order): see fixedBeats. */
export function clickBeats(found: readonly number[] | null, data: PracticeData, duration: number): number[] {
  return fixedBeats(found, data, duration).beats;
}

/** The index of the beat nearest to `t`, or -1 without beats. */
export function nearestBeat(beats: readonly number[], t: number): number {
  const n = beats.length;
  if (!n) return -1;
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return 0;
  if (lo === n) return n - 1;
  return t - beats[lo - 1] <= beats[lo] - t ? lo - 1 : lo;
}

/** The time to the closer of the beats around beat i (Infinity for a beat on its own). */
function gapAt(beats: readonly number[], i: number): number {
  return Math.min(i > 0 ? beats[i] - beats[i - 1] : Infinity, i + 1 < beats.length ? beats[i + 1] - beats[i] : Infinity);
}

/** The beat a time is on: the nearest one when it is within half a beat of it, else -1 (where no beat was found). */
export function beatAt(beats: readonly number[], t: number): number {
  const i = nearestBeat(beats, t);
  if (i < 0) return -1;
  const gap = gapAt(beats, i);
  return Math.abs(beats[i] - t) <= (Number.isFinite(gap) ? gap / 2 : 0.5) + 1e-6 ? i : -1;
}

/** A tap comes a moment after the beat it means (that beat was heard first): this much is taken off, at most a fifth of a beat. */
const TAP_LAG = 0.08;

function tapLag(beats: readonly number[], t: number): number {
  const i = nearestBeat(beats, t);
  const gap = i >= 0 ? gapAt(beats, i) : Infinity;
  return Math.min(TAP_LAG, Number.isFinite(gap) ? 0.2 * gap : TAP_LAG);
}

/**
 * Where a tap at `t` (while the recording plays) lands: on the beat it meant (before the first beat found, on one going
 * back from it, see beatBefore), or at `t` itself where there are no beats.
 */
export function snapTap(beats: readonly number[], t: number): number {
  const heard = t - tapLag(beats, t);
  const i = beatAt(beats, heard);
  if (i >= 0) return roundTime(beats[i]);
  const before = beats.length >= 2 ? beatBefore(beats, heard) : null;
  return roundTime(before ?? Math.max(0, t));
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** How close to a whole BPM the tempo found is taken as that (a hundredth or so is how close it can be found). */
const WHOLE_BPM = 0.015;

/** BPM to two decimals (as a tempo can be set) from the time between beats; a whole one when it is that close to it. */
function bpmOf(seconds: number): number {
  const bpm = 60 / seconds;
  return Math.abs(bpm - Math.round(bpm)) < WHOLE_BPM ? Math.round(bpm) : Math.round(bpm * 100) / 100;
}

/**
 * How long the click goes on past the last beat found (the band's last hit), over the last chord ringing, when no end
 * of the song is marked right after it: to the first bar line at least this many bars later, so it doesn't stop dead on
 * the hit.
 */
const TAIL_BARS = 2;

/** How far apart (BPM) the tempo can be over the song and still count as one tempo: it is shown without "about". */
const EVEN_SPREAD = 0.5;

// ---------------------------------------------------------------------------
// The click plan: every click of the recording, the parts and their count-ins

export interface PlanClick {
  /** Seconds into the recording. */
  t: number;
  /** 1 = first beat of the bar, 2 = another counted beat that carries an accent, 3 = the soft clicks in between. */
  tier: 1 | 2 | 3;
  /** Counted beat in the bar (0-based), click inside the beat, and eighth-note slot (as the metronome reports them). */
  beat: number;
  sub: number;
  slot: number;
  /** Bar of the part (1-based; before the first mark, counted from the first bar the click plays). */
  bar: number;
  /** The part (mark) it belongs to, or -1 before the first mark. */
  part: number;
}

/** A click of a count-in. `bar` is the count-in bar (1 or 2). */
export interface CountInClick {
  t: number;
  bar: number;
  beat: number;
  sub: number;
  slot: number;
}

/** The last `bars` bars of a count-in, counted from 1 again (a cue into a part takes one or both of its two). */
export function lastBars(clicks: readonly CountInClick[], bars: number): CountInClick[] {
  const total = clicks.reduce((n, c) => Math.max(n, c.bar), 1);
  return total <= bars ? [...clicks] : clicks.filter((c) => c.bar > total - bars).map((c) => ({ ...c, bar: c.bar - (total - bars) }));
}

export interface PlanPart {
  /** Where the part starts (its mark, on the beat it is on) and where the next one does (or the recording ends). */
  from: number;
  to: number;
  /** The beat (index into the plan's beats) the part starts on, or null when no beat was found near its mark. */
  anchor: number | null;
  /** No click here: a free part, the click turned off for it, the end of the song. */
  silent: boolean;
  /** How many beats the click counts in the part, and how fast they come (BPM, one decimal; null with fewer than two). */
  beats: number;
  bpm: number | null;
  /** The count-in into the part (recording time; it can start before the recording does), or null for none. */
  countIn: CountInClick[] | null;
  /**
   * The two bars that lead into the part, as the count-in's are found, whatever the count-in's length: what the cue into
   * it is said over as the recording plays on into it (see partCues). Null with no count-in.
   */
  cueIn: CountInClick[] | null;
  /**
   * Whether the count-in also plays when the recording simply plays on into the part: when there is no click where it
   * goes (after a part with its click off, or a stretch where no beat was found), so the click doesn't come in unannounced.
   */
  leadIn: boolean;
}

export interface ClickPlan {
  /** The beats the click can go on (see clickBeats); a part counts every `step`-th of them. */
  beats: number[];
  step: 1 | 2;
  /** Beats in a bar. */
  perBar: number;
  /** Every click, in order. */
  clicks: PlanClick[];
  /** One per mark. */
  parts: PlanPart[];
  /** Where each part starts (as in `parts`), to find the part at a time. */
  starts: number[];
  /** The beat counted as a "1" before the first mark, or null without beats. */
  one: number | null;
  /** How fast the click goes, mostly (BPM, one decimal), or null without beats. */
  bpm: number | null;
  /** Whether it keeps one tempo all through (see EVEN_SPREAD); true with too few beats to tell. */
  even: boolean;
  /** The song's average tempo, first beat to the band's last hit (BPM, one decimal), or null without beats. */
  average: number | null;
  /** The count-in into the first bar the click plays, for playing from the top; null with no click to count into. */
  intro: PlanIntro | null;
  /** Which beats were fixed by hand. */
  fixes: BeatFixes;
}

export interface PlanIntro {
  /** The first "1" the click plays (recording time), which the count-in leads into. */
  to: number;
  countIn: CountInClick[];
  /** The part that starts there (its name is said), or -1 before the first mark. */
  part: number;
  /** Whether it also plays when the recording plays on into it (as PlanPart.leadIn; a part's own lead-in does that for it). */
  leadIn: boolean;
}

export interface PlanInput {
  beats: number[];
  data: PracticeData;
  meter: MeterInfo;
  subdivision: number;
  countInBars: number;
  duration: number;
  /** Where a "1" was guessed to be in the recording, used when `data.one` is null. */
  autoOne: number | null;
  /** Which of the beats were fixed by hand (see fixedBeats); none when not given. */
  fixes?: BeatFixes;
}

/**
 * Where the click goes. Each part's bars are counted from its mark, which is the "1" of its first bar: a mark on the
 * wrong beat (or an odd bar in the song) only puts its own part off. With no part marked the bars are counted from the
 * "1" (set by hand, or guessed); with one, there is no click before the first mark, only the count-in into it. A part
 * with its click off, a free part and the end of the song have no click; a part that has one gets a count-in on the
 * beats that lead into it (a steady one at its own pace when there aren't any: it starts the recording, or comes after
 * a part with no click). Past the last beat found the click goes on to the
 * end of the song's mark, or a little when there is none (see TAIL_BARS).
 */
export function planClicks(input: PlanInput): ClickPlan {
  const { beats, data, meter, subdivision, duration } = input;
  const perBar = meter.beatLengths.length;
  const step = stepOf(data);
  const marks = data.marks;
  const n = beats.length;
  const EPS = 1e-6;
  // At double or half speed, the tempo found doubled or halved: read on its own it can round another way (100.004 reads
  // 100, but doubled, 200.01).
  const scale = data.tempo.kind === "found" && data.tempo.scale ? data.tempo.scale : 1;
  const bpmAt = (seconds: number) => Math.round(bpmOf(seconds * scale) * scale * 100) / 100;

  // Where each part starts: its mark, on the beat it is on (a later mark on the same beat stays where it is).
  const anchors: (number | null)[] = [];
  const starts: number[] = [];
  let lastAnchor = -1;
  for (const m of marks) {
    const i = beatAt(beats, m.t);
    if (i > lastAnchor) {
      anchors.push(i);
      starts.push(beats[i]);
      lastAnchor = i;
    } else {
      anchors.push(null);
      starts.push(m.t);
    }
  }
  const endAt = marks.findIndex((m) => m.kind === SONG_END);
  const silent = marks.map((m, i) => (endAt >= 0 && i >= endAt) || isFreeKind(m.kind) || !m.click);
  const ends = starts.map((_, i) => (i + 1 < starts.length ? starts[i + 1] : duration));
  const partAtTime = (t: number) => {
    let p = -1;
    for (let i = 0; i < starts.length && starts[i] <= t + EPS; i++) p = i;
    return p;
  };

  const clicks: PlanClick[] = [];
  // The pace at the end: the last gap (a band slowing into the last chord), but no shorter than the middle one of the
  // last four (a last hit pushed early). It is what the last beat spans, and how far apart the clicks past it come.
  const lastGaps: number[] = [];
  for (let i = n - 1; i - step >= 0 && lastGaps.length < 4; i -= step) lastGaps.push(beats[i] - beats[i - step]);
  const endPace = lastGaps.length ? Math.max(lastGaps[0], median(lastGaps)) : 0.5;
  const nextBeat = (i: number) => (i + step < n ? beats[i + step] : beats[i] + endPace);
  /** The clicks of a beat at `t`, `span` long, at `phase` in its bar, up to `end`. */
  const emitAt = (t: number, span: number, phase: number, bar: number, part: number, end: number) => {
    const length = meter.beatLengths[phase];
    beatClickOffsets(subdivision, length).forEach((offset, sub) => {
      const at = t + (offset / length) * span;
      if (at >= end - EPS) return;
      const tier = sub === 0 ? (phase === 0 ? 1 : meter.accentBeats.has(phase) ? 2 : 3) : 3;
      clicks.push({ t: at, tier, beat: phase, sub, slot: Math.floor(meter.beatStarts[phase] + offset), bar, part });
    });
  };
  /** The clicks of beat i, the k-th of its part (k counts from a "1"), up to `end`. */
  const emit = (i: number, k: number, part: number, bar: number, end: number) => {
    const t = beats[i];
    if (t < -EPS) return;
    emitAt(t, nextBeat(i) - t, ((k % perBar) + perBar) % perBar, bar, part, end);
  };

  // Before the first mark: bars counted from the "1". Only with no part marked (an end of the song alone isn't one): with
  // a mark the click comes in with its count-in, so a beat found before it (a drummer's sticks) isn't counted in twice.
  const firstStart = starts.length ? starts[0] : Infinity;
  const oneIndex = n ? nearestBeat(beats, data.one ?? input.autoOne ?? beats[0]) : -1;
  if (oneIndex >= 0 && (!marks.length || marks[0].kind === SONG_END)) {
    let firstK: number | null = null;
    for (let i = oneIndex % step; i < n && beats[i] < firstStart - EPS; i += step) {
      const k = (i - oneIndex) / step;
      firstK ??= k;
      emit(i, k, -1, Math.floor(k / perBar) - Math.floor(firstK / perBar) + 1, Math.min(firstStart, duration));
    }
  }

  /** The count-in into beat a, `bars` long: on the beats before it, or at the part's own pace where they aren't. */
  function countIn(a: number, bars = input.countInBars): CountInClick[] | null {
    const countInBeats = bars * perBar;
    if (countInBeats <= 0) return null;
    let times: number[] = [];
    for (let j = countInBeats; j >= 1; j--) {
      const i = a - j * step;
      if (i < 0) continue;
      const q = partAtTime(beats[i]);
      if (q >= 0 && silent[q]) {
        times = [];
        continue;
      }
      times.push(beats[i]);
    }
    if (times.length !== countInBeats) {
      const own: number[] = [];
      for (let k = 0; k < 8 && a + (k + 1) * step < n; k++) own.push(beats[a + (k + 1) * step] - beats[a + k * step]);
      const pace = own.length ? median(own) : a - step >= 0 ? beats[a] - beats[a - step] : 0;
      if (!(pace > 0)) return null;
      times = Array.from({ length: countInBeats }, (_, j) => beats[a] - (countInBeats - j) * pace);
    }
    const out: CountInClick[] = [];
    times.forEach((t, j) => {
      const beat = j % perBar;
      const length = meter.beatLengths[beat];
      const span = (j + 1 < times.length ? times[j + 1] : beats[a]) - t;
      beatClickOffsets(subdivision, length).forEach((offset, sub) => {
        out.push({ t: t + (offset / length) * span, bar: Math.floor(j / perBar) + 1, beat, sub, slot: Math.floor(meter.beatStarts[beat] + offset) });
      });
    });
    return out;
  }

  const parts: PlanPart[] = marks.map((_, p) => {
    const a = anchors[p];
    const from = starts[p];
    const to = ends[p];
    const own: number[] = [];
    let i = a ?? nearestBeat(beats, from);
    if (a === null && i >= 0 && beats[i] < from - EPS) i++;
    for (; i >= 0 && i < n && beats[i] < to - EPS; i += step) own.push(i);
    if (!silent[p]) own.forEach((index, k) => emit(index, k, p, Math.floor(k / perBar) + 1, Math.min(to, duration)));
    // Its average pace, first beat to last: steadier than any one gap (each carries a few ms of where the beats were found).
    // The band's last hit is left out: pushed early or held, it says nothing about how fast the part goes.
    const paced = own.length > 2 && own[own.length - 1] + step >= n ? own.slice(0, -1) : own;
    const span = paced.length > 1 ? beats[paced[paced.length - 1]] - beats[paced[0]] : 0;
    const ci = silent[p] || a === null ? null : countIn(a);
    return {
      from,
      to,
      anchor: a,
      silent: silent[p],
      beats: own.length,
      bpm: span > 0 ? bpmAt(span / (paced.length - 1)) : null,
      countIn: ci,
      cueIn: ci && input.countInBars !== 2 ? countIn(a!, 2) : ci,
      leadIn: false,
    };
  });

  // Past the last beat found (the band's last hit), the click goes on at the pace it ended at, over the last chord
  // ringing: up to the end of the song when it is marked right after, or else to the first bar line at least TAIL_BARS
  // later. Only when the click plays that beat (not in a part with its click off, or after the end of the song), and only
  // clicks: the parts count the beats found.
  if (data.tempo.kind === "found" && n) {
    let hit: PlanClick | null = null;
    for (const c of clicks) if (c.sub === 0 && (!hit || c.t > hit.t)) hit = c;
    if (hit && hit.t >= beats[Math.max(0, n - step)] - EPS) {
      const end = Math.min(hit.part >= 0 ? ends[hit.part] : firstStart, duration);
      const toEnd = endAt >= 0 && endAt === hit.part + 1 && endPace > 0;
      const count = toEnd ? Infinity : TAIL_BARS * perBar + ((perBar - hit.beat) % perBar);
      for (let j = 1; j < count && hit.t + j * endPace < end - EPS; j++) {
        emitAt(hit.t + j * endPace, endPace, (hit.beat + j) % perBar, hit.bar + Math.floor((hit.beat + j) / perBar), hit.part, end);
      }
    }
  }

  clicks.sort((x, y) => x.t - y.t);
  /** Whether no click comes between `from` and `to`. */
  const noClicks = (from: number, to: number) => {
    let lo = 0;
    let hi = clicks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (clicks[mid].t < from - EPS) lo = mid + 1;
      else hi = mid;
    }
    return lo >= clicks.length || clicks[lo].t >= to - EPS;
  };
  for (const part of parts) {
    const first = part.countIn?.[0]?.t;
    if (first === undefined || first < 0) continue; // it would start before the recording does
    part.leadIn = noClicks(first, part.from);
  }

  // Playing from the top: a count-in into the first "1" the click plays (a part's own, when one starts there).
  let intro: PlanIntro | null = null;
  const firstOne = clicks.find((c) => c.tier === 1);
  if (firstOne) {
    const p = firstOne.part;
    const own = p >= 0 && Math.abs(parts[p].from - firstOne.t) < EPS ? parts[p] : null;
    const ci = own ? own.countIn : countIn(nearestBeat(beats, firstOne.t));
    if (ci?.length) intro = { to: firstOne.t, countIn: ci, part: own ? p : -1, leadIn: !own && ci[0].t >= 0 && noClicks(ci[0].t, firstOne.t) };
  }

  // How fast it goes, mostly: the middle one of the paces over every 16 beats in a row (a stretch's average evens out
  // the few ms each beat carries of where it was found; the middle one leaves out a part that goes faster or slower).
  const stretch = Math.min(16, Math.floor((n - 1) / step));
  const paces: number[] = [];
  if (stretch > 0) for (let i = 0; i + stretch * step < n; i++) paces.push((beats[i + stretch * step] - beats[i]) / stretch);
  // Whether it keeps one tempo: the paces, the fastest and slowest tenth left out, within EVEN_SPREAD BPM of each other (a
  // song recorded to a click is within a few hundredths; a live band drifts by one to five).
  const sorted = paces.map((p) => 60 / p).sort((x, y) => x - y);
  const even = sorted.length < 2 || sorted[Math.floor(0.9 * (sorted.length - 1))] - sorted[Math.floor(0.1 * (sorted.length - 1))] <= EVEN_SPREAD;
  // The song's average: the counted beats from the first to the one before the band's last hit, over the time between.
  const counted = Math.floor((n - 1) / step);
  const lastCounted = counted > 2 ? counted - 1 : counted;
  const average = lastCounted > 0 ? bpmAt((beats[lastCounted * step] - beats[0]) / lastCounted) : null;
  return {
    beats,
    step,
    perBar,
    clicks,
    parts,
    starts,
    one: oneIndex >= 0 ? beats[oneIndex] : null,
    bpm: paces.length ? bpmAt(median(paces)) : null,
    even,
    average,
    intro,
    fixes: input.fixes ?? unfixed(beats, 0),
  };
}

/** What a plan is made from, besides the song's practice data. */
export interface PlanSource {
  /** The beats found in the recording (seconds), or null (not found yet, or none to find). */
  found: readonly number[] | null;
  meter: MeterInfo;
  subdivision: number;
  countInBars: number;
  duration: number;
  /** A guess at a "1" among beats (every `cycle`-th is one), given the shift they carry; see guessOne in beats.ts. */
  guessOne?: (beats: readonly number[], cycle: number, shift: number) => number | null;
}

/** The click plan for the song's practice data. */
export function makePlan(source: PlanSource, data: PracticeData): ClickPlan {
  const { beats, fixes } = fixedBeats(source.found, data, source.duration);
  const cycle = source.meter.beatLengths.length * stepOf(data);
  const autoOne = data.one === null && source.guessOne ? source.guessOne(beats, cycle, data.shift) : null;
  const { meter, subdivision, countInBars, duration } = source;
  return planClicks({ beats, data, meter, subdivision, countInBars, duration, autoOne, fixes });
}

/** The cue said over the recording's clicks as it plays on into a part (see partCues). */
export interface PartCue {
  /** The clicks it is said over: bars of the part's cueIn, counted from 1. */
  clicks: CountInClick[];
  /** Whether the beats are counted after the name; off, only the name is said. */
  count: boolean;
  /**
   * Where it is over (recording time): where the part starts, or the bar right before it for a name said two bars before
   * with no count (that bar is the next part's cue's, if it needs it).
   */
  to: number;
  /**
   * A two-bar cue's last bar on its own, over where the part starts (the name, then the beats left; or only the name):
   * said instead when its first bar is missed, as a count-in into the part before still plays there (a jump to it) or the
   * recording starts after it.
   */
  short: CountInClick[] | null;
}

/**
 * The cue before each part, as the recording plays on into it, as a section's cue of two bars on the Play page
 * (buildCuePlan): its name two bars before it, then "1 2 3 4" in the bar right before. With its mark's count off only
 * the name is said, and it leaves the bar right before to the next part's cue ("Break" | "Chorus 1" | 1 2 3 4, over a
 * one-bar Break). No two cues overlap: where the cue before still has the bar two before, the cue takes only the bar
 * right before (the name, then the beats left; or only the name). Null for a part with nothing said as the recording
 * plays on into it: the first (the count-in leads into it), one without a name, one whose own count-in plays anyway (a
 * lead-in), one with no count-in (its click off).
 */
export function partCues(plan: ClickPlan, marks: readonly PracticeMark[]): (PartCue | null)[] {
  const EPS = 1e-6;
  const { parts } = plan;
  const named = labelMarks(marks).map((l) => l.say !== null);
  const out: (PartCue | null)[] = parts.map(() => null);
  let used = parts[0]?.from ?? -Infinity; // where the bars the cue before takes end (the count-in into the first part, at first)
  parts.forEach((part, i) => {
    const bars = part.cueIn;
    if (i === 0 || !named[i] || part.leadIn || !bars?.length) return;
    const count = marks[i]?.count !== false;
    const one = lastBars(bars, 1);
    const two = lastBars(bars, 2);
    let cue: PartCue;
    if (two.some((c) => c.bar === 2) && two[0].t >= used - EPS) {
      cue = count
        ? { clicks: two, count, to: part.from, short: one }
        : { clicks: two.filter((c) => c.bar === 1), count, to: one[0].t, short: one };
    } else {
      cue = { clicks: one, count, to: part.from, short: null };
    }
    out[i] = cue;
    used = cue.to;
  });
  return out;
}

// ---------------------------------------------------------------------------
// Changes made on the page. Each returns the new data (or marks), or why it can't be done.

/**
 * Add a mark, keeping the list in order. A reason instead when it can't go there: on top of another mark (closer than
 * 0.05 s), after the end of the song (or an end of the song before other marks), or past the limit.
 */
export function insertMark(marks: readonly PracticeMark[], mark: PracticeMark): PracticeMark[] | string {
  const m = normalizeMark({ ...mark, t: Math.max(0, mark.t) });
  if (marks.length >= PRACTICE_LIMITS.marks) return `A recording can have up to ${PRACTICE_LIMITS.marks} marks.`;
  if (marks.some((x) => Math.abs(x.t - m.t) < 0.05)) return "There's already a mark there.";
  const end = marks.find((x) => x.kind === SONG_END);
  if (m.kind === SONG_END ? !!end || marks.some((x) => x.t > m.t) : !!end && m.t >= end.t) return "That's after the end of the song.";
  return [...marks, m].sort((a, b) => a.t - b.t);
}

/** Put a mark at a new time, keeping the list in order (see insertMark). */
export function moveMark(marks: readonly PracticeMark[], index: number, t: number): PracticeMark[] | string {
  const moving = marks[index];
  return moving ? insertMark(marks.filter((_, i) => i !== index), { ...moving, t }) : "That mark is gone.";
}

/**
 * The "1" a beat at `t` is next to, when it is the beat right after one or right before one in the bars the click
 * counts there (a tap a beat late, or on a hit that falls just off the bar); else `t` as it is. In two beats to a bar
 * (or where the click doesn't play) there is no telling, so it stays.
 */
export function nearestBarLine(plan: ClickPlan, t: number): number {
  const { beats, step, perBar, clicks } = plan;
  if (perBar < 3) return t;
  const i = beatAt(beats, t);
  if (i < 0) return t;
  let lo = 0;
  let hi = clicks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (clicks[mid].t < beats[i] - 1e-6) lo = mid + 1;
    else hi = mid;
  }
  const click = clicks[lo];
  if (!click || click.sub !== 0 || Math.abs(click.t - beats[i]) > 1e-6) return t;
  const by = click.beat === 1 ? -1 : click.beat === perBar - 1 ? 1 : 0;
  const j = i + by * step;
  return by && j >= 0 && j < beats.length ? roundTime(beats[j]) : t;
}

/**
 * A new mark where a tap at `t` landed: on the beat it meant, and on the bar line when that beat is one off it (a part
 * nearly always starts on a "1"). One that really starts off the bar is moved a beat in its edit.
 */
export function markAtTap(marks: readonly PracticeMark[], plan: ClickPlan, t: number): PracticeMark[] | string {
  const at = nearestBarLine(plan, snapTap(plan.beats, t));
  return insertMark(marks, { t: at, kind: UNNAMED, variant: "", dynamic: "", click: true, count: true });
}

/** Beat i of the plan; before the first one, going back from it at the pace of the first ones. Null where there is none. */
function planBeat(beats: readonly number[], i: number): number | null {
  if (i >= 0) return i < beats.length ? beats[i] : null;
  const at = beats.length >= 2 ? beats[0] + i * firstPace(beats) : -1;
  return at >= -0.001 ? Math.max(0, at) : null;
}

/** A mark moved one beat earlier (-1) or later (1), or by 50 ms where no beat was found near it. */
export function stepMark(marks: readonly PracticeMark[], plan: ClickPlan, index: number, by: 1 | -1): PracticeMark[] | string {
  const anchor = plan.parts[index]?.anchor ?? null;
  if (anchor === null) return moveMark(marks, index, (marks[index]?.t ?? 0) + by * 0.05);
  const at = planBeat(plan.beats, anchor + by * plan.step);
  if (at === null) return "There's no beat there.";
  return moveMark(marks, index, at);
}

/**
 * The marks of a song with a chart, its bar 1 on the beat at `start`: every section as many bars later as the chart
 * says, counted along the beats (a band that speeds up is followed), its cue counted or not as in the chart. After the
 * last bar comes the end of the song; a free part ends the marks (its length can't be counted). Past the last beat found,
 * bars go on at the last pace, and marks past the end of the recording are left out.
 */
export function marksFromChart(sections: readonly ChartSection[], start: number, plan: ClickPlan, duration: number): PracticeMark[] {
  const { beats, step, perBar } = plan;
  const first = nearestBeat(beats, start);
  if (first < 0 || beats.length < 2) return [];
  const last = first + Math.floor((beats.length - 1 - first) / step) * step;
  const recent: number[] = [];
  for (let i = last; i - step >= Math.max(0, last - 8 * step); i -= step) recent.push(beats[i] - beats[i - step]);
  const pace = recent.length ? median(recent) : 0.5;
  const at = (bar: number) => {
    const i = first + (bar - 1) * perBar * step;
    return roundTime(i <= last ? beats[i] : beats[last] + ((i - last) / step) * pace);
  };
  const layout = layoutChart(sections);
  const marks: PracticeMark[] = [];
  for (const s of layout) {
    marks.push({
      t: at(s.startBar),
      kind: s.kind,
      variant: s.variant ?? "",
      dynamic: s.dynamic,
      click: true,
      count: s.count !== false,
    });
    if (s.free) return marks.filter((m) => m.t < duration);
  }
  const end = layout[layout.length - 1];
  if (end) marks.push({ t: at(end.endBar + 1), kind: SONG_END, variant: "", dynamic: "", click: true, count: true });
  return marks.filter((m) => m.t < duration);
}

/**
 * "Bar 1 is here" for a song with a chart: its parts marked from the beat at `t` (a tap, unless `exact`), which is
 * also the "1" before them. In a steady tempo the beats themselves move to `t`.
 */
export function chartFrom(source: PlanSource, data: PracticeData, sections: readonly ChartSection[], t: number, exact = false): PracticeData | string {
  let next = data;
  let start: number;
  if (data.tempo.kind === "steady") {
    next = { ...data, one: roundTime(Math.max(0, t)) };
    start = next.one!;
  } else {
    const beats = clickBeats(source.found, data, source.duration);
    if (beats.length < 2) return "No beat was found to count the bars on.";
    const i = exact ? beatAt(beats, t) : -1;
    start = i >= 0 ? roundTime(beats[i]) : snapTap(beats, t);
  }
  // Planned with bar 1 as the "1" and no marks yet, so the beats go back to it when it is before the first one found.
  const plan = makePlan(source, { ...next, one: start, marks: [] });
  const marks = marksFromChart(sections, start, plan, source.duration);
  if (!marks.length) return "No beat was found to count the bars on.";
  return { ...next, one: start, marks };
}

/** Whether a part is marked (an end of the song alone isn't one): the click then comes in at the first mark. */
const hasPart = (marks: readonly PracticeMark[]) => marks.length > 0 && marks[0].kind !== SONG_END;

/**
 * "This is 1": the beat at `t` (a tap) is the first of a bar. Before the first mark, that is where the bars are
 * counted from, and before the first beat found (a quiet intro), where the click starts. In a part, its mark moves the
 * beat or two that makes it so (it was set a beat or two off). In a steady tempo the beats themselves move to the tap.
 */
export function oneAtTap(source: PlanSource, data: PracticeData, t: number): PracticeData | string {
  const markFirst = "Once a part is marked, the click starts at the first mark. To start it here, mark a part here.";
  let next = data;
  let plan: ClickPlan;
  let b: number;
  if (data.tempo.kind === "steady") {
    next = { ...data, one: roundTime(Math.max(0, t)) };
    plan = makePlan(source, next);
    b = nearestBeat(plan.beats, next.one!);
  } else {
    plan = makePlan(source, data);
    const heard = t - tapLag(plan.beats, t);
    b = beatAt(plan.beats, heard);
    const before = b < 0 && plan.beats.length >= 2 ? beatBefore(plan.beats, heard) : null;
    if (before !== null) return hasPart(data.marks) ? markFirst : { ...next, one: roundTime(before) };
  }
  if (b < 0) return "No beat was found here.";
  const part = plan.starts.reduce((found, s, i) => (s <= plan.beats[b] + 1e-6 ? i : found), -1);
  if (part < 0) return data.tempo.kind === "found" && hasPart(data.marks) ? markFirst : { ...next, one: roundTime(plan.beats[b]) };
  if (data.marks[part]?.kind === SONG_END) return "That's after the end of the song.";
  const anchor = plan.parts[part].anchor;
  if (anchor === null) {
    const marks = moveMark(next.marks, part, plan.beats[b]);
    return typeof marks === "string" ? marks : { ...next, marks };
  }
  // At half speed, the part counts every other beat: take the one of those nearest the tap.
  if (plan.step === 2 && (b - anchor) % 2 !== 0) {
    const options = [b - 1, b + 1].filter((i) => i >= 0 && i < plan.beats.length);
    b = options.reduce((x, y) => (Math.abs(plan.beats[y] - t) < Math.abs(plan.beats[x] - t) ? y : x));
  }
  const k = (b - anchor) / plan.step;
  const phase = ((k % plan.perBar) + plan.perBar) % plan.perBar;
  if (phase === 0) return next;
  const by = phase <= plan.perBar / 2 ? phase : phase - plan.perBar;
  // The first part's mark can go back before the first beat (into a quiet intro).
  const at = planBeat(plan.beats, anchor + by * plan.step);
  const before = part > 0 ? plan.starts[part - 1] : -Infinity;
  const after = part + 1 < plan.starts.length ? plan.starts[part + 1] : Infinity;
  if (at === null) return "There's no beat there. Move this part's mark instead.";
  if (at <= before + 0.05 || at >= after - 0.05) return "Another mark is in the way. Move this part's mark instead.";
  const marks = moveMark(next.marks, part, at);
  return typeof marks === "string" ? marks : { ...next, marks };
}

/**
 * The click halfway between the beats found (on), or back on them (off). The marks and the "1" go along, half a beat
 * later (on) or earlier (off), so they keep their place in the bar, and turning it on and off again leaves them as they were.
 */
export function setOffbeat(source: PlanSource, data: PracticeData, on: boolean): PracticeData {
  if (data.tempo.kind !== "found" || data.offbeat === on) return data;
  const next = { ...data, offbeat: on };
  const beats = clickBeats(source.found, next, source.duration);
  const move = (t: number) => {
    const i = nearestBeat(beats, t);
    if (i < 0) return t;
    const j = on ? (beats[i] > t + 0.001 ? i : i + 1) : beats[i] < t - 0.001 ? i : i - 1;
    // Only a mark on a beat (half a beat from one of these): one where no beat was found stays.
    return j >= 0 && j < beats.length && Math.abs(beats[j] - t) <= 0.75 * gapAt(beats, j) ? roundTime(beats[j]) : t;
  };
  return { ...next, one: data.one === null ? null : move(data.one), marks: data.marks.map((m) => ({ ...m, t: move(m.t) })) };
}

/**
 * Move the whole click by `by` seconds; the marks, the "1" and the clicks fixed by hand move with it, so they stay on
 * their beats.
 */
export function shiftClick(data: PracticeData, by: number): PracticeData | string {
  const shift = roundTime(data.shift + by);
  if (Math.abs(shift) > PRACTICE_LIMITS.shift + 1e-9) return `The click moves up to ${PRACTICE_LIMITS.shift * 1000} ms either way.`;
  const move = (t: number) => roundTime(Math.max(0, t + by));
  const pins = data.pins.map((p) => ({ at: p.at === null ? null : move(p.at), to: p.to === null ? null : move(p.to) }));
  return { ...data, shift, one: data.one === null ? null : move(data.one), marks: data.marks.map((m) => ({ ...m, t: move(m.t) })), pins };
}

// ---------------------------------------------------------------------------
// Clicks fixed one by one: only the clicks picked change, the rest stay where the beats were found. `from` and `to` are
// beats of the plan (the first and last picked).

/** Whether the click on beat i of the plan was fixed by hand (moved, or added). */
export function isFixed(plan: ClickPlan, i: number): boolean {
  return (plan.fixes.pin[i] ?? -1) >= 0;
}

/** What a fix changes: beats of the plan put elsewhere (null: taken out), clicks added, clicks taken out put back (by their fix). */
interface ClickChange {
  moves?: { index: number; to: number | null }[];
  adds?: number[];
  restores?: number[];
}

/**
 * Fix clicks: each beat changed goes where it is put (or is taken out), and only those. A mark or the "1" on a click that
 * moves goes along (a click taken out is checked for those first, see removeClick). A click put back where GRUV had it
 * is no fix any more. A reason instead when it can't be done: a click would pass the one next to it, too many fixes.
 */
function changeClicks(plan: ClickPlan, data: PracticeData, change: ClickChange): PracticeData | string {
  if (data.tempo.kind !== "found") return "Clicks are fixed one by one while the click follows the recording.";
  const { beats, fixes } = plan;
  const moves = new Map<number, number | null>();
  for (const m of change.moves ?? []) if (m.index >= 0 && m.index < beats.length) moves.set(m.index, m.to === null ? null : roundTime(m.to));
  const adds = (change.adds ?? []).map(roundTime);
  const restores = new Set(change.restores ?? []);
  if (!moves.size && !adds.length && !restores.size) return data;

  // The clicks keep their order (none passes the next), and none comes on top of another or before the recording.
  const after = beats.map((t, i) => (moves.has(i) ? moves.get(i)! : t)).filter((t): t is number => t !== null);
  for (let i = 1; i < after.length; i++) if (!roomAfter(after[i - 1], after[i])) return "A click can't go past the one next to it.";
  const all = [...after, ...adds, ...fixes.removed.filter((r) => restores.has(r.pin)).map((r) => r.t)].sort((a, b) => a - b);
  if (all.length && all[0] < 0) return "A click can't go before the recording starts.";
  for (let i = 1; i < all.length; i++) if (!roomAfter(all[i - 1], all[i])) return "There's a click there already.";

  // The marks and the "1" on a click that moves.
  const on = (t: number, i: number) => Math.abs(t - beats[i]) < 0.002;
  const follow = (t: number) => {
    for (const [i, to] of moves) if (to !== null && on(t, i)) return to;
    return t;
  };
  const marks = data.marks.map((m) => ({ ...m, t: follow(m.t) })).sort((a, b) => a.t - b.t);
  for (let i = 1; i < marks.length; i++) if (marks[i].t - marks[i - 1].t < 0.05) return "Another mark is in the way.";

  const pins: (ClickPin | null)[] = [...data.pins];
  const extra: ClickPin[] = adds.map((t) => ({ at: null, to: t }));
  for (const [i, to] of moves) {
    const k = fixes.pin[i] ?? -1;
    const origin = fixes.origin[i];
    let pin: ClickPin | null;
    if (origin === null) pin = to === null ? null : { at: null, to }; // a click added by hand moves, or goes
    else if (to !== null && to === roundTime(origin)) pin = null; // back where GRUV put it
    else pin = { at: k >= 0 ? data.pins[k].at : roundTime(origin), to };
    if (k >= 0) pins[k] = pin;
    else if (pin) extra.push(pin);
  }
  for (const k of restores) pins[k] = null;
  const kept = [...pins.filter((p): p is ClickPin => p !== null), ...extra].sort((a, b) => pinOrder(a) - pinOrder(b));
  if (kept.length > PRACTICE_LIMITS.pins) return `Up to ${PRACTICE_LIMITS.pins} clicks can be fixed in a recording.`;
  return { ...data, one: data.one === null ? null : follow(data.one), marks, pins: kept };
}

/** The beats from one to another, both in. */
const beatRange = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k);

/** How far apart the beats come around beats from..to (the middle gap of up to eight on each side), or 0. */
function paceAround(beats: readonly number[], from: number, to: number): number {
  const gaps: number[] = [];
  for (let i = Math.max(1, from - 8); i <= Math.min(beats.length - 1, to + 8); i++) gaps.push(beats[i] - beats[i - 1]);
  return gaps.length ? median(gaps) : 0;
}

/** The clicks from..to moved by `by` seconds (+ later, − earlier). */
export function moveClicks(plan: ClickPlan, data: PracticeData, from: number, to: number, by: number): PracticeData | string {
  return changeClicks(plan, data, { moves: beatRange(from, to).map((index) => ({ index, to: plan.beats[index] + by })) });
}

/** The clicks from..to moved half a beat earlier (-1) or later (1): off the "and" onto the beat, or the other way. */
export function moveClicksHalf(plan: ClickPlan, data: PracticeData, from: number, to: number, by: 1 | -1): PracticeData | string {
  const pace = paceAround(plan.beats, from, to);
  return pace > 0 ? moveClicks(plan, data, from, to, (by * pace) / 2) : "There's no beat here to go by.";
}

/** How far from a click the band's hit it goes onto can be, at most: a fifth of a beat (the "and" is half a beat away). */
const HIT_REACH = 0.2;

/**
 * The clicks from..to each onto the band's hit near it: the strongest within a fifth of a beat, with the Timing shift as
 * the beats found have it. `hits` are the band's (see bandHits in beats.ts). A click with no hit that near stays.
 */
export function clicksToHits(
  plan: ClickPlan,
  data: PracticeData,
  from: number,
  to: number,
  hits: readonly { t: number; height: number }[],
): PracticeData | string {
  const moves: { index: number; to: number }[] = [];
  let last = -Infinity;
  for (const index of beatRange(from, to)) {
    const t = plan.beats[index];
    const reach = HIT_REACH * paceAround(plan.beats, index, index);
    let best: { t: number; height: number } | null = null;
    for (const h of hits) if (Math.abs(h.t + data.shift - t) <= reach && (!best || h.height > best.height)) best = h;
    const at = best ? roundTime(best.t + data.shift) : null;
    // Two clicks never go onto one hit: the second stays.
    if (at === null || !roomAfter(last, at)) continue;
    last = at;
    if (Math.abs(at - t) >= 0.001) moves.push({ index, to: at });
  }
  if (!moves.length) {
    return from === to
      ? "This click is on the band's hit already, or there's no clear hit near it."
      : "These clicks are on the band's hits already, or there's no clear hit near them.";
  }
  return changeClicks(plan, data, { moves });
}

/** The clicks from..to spaced evenly from the first to the last, which stay where they are. */
export function evenClicks(plan: ClickPlan, data: PracticeData, from: number, to: number): PracticeData | string {
  if (to - from < 2) return "Pick three clicks or more: the first and the last stay, and the ones between are spaced evenly.";
  const a = plan.beats[from];
  const b = plan.beats[to];
  const moves = beatRange(from + 1, to - 1).map((index) => ({ index, to: a + ((b - a) * (index - from)) / (to - from) }));
  return changeClicks(plan, data, { moves });
}

/** Take out the click on beat i: one on a beat the band doesn't play (one too many). Not one a part or the bars start on. */
export function removeClick(plan: ClickPlan, data: PracticeData, index: number): PracticeData | string {
  const t = plan.beats[index];
  if (t === undefined) return "That click is gone.";
  const mark = data.marks.findIndex((m) => Math.abs(m.t - t) < 0.002);
  if (mark >= 0) return `${labelMarks(data.marks)[mark].label} starts on this click. Move its mark first.`;
  if (data.one !== null && Math.abs(data.one - t) < 0.002 && !hasPart(data.marks)) {
    return "The bars are counted from this click. Tap This is 1 on another beat first.";
  }
  return changeClicks(plan, data, { moves: [{ index, to: null }] });
}

/** A click added halfway between beat i and the next: a beat GRUV missed. */
export function addClick(plan: ClickPlan, data: PracticeData, index: number): PracticeData | string {
  const a = plan.beats[index];
  const b = plan.beats[index + 1];
  if (a === undefined || b === undefined) return "A click is added between two others: pick the one before where it goes.";
  if (!roomAfter(a, (a + b) / 2) || !roomAfter((a + b) / 2, b)) return "There's no room for a click between these two.";
  return changeClicks(plan, data, { adds: [(a + b) / 2] });
}

/** Put back a click taken out by hand (by its fix). */
export function restoreClick(plan: ClickPlan, data: PracticeData, pin: number): PracticeData | string {
  return changeClicks(plan, data, { restores: [pin] });
}

/** The clicks from..to back where GRUV put them (one added by hand goes), and those taken out between them back in. */
export function resetClicks(plan: ClickPlan, data: PracticeData, from: number, to: number): PracticeData | string {
  const moves = beatRange(from, to)
    .filter((i) => isFixed(plan, i))
    .map((index) => ({ index, to: plan.fixes.origin[index] }));
  const lo = plan.beats[from] ?? Infinity;
  const hi = plan.beats[to] ?? -Infinity;
  const restores = plan.fixes.removed.filter((r) => r.t >= lo - 0.001 && r.t <= hi + 0.001).map((r) => r.pin);
  if (!moves.length && !restores.length) return from === to ? "This click is where GRUV put it." : "These clicks are where GRUV put them.";
  return changeClicks(plan, data, { moves, restores });
}

/** Every click back where GRUV put it: no fixes left (those that wait, made at another speed, go too). */
export function resetAllClicks(plan: ClickPlan, data: PracticeData): PracticeData {
  const moves = plan.beats.map((_, i) => i).filter((i) => isFixed(plan, i)).map((index) => ({ index, to: plan.fixes.origin[index] }));
  const back = changeClicks(plan, data, { moves, restores: plan.fixes.removed.map((r) => r.pin) });
  return { ...(typeof back === "string" ? data : back), pins: [] };
}

// ---------------------------------------------------------------------------
// The marks as the song's chart, for the Play page

export interface MarksChart {
  sections: ChartSection[];
  /** What to know before it is saved: a part that isn't a whole number of bars (rounded), parts left out ... */
  notes: string[];
}

/**
 * The song's chart from its marks: each named part as many bars as the click counts in it here (along the beats, so a
 * band that speeds up or drags is counted right), its cue counted or not as the mark has it, up to the end of the song. A
 * free part ends the chart. A reason instead when it can't be made: a mark not named yet, no beat to count on, too many
 * parts or bars.
 */
export function chartFromMarks(
  plan: ClickPlan,
  marks: readonly PracticeMark[],
  limits: { sections: number; sectionBars: number; totalBars: number },
): MarksChart | string {
  const labels = labelMarks(marks);
  const endAt = marks.findIndex((m) => m.kind === SONG_END);
  const upTo = endAt >= 0 ? endAt : marks.length;
  const unnamed = labels.filter((_, i) => i < upTo && marks[i].kind === UNNAMED).map((l) => l.label);
  if (unnamed.length) return `Name every mark first (${unnamed.join(", ")}).`;
  if (!upTo) return "Mark the parts of the song first.";
  if (plan.beats.length < 2) return "No beat was found to count the bars on.";

  const { perBar, step } = plan;
  const barSeconds = plan.bpm ? (60 / plan.bpm) * perBar : null;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const sections: ChartSection[] = [];
  const notes: string[] = [];

  const first = plan.parts[0]?.anchor;
  const barsBefore = first != null ? Math.floor(Math.floor(first / step) / perBar) : 0;
  if (barsBefore > 0) {
    notes.push(`The ${plural(barsBefore, "bar")} before ${labels[0].label} (up to ${formatTime(plan.starts[0])}) aren't in the chart. To have them, mark where they start.`);
  }

  let total = 0;
  for (let i = 0; i < upTo; i++) {
    const m = marks[i];
    const part = plan.parts[i];
    const label = labels[i].label;
    if (isFreeKind(m.kind)) {
      sections.push({ kind: m.kind, bars: 0, variant: "", dynamic: m.dynamic, count: m.count });
      if (i + 1 < upTo) notes.push(`The chart ends at ${label}, a free part: the parts after it are left out.`);
      break;
    }
    let bars: number;
    if (part?.beats) {
      bars = Math.max(1, Math.round(part.beats / perBar));
      const whole = Math.floor(part.beats / perBar);
      const rest = part.beats % perBar;
      if (rest) {
        notes.push(
          `${label} counts ${[whole ? plural(whole, "bar") : "", plural(rest, "beat")].filter(Boolean).join(" and ")}: it is ${plural(bars, "bar")} in the chart. If its mark or the next one is a beat off, move it and save again.`,
        );
      }
    } else {
      // No beat was found in it (a quiet intro): as many bars as fit in it at the song's usual pace.
      if (!part || barSeconds === null) return `No beat was found in ${label} to count its bars on.`;
      bars = Math.max(1, Math.round((part.to - part.from) / barSeconds));
      notes.push(`No beat was found in ${label}: it is about ${plural(bars, "bar")}, from how long it lasts.`);
    }
    if (bars > limits.sectionBars) return `${label} is ${bars} bars long, and a part of a chart can be up to ${limits.sectionBars}. Mark where the next part starts.`;
    if (!m.click) notes.push(`${label} has its click off here, but on the Play page the click plays through it.`);
    sections.push({ kind: m.kind, bars, variant: m.variant, dynamic: m.dynamic, count: m.count });
    total += bars;
  }
  if (endAt < 0 && !isFreeKind(sections[sections.length - 1]?.kind ?? "")) {
    notes.push(`The end of the song isn't marked, so ${labels[sections.length - 1].label} is counted up to the last beat found.`);
  }
  if (sections.length > limits.sections) return `A chart can have up to ${limits.sections} parts, and there are ${sections.length} here.`;
  if (total > limits.totalBars) return `A chart can have up to ${limits.totalBars} bars, and there are ${total} here.`;
  return { sections, notes };
}

// ---------------------------------------------------------------------------

/** The part the recording is in at `t` (the last start at or before it), or -1 before the first. */
export function partAt(starts: readonly number[], t: number): number {
  let found = -1;
  starts.forEach((s, i) => {
    if (s <= t + 0.001) found = i;
  });
  return found;
}

/** The part that starts closest to `t`, or -1 when there are none. */
export function nearestPart(starts: readonly number[], t: number): number {
  let best = -1;
  starts.forEach((s, i) => {
    if (best < 0 || Math.abs(s - t) < Math.abs(starts[best] - t)) best = i;
  });
  return best;
}

/** The stretch a part covers, to loop it: up to the next part, or to the end of the recording. Null for the end of the song. */
export function partRange(plan: ClickPlan, marks: readonly PracticeMark[], index: number): { from: number; to: number } | null {
  const part = plan.parts[index];
  if (!part || marks[index]?.kind === SONG_END) return null;
  return { from: part.from, to: Math.max(part.from, part.to) };
}

/** "1:05.25": minutes, seconds and hundredths. */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 100));
  const m = Math.floor(total / 6000);
  const s = Math.floor((total % 6000) / 100);
  const cs = total % 100;
  return `${m}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}
