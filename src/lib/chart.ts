// A song's chart: an ordered list of sections, each lasting a number of bars. A section is a part of the song (Intro,
// Verse, Chorus ...), a dynamic that tells the band how to play (All In, Build Up, Break ...), or a part together with a
// dynamic ("Verse 2 · All In", said as one cue). Bars are counted through the whole song from 1; the count-in has none.

/** How the dynamics are grouped in the list they are picked from. */
export const DYNAMIC_GROUPS = [
  { id: "energy", label: "Energy" },
  { id: "repeat", label: "Repeats" },
  { id: "key", label: "Key changes" },
] as const;

type DynamicGroup = (typeof DYNAMIC_GROUPS)[number]["id"];

export const SECTION_KINDS = [
  // Parts: where the song is.
  { id: "intro", label: "Intro" },
  { id: "verse", label: "Verse", numbered: true },
  { id: "prechorus", label: "Pre-Chorus", numbered: true },
  { id: "chorus", label: "Chorus", numbered: true },
  { id: "bridge", label: "Bridge" },
  { id: "interlude", label: "Interlude" },
  { id: "instrumental", label: "Instrumental" },
  { id: "refrain", label: "Refrain" },
  { id: "turnaround", label: "Turnaround" },
  { id: "breakdown", label: "Breakdown" },
  { id: "solo", label: "Solo" },
  { id: "drumsolo", label: "Drum Solo" },
  { id: "basssolo", label: "Bass Solo" },
  { id: "guitarsolo", label: "Guitar Solo" },
  { id: "tag", label: "Tag" },
  { id: "shorttag", label: "Short Tag" },
  { id: "longtag", label: "Long Tag" },
  { id: "outro", label: "Outro" },
  { id: "ending", label: "Ending" },
  { id: "bigending", label: "Big Ending" },
  { id: "end", label: "End" },
  // Free parts have no fixed number of bars and no tempo to follow, so the chart ends where one starts.
  { id: "worship", label: "Worship (free)", free: true },
  // Dynamics: how the band plays. Said together with a part ("Verse 2, all in"), or as a section of their own.
  { id: "allin", label: "All In", group: "energy" },
  { id: "buildup", label: "Build Up", group: "energy" },
  { id: "slowlybuild", label: "Slowly Build", group: "energy" },
  { id: "swell", label: "Swell", group: "energy" },
  { id: "softly", label: "Softly", group: "energy" },
  { id: "hits", label: "Hits", group: "energy" },
  { id: "break", label: "Break", group: "energy" },
  { id: "again", label: "Again", group: "repeat" },
  { id: "repeat", label: "Repeat", group: "repeat" },
  { id: "lasttime", label: "Last Time", group: "repeat" },
  { id: "keychange", label: "Key Change", group: "key" },
  { id: "keychangeup", label: "Key Change Up", group: "key" },
  { id: "keychangedown", label: "Key Change Down", group: "key" },
] as const satisfies readonly { id: string; label: string; free?: boolean; numbered?: boolean; group?: DynamicGroup }[];

export type SectionKind = (typeof SECTION_KINDS)[number]["id"];

/** The parts, in the order they are offered. */
export const PART_KINDS = SECTION_KINDS.filter((k) => !("group" in k));

/** The dynamics of one group, in the order they are offered. */
export function dynamicKinds(group: DynamicGroup) {
  return SECTION_KINDS.filter((k) => "group" in k && k.group === group);
}

/** A dynamic (All In, Build Up ...) rather than a part of the song. */
export function isDynamicKind(value: unknown): value is SectionKind {
  return typeof value === "string" && SECTION_KINDS.some((k) => k.id === value && "group" in k);
}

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
 * The recordings that say a section's cue, as phrases of words. The name with its number is one recording ("verse-2" =
 * "Verse two", public/sounds/vocal-verse-2.wav) and the letter follows straight after it ("a"); a plain name is the single
 * word ("bridge"). The dynamic that goes with a part is a phrase of its own, said after a short breath: "Verse two A, all in".
 */
export function cuePhrases(say: { kind: string; number: number | null; variant: string; dynamic?: string }): string[][] {
  const max = MAX_SPOKEN_NUMBER[say.kind] ?? 0;
  const name = [say.number && say.number <= max ? `${say.kind}-${say.number}` : say.kind];
  if (isNumberedKind(say.kind) && say.variant) name.push(say.variant.toLowerCase());
  return say.dynamic ? [name, [say.dynamic]] : [name];
}

/**
 * Parts of the song's structure that come back and are told apart by a number and a letter (Verse 2A). The other parts
 * (Bridge, Solo, Tag ... Worship) and the dynamics are named, never numbered.
 */
export function isNumberedKind(kind: string): boolean {
  return SECTION_KINDS.some((k) => k.id === kind && "numbered" in k && k.numbered);
}

/** A free part (Worship): no bars, and the chart ends where it starts. */
export function isFreeKind(kind: string): boolean {
  return SECTION_KINDS.some((k) => k.id === kind && "free" in k && k.free);
}

