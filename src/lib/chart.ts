// A song's chart: an ordered list of sections, each lasting a number of bars. A section is a part of the song (Intro,
// Verse, Chorus ...), a dynamic that tells the band how to play (All In, Build Up, Break ...), or a part together with a
// dynamic ("Verse 2 · All In", said as one cue). Bars are counted through the whole song from 1; the count-in has none.

/** How the dynamics are grouped in the list they are picked from. */
export const DYNAMIC_GROUPS = [
  { id: "energy", label: "Energy" },
  { id: "stops", label: "Hits and stops" },
  { id: "feel", label: "Feel" },
  { id: "band", label: "Band" },
  { id: "repeat", label: "Repeats" },
  { id: "key", label: "Key changes" },
] as const;

type DynamicGroup = (typeof DYNAMIC_GROUPS)[number]["id"];

export const SECTION_KINDS = [
  // Parts: where the song is. The `numbered` ones are numbered when they come back (Intro 2, Verse 2), and the ones with
  // `letters` can be split into pieces: Intro A, Verse 2A.
  { id: "intro", label: "Intro", numbered: true, letters: true },
  { id: "verse", label: "Verse", numbered: true, letters: true },
  { id: "prechorus", label: "Pre-Chorus", numbered: true, letters: true },
  { id: "chorus", label: "Chorus", numbered: true, letters: true },
  { id: "bridge", label: "Bridge" },
  { id: "interlude", label: "Interlude" },
  { id: "instrumental", label: "Instrumental" },
  { id: "refrain", label: "Refrain" },
  { id: "turnaround", label: "Turnaround" },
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
  // The band thinned out, in any part ("Chorus 3, breakdown") or as a section of its own. A part until 2026-12-30: old
  // sections keep "breakdown" as their kind, which now reads as a section that is only this dynamic.
  { id: "breakdown", label: "Breakdown", group: "energy" },
  { id: "hits", label: "Hits", group: "stops" },
  { id: "accent", label: "Accent", group: "stops" },
  { id: "break", label: "Break", group: "stops" },
  { id: "hold", label: "Hold", group: "stops" },
  { id: "wait", label: "Wait", group: "stops" },
  // Only the feel changes: the click keeps the song's tempo.
  { id: "halftime", label: "Half Time", group: "feel" },
  { id: "doubletime", label: "Double Time", group: "feel" },
  { id: "drumsin", label: "Drums In", group: "band" },
  { id: "drumsout", label: "Drums Out", group: "band" },
  { id: "drumfill", label: "Drum Fill", group: "band" },
  { id: "bassin", label: "Bass In", group: "band" },
  { id: "bassout", label: "Bass Out", group: "band" },
  { id: "keysin", label: "Keys In", group: "band" },
  { id: "keysout", label: "Keys Out", group: "band" },
  { id: "vocalsin", label: "Vocals In", group: "band" },
  { id: "again", label: "Again", group: "repeat" },
  { id: "repeat", label: "Repeat", group: "repeat" },
  { id: "lasttime", label: "Last Time", group: "repeat" },
  { id: "keychange", label: "Key Change", group: "key" },
  { id: "keychangeup", label: "Key Change Up", group: "key" },
  { id: "keychangedown", label: "Key Change Down", group: "key" },
] as const satisfies readonly { id: string; label: string; free?: boolean; numbered?: boolean; letters?: boolean; group?: DynamicGroup }[];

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

/** Letters that split a part into pieces: Intro A and Intro B, Verse 2A and Verse 2B. */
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

/**
 * How many numbers each numbered part has a recording for ("Verse one" ... "Verse six"); a higher number is left out.
 * The pack has no "Intro two": its "Intro" is joined to the number from its own "Verse two".
 */
export const MAX_SPOKEN_NUMBER: Record<string, number> = { intro: 4, verse: 6, prechorus: 4, chorus: 4 };

/**
 * The recordings that say a section's cue, as phrases of words. The name with its number is one recording ("verse-2" =
 * "Verse two", public/sounds/vocal-verse-2.wav) and the letter follows straight after it ("a"), also after a name with no
 * number ("intro", "a"); a plain name is the single word ("bridge"). The dynamic that goes with a part is a phrase of its
 * own, said after a short breath: "Verse two A, all in".
 */
