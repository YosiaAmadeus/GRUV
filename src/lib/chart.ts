// A song's chart: an ordered list of sections (Intro, Verse, Chorus ...), each lasting a number of bars.
// Bars are counted through the whole song from 1; the count-in has no bar number.

export const SECTION_KINDS = [
  { id: "intro", label: "Intro" },
  { id: "verse", label: "Verse", numbered: true },
  { id: "prechorus", label: "Pre-Chorus", numbered: true },
  { id: "chorus", label: "Chorus", numbered: true },
  { id: "bridge", label: "Bridge" },
  { id: "interlude", label: "Interlude" },
  { id: "instrumental", label: "Instrumental" },
  { id: "solo", label: "Solo" },
  { id: "break", label: "Break" },
  { id: "breakdown", label: "Breakdown" },
  { id: "turnaround", label: "Turnaround" },
  { id: "refrain", label: "Refrain" },
  { id: "buildup", label: "Build Up" },
  { id: "slowlybuild", label: "Slowly Build" },
  { id: "softly", label: "Softly" },
  { id: "hits", label: "Hits" },
  { id: "allin", label: "All In" },
  { id: "again", label: "Again" },
  { id: "repeat", label: "Repeat" },
  { id: "lasttime", label: "Last Time" },
  { id: "tag", label: "Tag" },
  { id: "shorttag", label: "Short Tag" },
  { id: "longtag", label: "Long Tag" },
  { id: "keychange", label: "Key Change" },
  { id: "keychangeup", label: "Key Change Up" },
  { id: "keychangedown", label: "Key Change Down" },
  { id: "bigending", label: "Big Ending" },
  { id: "ending", label: "Ending" },
  { id: "end", label: "End" },
  { id: "outro", label: "Outro" },
  // Free parts have no fixed number of bars and no tempo to follow, so the chart ends where one starts.
  { id: "worship", label: "Worship (free)", free: true },
  { id: "drumsolo", label: "Drum Solo" },
  { id: "basssolo", label: "Bass Solo" },
  { id: "guitarsolo", label: "Guitar Solo" },
] as const satisfies readonly { id: string; label: string; free?: boolean; numbered?: boolean }[];

export type SectionKind = (typeof SECTION_KINDS)[number]["id"];

/** Letters that tell apart the parts of one numbered section: Verse 2A, Verse 2B. */
export const SECTION_VARIANTS = ["A", "B", "C", "D"] as const;

export function isSectionKind(value: unknown): value is SectionKind {
  return typeof value === "string" && SECTION_KINDS.some((k) => k.id === value);
}

export function isSectionVariant(value: unknown): value is "" | (typeof SECTION_VARIANTS)[number] {
  return value === "" || SECTION_VARIANTS.some((v) => v === value);
}

export function kindLabel(kind: string): string {
  return SECTION_KINDS.find((k) => k.id === kind)?.label ?? kind;
}

/** How many numbers each numbered part has a recording for ("Verse one" ... "Verse six"); a higher number is left out. */
export const MAX_SPOKEN_NUMBER: Record<string, number> = { verse: 6, prechorus: 4, chorus: 4 };

/**
 * The recordings that say a section's name, in order: the name with its number as one recording ("verse-2" = "Verse two",
 * public/sounds/vocal-verse-2.wav), then the letter if there is one ("a"). A plain name is the single word ("bridge").
 */
export function cuePhraseWords(say: { kind: string; number: number | null; variant: string }): string[] {
  const max = MAX_SPOKEN_NUMBER[say.kind] ?? 0;
  const words = [say.number && say.number <= max ? `${say.kind}-${say.number}` : say.kind];
  if (isNumberedKind(say.kind) && say.variant) words.push(say.variant.toLowerCase());
  return words;
}

/**
 * Parts of the song's structure that come back and are told apart by a number and a letter (Verse 2A). The others
 * (Bridge, Solo, Break, Tag ... Worship) are dynamics and cues: they are named, never numbered.
 */
export function isNumberedKind(kind: string): boolean {
  return SECTION_KINDS.some((k) => k.id === kind && "numbered" in k && k.numbered);
}

/** A free part (Worship): no bars, and the chart ends where it starts. */
export function isFreeKind(kind: string): boolean {
  return SECTION_KINDS.some((k) => k.id === kind && "free" in k && k.free);
}

export interface ChartSection {
  kind: string;
  /** Number of bars; 0 for a free part. */
  bars: number;
  /** "" or a letter from SECTION_VARIANTS. "A" (or no letter) starts a new number; B, C, D stay on the number before them. */
  variant?: string;
}