export interface ChartSection {
  /** A part, or a dynamic when the section is only that ("Build Up"). */
  kind: string;
  /** Number of bars; 0 for a free part. */
  bars: number;
  /** "" or a letter from SECTION_VARIANTS. "A" (or no letter) starts a new number; B, C, D stay on the number before them. */
  variant?: string;
  /** "" or the dynamic that goes with the part ("All In" in "Verse 2 · All In"). A section that is a dynamic has no second one. */
  dynamic?: string;
}

export interface LaidOutSection extends ChartSection {
  /** The name, then the dynamic that goes with it: "Verse 2A · All In". */
  label: string;
  /** "Chorus 3" or "Verse 2A" when the part comes back later in the chart, otherwise just "Intro" (or the dynamic's name, "Build Up"). */
  name: string;
  /** The dynamic that goes with the part, or "". */
  dynamic: string;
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
    const name = number ? `${base} ${number}${variant}` : variant ? `${base} ${variant}` : base;
    const dynamic = !isDynamicKind(s.kind) && isDynamicKind(s.dynamic) ? s.dynamic : "";
    const label = dynamic ? `${name} · ${kindLabel(dynamic)}` : name;
    const free = isFreeKind(s.kind);
    const bars = free ? 0 : s.bars;
    const out: LaidOutSection = { ...s, variant, dynamic, bars, number, name, label, free, startBar: bar, endBar: bar + bars - 1 };
    bar += bars;
    return out;
  });
}

export function chartBars(sections: readonly ChartSection[] | undefined): number {
  return (sections ?? []).reduce((n, s) => n + (isFreeKind(s.kind) ? 0 : s.bars), 0);
}

/**
 * A section as a cue says it: the name as one phrase ("Chorus", "Verse 2", "Verse 2 A"), and the dynamic that goes with
 * it right after ("Verse 2, all in"). `lines` is what the screen shows: one line for each.
 */
export interface CueSay {
  kind: string;
  number: number | null;
  variant: string;
  dynamic: string;
  lines: string[];
}

/** What the spoken cue does on one bar of the song. */
export interface BarCue {
  /** Says the name of the section that is coming, on beat 1. */
  say?: CueSay;
  /** Counts the beats out loud ("1 2 3 4"). With `say` on the same bar, the word takes beat 1 and the count follows it. */
  count?: boolean;
}

/** The spoken cues of a chart (by song bar), plus the bar after which the chart is over. */
export interface CuePlan {
  bars: Map<number, BarCue>;
  /**
   * The first section, which the count-in leads into. The count-in says its name first, so a song that starts somewhere
   * else is counted in right: in place of "Intro" in two bars ("Verse, 2, 1 2 3 4"), and in one bar before the beats
   * that are left ("Verse, 3, 4"). Null when nothing is spoken.
   */
  opening: CueSay | null;
  endBar: number;
  /** The chart ends in a free part (Worship): the guide switches itself off there instead of moving to another song. */
  endsFree: boolean;
}

/** How a section is said as a cue (also before a part on the Practice page). */
export function cueSay(section: LaidOutSection): CueSay {
  return {
    kind: section.kind,
    number: section.number,
    variant: section.variant ?? "",
    dynamic: section.dynamic,
    lines: section.dynamic ? [section.name, kindLabel(section.dynamic)] : [section.name],
  };
}

/**
 * Plan the spoken cue that leads into every section after the first, like the count-in leads into the song:
 * two bars before it the name is said (with its dynamic, "Verse 2, all in"), and in the bar right before it the
 * beats are counted, also with a count-in of three or four bars (only the count-in into the song is that long). With a
 * one-bar count-in setting there is a single bar that does both. The first section has no
 * cue of its own: the count-in leads into it (and names it, see `opening`). When the two bars aren't free (the section
 * before is a single bar, so its own cue still has them), the cue shrinks to that single bar too: "All in, 2, 3, 4".
 * So every section is named, and no two cues share a bar. `spoken: false` plans no words, only where the chart ends.
 */
export function buildCuePlan(layout: readonly LaidOutSection[], countInBars: number, spoken: boolean): CuePlan {
  const bars = new Map<number, BarCue>();
  if (spoken) {
    let used = 0; // the last bar that already carries a cue (bar 0 = none yet)
    for (const section of layout.slice(1)) {
      const say = cueSay(section);
      const before = section.startBar - 1;
      if (before <= used) continue; // can't happen with sections of one bar or more, kept as a guard
      if (countInBars >= 2 && before - 1 > used) {
        bars.set(before - 1, { say });
        bars.set(before, { count: true });
      } else {
        bars.set(before, { say, count: true });
      }
      used = before;
    }
  }
  const first = layout[0];
  const last = layout[layout.length - 1];
  return { bars, opening: spoken && first ? cueSay(first) : null, endBar: last ? last.endBar : 0, endsFree: !!last?.free };
}

/** The section a bar belongs to and how far into it (1-based), or null before the chart / after its last bar. */
export function sectionAtBar(layout: readonly LaidOutSection[], bar: number): { section: LaidOutSection; barInSection: number } | null {
  for (const section of layout) {
    if (bar >= section.startBar && bar <= section.endBar) return { section, barInSection: bar - section.startBar + 1 };
  }
  return null;
}
