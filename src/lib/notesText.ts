// A song's chart and bar notes as plain text, to copy or share (a page of notes for learning the song):
//
//   Song title (120 BPM | 4/4 TS):
//
//   Intro 1 - hats only
//   Verse 1
//   Chorus 1 - crash on 1, fill into the verse
//
// One line per section, named as on the chart without its dynamic, then the bar notes inside it joined with commas. The
// lines come in blocks of about four, each ending where a round of the song does (see `blocks`).

import { layoutChart, type ChartSection } from "./chart";
import { formatBpm, sigLabel } from "./music";
import { COUNT_IN_BAR, type BarNote } from "./notes";

export interface NotesTextSong {
  title: string;
  bpm: number;
  timeSignature: number;
  beatUnit: number;
  sections?: readonly ChartSection[];
  notes?: readonly BarNote[];
  /** "manual": the notes are tapped through one after another, in order, not pinned to bars (the chart is kept, unused). */
  noteMode?: string;
}

interface Line {
  text: string;
  kind: string;
  variant: string;
}

/** A block has about this many lines, */
const BLOCK_LINES = 4;
/** ends early where a round of the song does once it has this many, */
const ROUND_LINES = 3;
/** and runs on past BLOCK_LINES to the end of the round, but never past this many. */
const MAX_LINES = 6;

/** A round of the song ends after a Chorus, and a new one starts at an Intro or an Interlude. */
const ROUND_ENDS = new Set(["chorus"]);
const ROUND_STARTS = new Set(["intro", "interlude"]);

/** The next piece of the same part (the "B" after "Verse 2A"), which stays with it. */
function sameRound(prev: Line, line: Line): boolean {
  return line.kind === prev.kind && ["B", "C", "D"].includes(line.variant);
}

/** Whether a round of the song ends before line `i` (also at the end of the song). */
function roundEndsBefore(lines: readonly Line[], i: number): boolean {
  if (i >= lines.length) return true;
  const prev = lines[i - 1];
  const line = lines[i];
  if (sameRound(prev, line)) return false;
  return ROUND_ENDS.has(prev.kind) || ROUND_STARTS.has(line.kind);
}

/**
 * The lines in blocks: a block ends where a round of the song does once it has ROUND_LINES, otherwise after
 * BLOCK_LINES, unless the round ends within MAX_LINES: then it runs on to finish it.
 */
function blocks(lines: readonly Line[]): Line[][] {
  const out: Line[][] = [];
  let block: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    const n = block.length;
    let end = n >= MAX_LINES || (n >= ROUND_LINES && roundEndsBefore(lines, i));
    if (!end && n >= BLOCK_LINES) {
      end = true;
      for (let j = i + 1; j <= i + MAX_LINES - n; j++) if (roundEndsBefore(lines, j)) end = false;
    }
    if (end) {
      out.push(block);
      block = [];
    }
    block.push(lines[i]);
  }
  if (block.length) out.push(block);
  return out;
}

const withNotes = (name: string, notes: readonly BarNote[]) => {
  const texts = notes.map((n) => n.text.trim()).filter(Boolean);
  return texts.length ? `${name} - ${texts.join(", ")}` : name;
};

/** One song as text; `number` is its place in a setlist ("1. Gloria"). */
export function songNotesText(song: NotesTextSong, number?: number): string {
  const place = number ? `${number}. ` : "";
  const heading = `${place}${song.title.trim()} (${formatBpm(song.bpm)} BPM | ${sigLabel(song.timeSignature, song.beatUnit)} TS):`;
  const notes = [...(song.notes ?? [])].sort((a, b) => a.bar - b.bar);
  const layout = song.noteMode === "manual" ? [] : layoutChart(song.sections);
  const lines: Line[] = [];
  const countIn = notes.filter((n) => n.bar === COUNT_IN_BAR);
  if (countIn.length) lines.push({ text: withNotes("Count-in", countIn), kind: "", variant: "" });
  if (layout.length) {
    layout.forEach((s, i) => {
      // A note past the end of the chart goes with its last section (a free part at the end has no bars of its own).
      const last = i === layout.length - 1;
      const inside = notes.filter((n) => n.bar >= s.startBar && (last || n.bar <= s.endBar));
      lines.push({ text: withNotes(s.name, inside), kind: s.kind, variant: s.variant ?? "" });
    });
  } else {
    // No chart (or the notes are tapped through): the notes in their order, one to a line.
    for (const n of notes) if (n.bar !== COUNT_IN_BAR && n.text.trim()) lines.push({ text: n.text.trim(), kind: "", variant: "" });
  }
  if (!lines.length) return heading;
  return [heading, ...blocks(lines).map((b) => b.map((l) => l.text).join("\n"))].join("\n\n");
}

/** Every song of a setlist as text, numbered in its order. */
export function setlistNotesText(songs: readonly NotesTextSong[]): string {
  return songs.map((song, i) => songNotesText(song, i + 1)).join("\n\n\n");
}
