// Shared musical constants and helpers (safe to import on client and server).

export const MIN_BPM = 30;
export const MAX_BPM = 300;

export function clampBpm(value: number): number {
  if (!Number.isFinite(value)) return 120;
  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)));
}

export type SoundKit = "digital" | "woodblock" | "hihat" | "shaker" | "techno";

export const SOUND_KITS: { id: SoundKit; label: string }[] = [
  { id: "digital", label: "Digital Click" },
  { id: "woodblock", label: "Woodblock" },
  { id: "hihat", label: "Hi-Hat" },
  { id: "shaker", label: "Shaker" },
  { id: "techno", label: "Techno" },
];

export function isSoundKit(value: unknown): value is SoundKit {
  return typeof value === "string" && SOUND_KITS.some((k) => k.id === value);
}

export type BeatUnit = 4 | 8;

export interface TimeSignature {
  beats: number;
  unit: BeatUnit;
}

// x/4 values the app already stored (3, 4, 6, 7, 8) plus the design's extra meters.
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
  { beats: 12, unit: 8 },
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

/** Beat indexes (0-based) that get an accent. Beat 0 is always the downbeat. */
export function accentBeats(beats: number, unit: number): Set<number> {
  if (unit === 8 && beats === 7) return new Set([0, 2, 4]); // 2+2+3
  if (unit === 8 && beats % 3 === 0) return new Set(Array.from({ length: beats / 3 }, (_, i) => i * 3));
  return new Set([0]);
}

export type Subdivision = 1 | 2 | 3 | 4;

export const SUBDIVISION_VALUES: Subdivision[] = [1, 2, 3, 4];

export function isSubdivision(value: unknown): value is Subdivision {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** Label relative to the beat unit: in x/4, 2 = 1/8; in x/8, 2 = 1/16. */
export function subdivisionLabel(value: number, unit: number = 4): string {
  if (value === 3) return "Triplet";
  if (value === 1) return `1/${unit}`;
  return `1/${unit * value}`;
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

/** Average BPM from tap timestamps (ms). Uses the last 5 taps. */
export function bpmFromTaps(taps: number[]): number | null {
  if (taps.length < 2) return null;
  const recent = taps.slice(-5);
  const intervals = recent.slice(1).map((t, i) => t - recent[i]);
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  return avg > 0 ? clampBpm(60000 / avg) : null;
}