export function cuePhrases(say: { kind: string; number: number | null; variant: string; dynamic?: string }): string[][] {
  const max = MAX_SPOKEN_NUMBER[say.kind] ?? 0;
  const name = [say.number && say.number <= max ? `${say.kind}-${say.number}` : say.kind];
  if (isLetteredKind(say.kind) && say.variant) name.push(say.variant.toLowerCase());
  return say.dynamic ? [name, [say.dynamic]] : [name];
}

/**
 * Parts of the song's structure that come back and are told apart by a number (Intro 2, Verse 2). The other parts
 * (Bridge, Solo, Tag ... Worship) and the dynamics are named, never numbered.
 */
export function isNumberedKind(kind: string): boolean {
  return SECTION_KINDS.some((k) => k.id === kind && "numbered" in k && k.numbered);
}

/** Parts that a letter (A to D) can split into pieces: Intro A, Verse 2A. The numbered parts. */
export function isLetteredKind(kind: string): boolean {
  return SECTION_KINDS.some((k) => k.id === kind && "letters" in k && k.letters);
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
  /**
   * "" or a letter from SECTION_VARIANTS, on a numbered part. "A" (or no letter) starts a new number; B, C, D stay on
   * the number before them, so "Intro A, Intro B" is one intro in two pieces.
   */
  variant?: string;
  /** "" or the dynamic that goes with the part ("All In" in "Verse 2 · All In"). A section that is a dynamic has no second one. */
  dynamic?: string;
  /**
   * Whether the cue into this section counts the bar before it ("Chorus 1", then "1 2 3 4"; with only that bar, "Chorus
   * 1, 2, 3, 4"). False: only the name is said. Unset counts, as every cue did before this could be turned off.
   */
  count?: boolean;
}

export interface LaidOutSection extends ChartSection {
  /** The name, then the dynamic that goes with it: "Verse 2A · All In". */
  label: string;
  /**
   * "Chorus 3" or "Verse 2A" when the part comes back later in the chart, otherwise just "Intro" or "Intro A" (or the
   * dynamic's name, "Build Up").
   */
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
    const variant = isLetteredKind(s.kind) ? (s.variant ?? "") : "";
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
  /** With `say`: the bars, this one first, until the section starts. 2 when the next bar counts; 1 when unset. */
  room?: number;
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
 * Plan the spoken cue that leads into every section after the first, like the count-in leads into the song, in two
 * bars whatever the count-in's length (that setting is only for the count-in into the song): the name two bars before
 * it (with its dynamic, "Verse 2, all in"), then "1 2 3 4" in the bar right before. With the section's count off only
 * the name is said, and it leaves the bar right before to the next section's cue: a one-bar Break then has the next
 * section counted in over it ("Break" | "Chorus 1" | 1 2 3 4). The first section has no cue of its own: the count-in
 * leads into it (and names it, see `opening`). When the bar two before isn't free (the cue before still has it, after a
 * one-bar section), the cue takes only the bar right before: "All in, 2, 3, 4". So every section is named, and no two
 * cues share a bar. `spoken: false` plans no words, only where the chart ends.
 */
export function buildCuePlan(layout: readonly LaidOutSection[], spoken: boolean): CuePlan {
  const bars = new Map<number, BarCue>();
  if (spoken) {
    let used = 0; // the last bar that already carries a cue (bar 0 = none yet)
    for (let k = 1; k < layout.length; k++) {
      const section = layout[k];
      const say = cueSay(section);
      const before = section.startBar - 1;
      if (before <= used) continue; // can't happen with sections of one bar or more, kept as a guard
      const count = section.count !== false;
      if (before - 1 > used) {
        bars.set(before - 1, count ? { say, room: 2 } : { say });
        if (count) bars.set(before, { count: true });
        used = count ? before : before - 1;
      } else {
        bars.set(before, count ? { say, count: true } : { say });
        used = before;
      }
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
