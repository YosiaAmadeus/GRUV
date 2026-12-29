// Shared musical constants and helpers (safe to import on client and server).

import { SAMPLE_KITS } from "./soundSamples";

export const MIN_BPM = 30;
export const MAX_BPM = 300;

/** How many bars a count-in lasts (set in Settings). */
export type CountInBars = 1 | 2 | 3 | 4;
export const COUNT_IN_BARS: readonly CountInBars[] = [1, 2, 3, 4];
export const isCountInBars = (value: unknown): value is CountInBars => value === 1 || value === 2 || value === 3 || value === 4;

/**
 * A tempo is kept to two decimals at most (72.5, 72.25). A recording made at 72.5 drifts away from a click at 72 by
 * about 1.7 seconds over four minutes; with two decimals what is left stays well under what a drummer can hear.
 */
export function clampBpm(value: number): number {
  if (!Number.isFinite(value)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value * 100) / 100));
}

/** A tempo within range with at most two decimals. */
export function isValidBpm(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_BPM &&
    value <= MAX_BPM &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-6
  );
}

/** A tempo as it is shown: whole tempos without a point, others with the decimals they have ("72", "72.5", "72.25"). */
export function formatBpm(bpm: number): string {
  return String(Math.round(bpm * 100) / 100);
}

/** What may be typed into a tempo field: up to three digits, then a point and up to two decimals. A comma counts as the point. */
export function bpmTyping(raw: string): string {
  const [whole, ...rest] = raw.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
  const digits = whole.slice(0, 3);
  return rest.length ? `${digits}.${rest.join("").slice(0, 2)}` : digits;
}

/** The tempo typed into a field ("72", "72.5", "72,5", "72." left half typed), or NaN when it isn't one. Range is checked by the caller. */
export function parseBpm(text: string): number {
  const value = text.trim().replace(",", ".");
  return /^\d{1,3}(\.\d{0,2})?$/.test(value) ? Number(value) : Number.NaN;
}

export type SynthKit = "digital";
/** A synth kit, or a sample kit id from soundSamples.ts (files in public/sounds/kits). */
export type SoundKit = SynthKit | (string & {});

/** Every click sound in one list, sorted by name. The synth kits are built to cut through a loud band mix (sharp attack, energy around 1-4 kHz). */
export const SOUND_KITS: { id: SoundKit; label: string }[] = [
  { id: "digital", label: "Digital Click" },
  ...SAMPLE_KITS.map(({ id, label }) => ({ id, label })),
].sort((x, y) => x.label.localeCompare(y.label, "en", { sensitivity: "base" }));

export function isSoundKit(value: unknown): value is SoundKit {
  return typeof value === "string" && SOUND_KITS.some((k) => k.id === value);
}

export type BeatUnit = 4 | 8;

export interface TimeSignature {
  beats: number;
  unit: BeatUnit;
}

// Time signatures offered in the UI.
export const TIME_SIGNATURES: TimeSignature[] = [
  { beats: 2, unit: 4 },
  { beats: 3, unit: 4 },
  { beats: 4, unit: 4 },
  { beats: 5, unit: 4 },
  { beats: 6, unit: 4 },
  { beats: 7, unit: 4 },
  { beats: 8, unit: 4 },
  { beats: 6, unit: 8 },
  { beats: 7, unit: 8 },
];

export function sigLabel(beats: number, unit: number): string {
  return `${beats}/${unit}`;
}

export function isSupportedSig(beats: number, unit: number): boolean {
  return TIME_SIGNATURES.some((s) => s.beats === beats && s.unit === unit);
}

export function parseSig(value: string): TimeSignature | null {
  const [b, u] = value.split("/").map(Number);
  return isSupportedSig(b, u) ? { beats: b, unit: u as BeatUnit } : null;
}

// ---------------------------------------------------------------------------
// Meter: the counts in a bar. /4 meters count quarter notes; /8 meters count every eighth note
// (6/8 = six counts, 7/8 = seven). All lengths below are in eighth notes.

export interface MeterInfo {
  /** Length of each counted beat (4/4 -> [2,2,2,2], 6/8 -> [1,1,1,1,1,1]). */
  beatLengths: number[];
  /** Beats that get a medium accent besides the downbeat: every beat in /4, the group starts in /8. */
  accentBeats: Set<number>;
  /** Eighth notes in one tempo (BPM) beat: 2 for a quarter note, 1 for an eighth note. */
  eighthsPerBpmBeat: number;
  /** Note symbol the BPM refers to. */
  bpmSymbol: string;
  /** Eighth notes in the whole bar. */
  totalEighths: number;
  /** Position (in eighths) at which each beat starts. */
  beatStarts: number[];
}

