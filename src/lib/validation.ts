// Input validation shared by server actions and client forms.
// Server actions are public endpoints: every argument must be validated here, never trusted.

import { MAX_BPM, MIN_BPM, isSubdivision, isSubdivisionAllowed, isSupportedSig } from "./music";

export const LIMITS = {
  setlists: 5,
  tracksPerSetlist: 15,
  setlistNameMax: 60,
  titleMax: 100,
  artistMax: 100,
  notesMax: 500,
  durationMaxSec: 60 * 60,
} as const;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export interface TrackInput {
  title: string;
  artist: string | null;
  bpm: number;
  timeSignature: number;
  beatUnit: number;
  subdivision: number;
  countIn: boolean;
  durationSec: number | null;
  notes: string | null;
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function parseSetlistName(value: unknown): Parsed<string> {
  const name = cleanText(value);
  if (!name) return { ok: false, error: "Setlist name can't be empty." };
  if (name.length > LIMITS.setlistNameMax) return { ok: false, error: `Setlist name is too long (max ${LIMITS.setlistNameMax}).` };
  return { ok: true, value: name };
}

export function parseId(value: unknown): Parsed<string> {
  if (typeof value !== "string" || !/^[a-z0-9]{10,40}$/i.test(value)) return { ok: false, error: "Invalid id." };
  return { ok: true, value };
}

export function parseTrackInput(raw: unknown): Parsed<TrackInput> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid song data." };
  const r = raw as Record<string, unknown>;

  const title = cleanText(r.title);
  if (!title) return { ok: false, error: "Song title can't be empty." };
  if (title.length > LIMITS.titleMax) return { ok: false, error: `Song title is too long (max ${LIMITS.titleMax}).` };

  const artistText = cleanText(r.artist);
  if (artistText.length > LIMITS.artistMax) return { ok: false, error: `Artist is too long (max ${LIMITS.artistMax}).` };

  const bpm = r.bpm;
  if (typeof bpm !== "number" || !Number.isInteger(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) {
    return { ok: false, error: `BPM must be a whole number between ${MIN_BPM} and ${MAX_BPM}.` };
  }

  const timeSignature = r.timeSignature;
  const beatUnit = r.beatUnit ?? 4;
  if (typeof timeSignature !== "number" || typeof beatUnit !== "number" || !isSupportedSig(timeSignature, beatUnit)) {
    return { ok: false, error: "Unsupported time signature." };
  }

  const subdivision = r.subdivision ?? 1;
  if (!isSubdivision(subdivision)) return { ok: false, error: "Unsupported subdivision." };
  if (!isSubdivisionAllowed(subdivision, beatUnit)) {
    return { ok: false, error: "That subdivision isn't available for this time signature." };
  }

  const countIn = r.countIn ?? false;
  if (typeof countIn !== "boolean") return { ok: false, error: "Invalid count-in value." };

  let durationSec: number | null = null;
  if (r.durationSec != null) {
    const d = r.durationSec;
    if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > LIMITS.durationMaxSec) {
      return { ok: false, error: "Duration must be between 0:00 and 60:00." };
    }
    durationSec = d === 0 ? null : d;
  }

  const notesText = typeof r.notes === "string" ? r.notes.trim() : "";
  if (notesText.length > LIMITS.notesMax) return { ok: false, error: `Notes are too long (max ${LIMITS.notesMax}).` };

  return {
    ok: true,
    value: {
      title,
      artist: artistText || null,
      bpm,
      timeSignature,
      beatUnit,
      subdivision,
      countIn,
      durationSec,
      notes: notesText || null,
    },
  };
}

/** Settings-only update (from the Play page "save changes to song"). */
export interface TrackSettingsInput {
  bpm: number;
  timeSignature: number;
  beatUnit: number;
  subdivision: number;
  countIn: boolean;
}

export function parseTrackSettings(raw: unknown): Parsed<TrackSettingsInput> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid settings." };
  const r = raw as Record<string, unknown>;
  // Reuse the full parser with a placeholder title so the rules stay in one place.
  const parsed = parseTrackInput({ ...r, title: "x" });
  if (!parsed.ok) return parsed;
  const { bpm, timeSignature, beatUnit, subdivision, countIn } = parsed.value;
  return { ok: true, value: { bpm, timeSignature, beatUnit, subdivision, countIn } };
}
