// Input validation shared by server actions and client forms.
// Server actions are public endpoints: every argument must be validated here, never trusted.

import { isDynamicKind, isFreeKind, isLetteredKind, isSectionKind, isSectionVariant, type ChartSection } from "./chart";
import { MAX_BPM, MIN_BPM, isSubdivision, isSubdivisionAllowed, isSupportedSig, isValidBpm } from "./music";

export const LIMITS = {
  setlists: 5,
  tracksPerSetlist: 15,
  setlistNameMax: 60,
  titleMax: 100,
  durationMaxSec: 60 * 60,
  notesPerTrack: 60,
  noteTextMax: 50,
  noteBarMax: 999,
  sectionsPerTrack: 40,
  sectionBarsMax: 128,
  chartBarsMax: 999,
} as const;

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export interface TrackInput {
  title: string;
  bpm: number;
  timeSignature: number;
  beatUnit: number;
  subdivision: number;
  countIn: boolean;
  durationSec: number | null;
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

  const bpm = r.bpm;
  if (!isValidBpm(bpm)) {
    return { ok: false, error: `BPM must be between ${MIN_BPM} and ${MAX_BPM}, with up to two decimals (like 72.5).` };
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

  return {
    ok: true,
    value: {
      title,
      bpm,
      timeSignature,
      beatUnit,
      subdivision,
      countIn,
      durationSec,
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

export interface NoteInput {
  bar: number;
  text: string;
}

/** The whole list of notes of one song. Empty text rows are dropped; a bar can only appear once. */
export function parseNotesInput(raw: unknown): Parsed<NoteInput[]> {
  if (!Array.isArray(raw)) return { ok: false, error: "Invalid notes." };
  if (raw.length > LIMITS.notesPerTrack * 2) return { ok: false, error: `A song can have up to ${LIMITS.notesPerTrack} notes.` };
  const notes: NoteInput[] = [];
  const seen = new Set<number>();
  for (const item of raw) {
    if (!item || typeof item !== "object") return { ok: false, error: "Invalid notes." };
    const { bar, text } = item as Record<string, unknown>;
    const clean = cleanText(text);
    if (!clean) continue;
    if (typeof bar !== "number" || !Number.isInteger(bar) || bar < 0 || bar > LIMITS.noteBarMax) {
      // Bar 0 is the count-in note.
      return { ok: false, error: `Bar must be a whole number from 1 to ${LIMITS.noteBarMax}.` };
    }
    if (clean.length > LIMITS.noteTextMax) return { ok: false, error: `A note can be up to ${LIMITS.noteTextMax} characters.` };
    if (seen.has(bar)) return { ok: false, error: bar === 0 ? "The count-in has more than one note." : `Bar ${bar} has more than one note.` };
    seen.add(bar);
    notes.push({ bar, text: clean });
  }
  if (notes.length > LIMITS.notesPerTrack) return { ok: false, error: `A song can have up to ${LIMITS.notesPerTrack} notes.` };
  return { ok: true, value: notes.sort((a, b) => a.bar - b.bar) };
}

/** A song's whole chart: its sections in order and its bar notes. Both lists replace what is saved. */
export type NoteMode = "auto" | "manual";

export function parseChartInput(raw: unknown): Parsed<{ sections: ChartSection[]; notes: NoteInput[]; noteMode: NoteMode }> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid chart." };
  const { sections: rawSections, notes: rawNotes, noteMode } = raw as Record<string, unknown>;
  if (noteMode !== "auto" && noteMode !== "manual") return { ok: false, error: "Invalid note mode." };
  if (!Array.isArray(rawSections)) return { ok: false, error: "Invalid chart." };
  if (rawSections.length > LIMITS.sectionsPerTrack) return { ok: false, error: `A chart can have up to ${LIMITS.sectionsPerTrack} sections.` };
  const sections: ChartSection[] = [];
  let total = 0;
  for (const item of rawSections) {
    if (!item || typeof item !== "object") return { ok: false, error: "Invalid chart." };
    const { kind, bars, variant = "", dynamic: rawDynamic = "", count = true } = item as Record<string, unknown>;
    if (!isSectionKind(kind)) return { ok: false, error: "Unknown section type." };
    if (!isSectionVariant(variant)) return { ok: false, error: "Unknown section letter." };
    if (rawDynamic !== "" && !isDynamicKind(rawDynamic)) return { ok: false, error: "Unknown dynamic." };
    if (typeof count !== "boolean") return { ok: false, error: "Invalid chart." };
    // A dynamic goes with a part; a section that is a dynamic on its own has no second one.
    const dynamic = isDynamicKind(kind) ? "" : rawDynamic;
    if (isFreeKind(kind)) {
      // A free part has no bars, and nothing can follow it because the chart ends there.
      if (item !== rawSections[rawSections.length - 1]) return { ok: false, error: "A free part has to be the last part of the chart." };
      sections.push({ kind, bars: 0, variant: "", dynamic, count });
      continue;
    }
    if (typeof bars !== "number" || !Number.isInteger(bars) || bars < 1 || bars > LIMITS.sectionBarsMax) {
      return { ok: false, error: `A section can be 1 to ${LIMITS.sectionBarsMax} bars long.` };
    }
    total += bars;
    // Only Intro, Verse, Pre-Chorus and Chorus take a letter.
    sections.push({ kind, bars, variant: isLetteredKind(kind) ? variant : "", dynamic, count });
  }
  if (total > LIMITS.chartBarsMax) return { ok: false, error: `A chart can have up to ${LIMITS.chartBarsMax} bars in total.` };
  const notes = parseNotesInput(rawNotes);
  if (!notes.ok) return notes;
  return { ok: true, value: { sections, notes: notes.value, noteMode } };
}