/** How the eighths of a /8 bar are grouped: 6/8 = 3+3, 7/8 = 2+2+3. */
function eighthGroups(beats: number): number[] {
  if (beats === 6) return [3, 3];
  if (beats === 7) return [2, 2, 3];
  return [beats];
}

export function meterInfo(beats: number, unit: number): MeterInfo {
  const quarters = unit !== 8;
  const beatLengths = Array.from({ length: beats }, () => (quarters ? 2 : 1));
  const accentBeats = new Set<number>();
  if (quarters) {
    for (let i = 1; i < beats; i++) accentBeats.add(i);
  } else {
    let at = 0;
    for (const group of eighthGroups(beats)) {
      if (at > 0) accentBeats.add(at);
      at += group;
    }
  }
  const beatStarts: number[] = [];
  let pos = 0;
  for (const length of beatLengths) {
    beatStarts.push(pos);
    pos += length;
  }
  return {
    beatLengths,
    accentBeats,
    eighthsPerBpmBeat: quarters ? 2 : 1,
    bpmSymbol: quarters ? "♩" : "♪",
    totalEighths: pos,
    beatStarts,
  };
}

// ---------------------------------------------------------------------------
// Subdivision: how finely each COUNT is divided. Same list and same meaning in every meter, so
// "1/8" always sounds twice as fast as "1/4" and "1/16" four times as fast:
//   1 = 1/4 (the count itself)   2 = 1/8 (two per count)   3 = triplet (three per count)
//   4 = 1/16 (four per count)    5 = swing (triplet with the middle note skipped)
// In x/4 a count is a quarter note; in 6/8 and 7/8 a count is an eighth note. Stored as a number in the database.

export type Subdivision = 1 | 2 | 3 | 4 | 5;

export const SUBDIVISION_VALUES: Subdivision[] = [1, 2, 3, 4, 5];

export function isSubdivision(value: unknown): value is Subdivision {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

/** Subdivisions offered, in display order (the same for every meter). */
export function subdivisionsFor(unit: number): Subdivision[] {
  void unit;
  return [1, 2, 3, 5, 4];
}

export function isSubdivisionAllowed(sub: number, unit: number): boolean {
  return (subdivisionsFor(unit) as number[]).includes(sub);
}

/** Falls back to "the count itself" when a subdivision is not offered for the meter. */
export function coerceSubdivision(sub: number, unit: number): Subdivision {
  return isSubdivisionAllowed(sub, unit) ? (sub as Subdivision) : 1;
}

export function subdivisionLabel(value: number, unit: number = 4): string {
  void unit;
  switch (value) {
    case 1:
      return "1/4";
    case 2:
      return "1/8";
    case 3:
      return "Triplet";
    case 4:
      return "1/16";
    case 5:
      return "Swing";
    default:
      return "";
  }
}

/** Longer name for menus and tooltips. */
export function subdivisionName(value: number, unit: number = 4): string {
  return value === 5 ? "Swing (triplet skip)" : subdivisionLabel(value, unit);
}

/** Click positions inside one counted beat, in eighth notes from the start of the beat. */
export function beatClickOffsets(subdivision: number, beatLength: number): number[] {
  const L = beatLength;
  switch (subdivision) {
    case 2:
      return [0, L / 2];
    case 3:
      return [0, L / 3, (2 * L) / 3];
    case 4:
      return [0, L / 4, L / 2, (3 * L) / 4];
    case 5:
      return [0, (2 * L) / 3];
    default:
      return [0];
  }
}

/** How many clicks one bar contains. */
export function clicksPerBar(beats: number, unit: number, subdivision: number): number {
  return meterInfo(beats, unit).beatLengths.reduce((n, length) => n + beatClickOffsets(subdivision, length).length, 0);
}

export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds) || totalSeconds <= 0) return "";
  const s = Math.round(totalSeconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Accepts "3:58", "238" (seconds) or "" → null. Returns NaN for invalid input. */
export function parseDuration(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const m = /^(\d{1,3}):([0-5]?\d)$/.exec(v);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (/^\d{1,5}$/.test(v)) return Number(v);
  return Number.NaN;
}

/** Average BPM from tap timestamps (ms). Uses the last 5 taps. Rounded to a whole tempo: taps aren't that precise. */
export function bpmFromTaps(taps: number[]): number | null {
  if (taps.length < 2) return null;
  const recent = taps.slice(-5);
  const intervals = recent.slice(1).map((t, i) => t - recent[i]);
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  return avg > 0 ? clampBpm(Math.round(60000 / avg)) : null;
}
