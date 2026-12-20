// Bar notes: a note belongs to a bar and stays on screen until the next note.
// The count-in has its own note, stored as bar 0: it shows from the start of the spoken cue
// ("Intro, 2, 1 2 3 4") until bar 1 begins.

export const COUNT_IN_BAR = 0;

export interface BarNote {
  bar: number;
  text: string;
}

/** The note in effect at `bar` (1 or higher): the last note at or before it, or null before the first note. */
export function noteAtBar(notes: readonly BarNote[] | undefined, bar: number): BarNote | null {
  let found: BarNote | null = null;
  for (const n of notes ?? []) {
    if (n.bar >= 1 && n.bar <= bar && (!found || n.bar > found.bar)) found = n;
  }
  return found;
}

/** The first note after `bar` (use COUNT_IN_BAR during the count-in), so it can be read before its bar arrives. */
export function nextNoteAfter(notes: readonly BarNote[] | undefined, bar: number): BarNote | null {
  let found: BarNote | null = null;
  for (const n of notes ?? []) {
    if (n.bar >= 1 && n.bar > bar && (!found || n.bar < found.bar)) found = n;
  }
  return found;
}

/** The note written for the count-in, if any. */
export function countInNote(notes: readonly BarNote[] | undefined): BarNote | null {
  return (notes ?? []).find((n) => n.bar === COUNT_IN_BAR) ?? null;
}