export interface LaidOutSection extends ChartSection {
  /** "Chorus 3" or "Verse 2A" when the kind comes back later in the chart, otherwise just "Intro". */
  label: string;
  /** Which one of its kind this is (1, 2, 3 ...), or null when the kind appears only once. */
  number: number | null;
  /** First and last bar of the section, counted from 1 through the song. A free part has none (the end is before the start). */
  startBar: number;
  endBar: number;
  free: boolean;
}

/** Number the sections ("Verse 1, Verse 2") and work out which bars each one covers. */
export function layoutChart(sections: readonly ChartSection[] | undefined): LaidOutSection[] {
  const list = sections ?? [];
  // A section starts a new number unless it carries a letter after the first of its number (the "B" of "Verse 2B").
  const startsNumber = (s: ChartSection, seen: Set<string>) => !s.variant || s.variant === "A" || !seen.has(s.kind);
  const numbered = (s: ChartSection) => isNumberedKind(s.kind);
  const totals = new Map<string, number>();
  const counted = new Set<string>();
  for (const s of list) {
    if (!numbered(s)) continue;
    if (startsNumber(s, counted)) totals.set(s.kind, (totals.get(s.kind) ?? 0) + 1);
    counted.add(s.kind);
  }
  const seen = new Set<string>();
  const running = new Map<string, number>();
  let bar = 1;
  return list.map((s) => {
    const isNumbered = numbered(s);
    if (isNumbered && startsNumber(s, seen)) running.set(s.kind, (running.get(s.kind) ?? 0) + 1);
    if (isNumbered) seen.add(s.kind);
    const n = running.get(s.kind) ?? 1;
    const number = isNumbered && (totals.get(s.kind) ?? 0) > 1 ? n : null;
    const variant = isNumbered ? (s.variant ?? "") : "";
    const base = kindLabel(s.kind);
    const label = number ? `${base} ${number}${variant}` : variant ? `${base} ${variant}` : base;
    const free = isFreeKind(s.kind);
    const bars = free ? 0 : s.bars;
    const out: LaidOutSection = { ...s, variant, bars, number, label, free, startBar: bar, endBar: bar + bars - 1 };
    bar += bars;
    return out;
  });
}

export function chartBars(sections: readonly ChartSection[] | undefined): number {
  return (sections ?? []).reduce((n, s) => n + (isFreeKind(s.kind) ? 0 : s.bars), 0);
}

/** What the spoken cue does on one bar of the song. */
export interface BarCue {
  /** Says the name of the section that is coming on beat 1, as one phrase: "Chorus", "Verse 2", "Verse 2 A". */
  say?: { kind: string; number: number | null; variant: string; label: string };
  /** Counts the beats out loud ("1 2 3 4"). With `say` on the same bar, the word takes beat 1 and the count follows it. */
  count?: boolean;
}

/** The spoken cues of a chart (by song bar), plus the bar after which the chart is over. */
export interface CuePlan {
  bars: Map<number, BarCue>;
  endBar: number;
  /** The chart ends in a free part (Worship): the guide switches itself off there instead of moving to another song. */
  endsFree: boolean;
}

/**
 * Plan the spoken cue that leads into every section after the first, like the count-in leads into the song:
 * two bars before it the name is said, and in the bar right before it the beats are counted. With a one-bar
 * count-in setting there is a single bar that does both. The first section needs none (the count-in is its cue).
 * `spoken: false` plans no words, only where the chart ends.
 */
export function buildCuePlan(layout: readonly LaidOutSection[], countInBars: 1 | 2, spoken: boolean): CuePlan {
  const bars = new Map<number, BarCue>();
  if (spoken) {
    for (const section of layout.slice(1)) {
      const say = { kind: section.kind, number: section.number, variant: section.variant ?? "", label: section.label };
      const set = (bar: number, cue: BarCue) => {
        if (bar >= 1 && !bars.has(bar)) bars.set(bar, cue); // the section that comes first keeps a bar both want
      };
      if (countInBars === 1) {
        set(section.startBar - 1, { say, count: true });
      } else {
        set(section.startBar - 2, { say });
        set(section.startBar - 1, { count: true });
      }
    }
  }
  const last = layout[layout.length - 1];
  return { bars, endBar: last ? last.endBar : 0, endsFree: !!last?.free };
}

/** The section a bar belongs to and how far into it (1-based), or null before the chart / after its last bar. */
export function sectionAtBar(layout: readonly LaidOutSection[], bar: number): { section: LaidOutSection; barInSection: number } | null {
  for (const section of layout) {
    if (bar >= section.startBar && bar <= section.endBar) return { section, barInSection: bar - section.startBar + 1 };
  }
  return null;
}
