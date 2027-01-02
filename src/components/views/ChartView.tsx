"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, FileText, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { NotesTextDialog } from "@/components/app/NotesTextDialog";
import { SortableList, SortableRow } from "@/components/app/Sortable";
import { LibraryGate, PageHeader } from "@/components/app/PageBits";
import { Button, buttonClass } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import {
  DYNAMIC_GROUPS,
  PART_KINDS,
  SECTION_VARIANTS,
  dynamicKinds,
  isDynamicKind,
  isFreeKind,
  isLetteredKind,
  layoutChart,
  type ChartSection,
  type LaidOutSection,
} from "@/lib/chart";
import { formatBpm, formatDuration, meterInfo, sigLabel } from "@/lib/music";
import { COUNT_IN_BAR } from "@/lib/notes";
import { songNotesText } from "@/lib/notesText";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { toast } from "@/lib/store/toast";
import type { Track } from "@/lib/types";
import { cn } from "@/lib/cn";
import { LIMITS, type NoteInput, type NoteMode } from "@/lib/validation";

/** What the song uses: the chart and the notes pinned inside it, only the chart, or only bar notes. */
type Use = "both" | "chart" | "notes";

interface SectionRow {
  key: number;
  /** A part (Verse, Chorus ...), or "" for a section that is only a dynamic. */
  part: string;
  /** "" or a letter: Verse 2 + "A" = Verse 2A. */
  variant: string;
  /** "" or a dynamic: said with the part ("Verse 2, all in"), or the whole section when there is no part. */
  dynamic: string;
  bars: string;
  /** Whether its cue counts "1 2 3 4" after the name (see ChartSection.count). */
  count: boolean;
}
interface NoteRow {
  key: number;
  /** The section the note sits in, or null for a note counted from the start of the song (and for tapped notes). */
  section: number | null;
  /** The bar inside its section when it sits in one; otherwise the bar of the song. */
  bar: string;
  text: string;
  /** What is being typed in the bar box of a note inside a section (a bar of the song), until it is checked on leaving the box. */
  draft?: string;
}

let nextKey = 1;

const toInt = (value: string): number | null => (/^\d+$/.test(value.trim()) ? Number(value) : null);
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const isFree = (r: SectionRow) => isFreeKind(r.part);
/** A row with neither a part nor a dynamic has nothing to show or say yet. */
const isEmptySection = (r: SectionRow) => !r.part && !r.dynamic;
const EMPTY_SECTION = "A marked section has no part and no dynamic. Pick one of the two, or both.";
/** Bars of a row as far as they can be read, so the preview keeps working while a field is being typed in. */
const previewBars = (r: SectionRow) => (isFree(r) ? 0 : Math.min(LIMITS.sectionBarsMax, Math.max(1, toInt(r.bars) ?? 1)));
/** The section as it is saved: a part with its dynamic, or a dynamic on its own (then the dynamic is the section's kind). */
const toSection = (r: SectionRow, bars: number): ChartSection =>
  r.part
    ? { kind: r.part, variant: r.variant, dynamic: r.dynamic, bars, count: r.count }
    : { kind: r.dynamic, variant: "", dynamic: "", bars, count: r.count };
const layoutOf = (rows: SectionRow[]): LaidOutSection[] => layoutChart(rows.map((r) => toSection(r, previewBars(r))));
/** "8 bars · 9–16", or "1 bar · 37". */
const barSpan = (l: LaidOutSection) => `${l.bars} bar${l.bars === 1 ? "" : "s"} · ${l.startBar === l.endBar ? l.startBar : `${l.startBar}–${l.endBar}`}`;

const sectionRows = (track: Track): SectionRow[] =>
  (track.sections ?? []).map((s: ChartSection) => {
    const alone = isDynamicKind(s.kind); // a dynamic with no part ("Build Up")
    return {
      key: nextKey++,
      part: alone ? "" : s.kind,
      variant: s.variant ?? "",
      dynamic: alone ? s.kind : (s.dynamic ?? ""),
      bars: String(s.bars || 8),
      count: s.count !== false,
    };
  });

/** Notes counted from the start of the song, as stored. In a song with a chart they are moved into the section they fall in. */
function noteRows(track: Track): NoteRow[] {
  return (track.notes ?? [])
    .filter((n) => n.bar !== COUNT_IN_BAR)
    .map((n) => ({
      key: nextKey++,
      section: null,
      bar: String(n.bar),
      text: n.text,
    }));
}

/** Move notes counted from the song's start into the sections they fall in (those outside the chart stay as they are). */
function placeInSections(notes: NoteRow[], sections: SectionRow[]): NoteRow[] {
  const layout = layoutOf(sections);
  return notes.map((n) => {
    const bar = n.section === null ? toInt(n.bar) : null;
    if (bar === null) return n;
    const i = layout.findIndex((l) => !l.free && bar >= l.startBar && bar <= l.endBar);
    return i < 0
      ? n
      : {
          ...n,
          section: sections[i].key,
          bar: String(bar - layout[i].startBar + 1),
        };
  });
}

/** The reverse: every note counted from the start of the song again. */
function takeOutOfSections(notes: NoteRow[], sections: SectionRow[]): NoteRow[] {
  const layout = layoutOf(sections);
  return notes.map((n) => {
    if (n.section === null) return n;
    const i = sections.findIndex((s) => s.key === n.section);
    const at = toInt(n.bar);
    return i < 0 || at === null ? { ...n, section: null } : { ...n, section: null, bar: String(layout[i].startBar + at - 1) };
  });
}

function Editor({ track }: { track: Track }) {
  const save = useLibrary((s) => s.saveTrackChart);
  const pending = useLibrary((s) => s.pending);
  // The song can start playing while this page is open (from the mini player, or the setlist moving on to it). Its chart
  // can't change under the running click, so the whole editor is locked until the metronome stops (what was typed stays).
  const locked = usePlayer((s) => s.playing && s.currentTrackId === track.id);
  // The sections and the notes pinned inside them are built together, so the notes know which section they belong to.
  const [initial] = useState(() => {
    const rows = sectionRows(track);
    const flat = noteRows(track);
    return {
      rows,
      notes: track.noteMode === "manual" || !rows.length ? flat : placeInSections(flat, rows),
    };
  });
  const [sections, setSections] = useState<SectionRow[]>(initial.rows);
  const [countIn, setCountIn] = useState(() => track.notes?.find((n) => n.bar === COUNT_IN_BAR)?.text ?? "");
  const [mode, setMode] = useState<NoteMode>(track.noteMode === "manual" ? "manual" : "auto");
  const [use, setUse] = useState<Use>(() => {
    const hasSections = !!track.sections?.length;
    const hasNotes = !!track.notes?.length;
    return hasSections && !hasNotes ? "chart" : !hasSections && hasNotes ? "notes" : "both";
  });
  const [notes, setNotes] = useState<NoteRow[]>(initial.notes);
  const [error, setError] = useState<string | null>(null);
  const manual = mode === "manual";
  const withChart = !manual && use !== "notes";
  const withNotes = manual || use !== "chart";
  const inSections = withChart && use === "both";

  const layout = layoutOf(sections);
  const emptySections = withChart && sections.some(isEmptySection);
  const meter = meterInfo(track.timeSignature, track.beatUnit);
  const totalBars = layout.filter((l) => !l.free).reduce((n, l) => n + l.bars, 0);
  const seconds = totalBars * ((meter.totalEighths * 60) / track.bpm / meter.eighthsPerBpmBeat);
  const endsFree = sections.length > 0 && isFree(sections[sections.length - 1]);

  // Where a note really lands in the song, or null while it can't be worked out (an empty field, a bar outside its section).
  const songBar = (n: NoteRow): number | null => {
    if (n.draft !== undefined) return null;
    const at = toInt(n.bar);
    if (at === null || at < 1) return null;
    if (n.section === null) return at <= LIMITS.noteBarMax ? at : null;
    const i = sections.findIndex((s) => s.key === n.section);
    return i < 0 || at > layout[i].bars ? null : layout[i].startBar + at - 1;
  };
  const shown = withNotes ? notes : [];

  // A note can't be empty, can't sit outside its section, and a bar can only have one note. Problems are marked and block saving.
  const hasEmptyNote = shown.some((r) => !clean(r.text));
  const outside = new Set<number>(
    manual
      ? []
      : shown.filter((r) => r.section !== null && (r.draft !== undefined || (toInt(r.bar) !== null && songBar(r) === null))).map((r) => r.key),
  );
  const duplicateBars = new Set<number>();
  if (!manual) {
    const seenBars = new Set<number>();
    for (const r of shown) {
      const bar = songBar(r);
      if (bar === null || !clean(r.text)) continue;
      if (seenBars.has(bar)) duplicateBars.add(bar);
      seenBars.add(bar);
    }
  }
  const isDuplicate = (r: NoteRow) => {
    const bar = songBar(r);
    return bar !== null && duplicateBars.has(bar);
  };

  // What saving will throw away, said out loud under the choice so nothing disappears by surprise.
  const realNotes = notes.filter((r) => clean(r.text)).length + (clean(countIn) ? 1 : 0);
  const losing = manual
    ? ""
    : use === "chart" && realNotes > 0
      ? `Saving removes the ${realNotes} note${realNotes === 1 ? "" : "s"} of this song.`
      : use === "notes" && sections.length > 0
        ? `Saving removes the ${sections.length} section${sections.length === 1 ? "" : "s"} of the chart.`
        : "";

  function chooseMode(next: NoteMode) {
    if (next === mode) return;
    setMode(next);
    if (next === "manual") {
      // Keep the order they play in.
      const flat = takeOutOfSections(notes, sections);
      setNotes(flat.slice().sort((a, b) => (toInt(a.bar) ?? 0) - (toInt(b.bar) ?? 0)));
      return;
    }
    // Back to bars: keep the bar numbers when they make sense, otherwise number the notes 1, 2, 3 ...
    const bars = notes.map((r) => r.bar.trim());
    const usable = bars.every((b) => /^\d+$/.test(b) && Number(b) >= 1) && new Set(bars).size === bars.length;
    const flat = usable ? notes : notes.map((r, i) => ({ ...r, bar: String(i + 1) }));
    setNotes(use === "notes" ? flat : placeInSections(flat, sections));
  }

  function chooseUse(next: Use) {
    if (next === use) return;
    setUse(next);
    // Notes pinned inside sections count from the song's start when the chart is gone; coming back, they find their sections again.
    if (next === "notes") setNotes((all) => takeOutOfSections(all, sections));
    else if (use === "notes") setNotes((all) => placeInSections(all, sections));
  }

  const reorderNotes = (order: (string | number)[]) =>
    setNotes((all) => order.map((key) => all.find((n) => n.key === key)).filter((n): n is NoteRow => !!n));

  // A free part (Worship) ends the chart, so it can only be the last one.
  const freeOnlyLast = (rows: SectionRow[]) => rows.every((r, i) => !isFree(r) || i === rows.length - 1);
  function changeSections(next: SectionRow[]) {
    if (!freeOnlyLast(next)) {
      toast.error("A free part (Worship) has to be the last part of the chart.");
      return;
    }
    setSections(next);
  }
  const editSection = (key: number, patch: Partial<SectionRow>) => {
    const row = sections.find((r) => r.key === key);
    if (!row) return;
    const merged = { ...row, ...patch };
    if (patch.part !== undefined) {
      if (!isLetteredKind(patch.part)) merged.variant = ""; // only Intro, Verse, Pre-Chorus and Chorus take a letter
      if (isFreeKind(patch.part)) {
        // A free part has no bars, so notes pinned inside it have nowhere to go.
        const held = notes.filter((n) => n.section === key).length;
        if (!freeOnlyLast(sections.map((r) => (r.key === key ? merged : r))))
          return toast.error("A free part (Worship) has to be the last part of the chart.");
        if (held) toast.info(`The ${held} note${held === 1 ? "" : "s"} in this part were removed, because a free part has no bars.`);
        setNotes((all) => all.filter((n) => n.section !== key));
      } else if (!toInt(merged.bars)) {
        merged.bars = "8";
      }
    }
    setSections((all) => all.map((r) => (r.key === key ? merged : r)));
  };
  const reorderSections = (order: (string | number)[]) =>
    changeSections(order.map((key) => sections.find((r) => r.key === key)).filter((r): r is SectionRow => !!r));
  const removeSection = (key: number) => {
    const held = notes.filter((n) => n.section === key).length;
    if (held) toast.info(`Removed with its ${held} note${held === 1 ? "" : "s"}.`);
    setNotes((all) => all.filter((n) => n.section !== key));
    setSections((all) => all.filter((r) => r.key !== key));
  };
  const addSection = () => {
    const last = sections[sections.length - 1];
    // Verse and Chorus are the most common, so a new row starts as the other of the two.
    const part = !last ? "intro" : last.part === "verse" ? "chorus" : "verse";
    setSections((all) => [
      ...all,
      {
        key: nextKey++,
        part,
        variant: "",
        dynamic: "",
        bars: last && !isFree(last) ? last.bars : "8",
        count: true,
      },
    ]);
  };

  const editNote = (key: number, patch: Partial<NoteRow>) => setNotes((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // A bar that is already taken moves on to the next free bar of the same place (its section, or the song), and flat notes stay in bar order.
  function settleBar(key: number) {
    const row = notes.find((r) => r.key === key);
    const wanted = row ? toInt(row.bar) : null;
    if (!row || wanted === null) return;
    const limit = row.section === null ? LIMITS.noteBarMax : (layout[sections.findIndex((s) => s.key === row.section)]?.bars ?? 0);
    const taken = new Set(notes.filter((r) => r.key !== key && r.section === row.section && toInt(r.bar) !== null).map((r) => Number(r.bar)));
    let bar = wanted;
    while (taken.has(bar) && bar < limit) bar++;
    if (taken.has(bar) || bar > limit) return; // no free bar left; the warning stays and Save stays off
    if (bar !== wanted) toast.info(`Bar ${wanted} already has a note, so this one moved to bar ${bar}.`);
    const order = (r: NoteRow) => (r.section === row.section && toInt(r.bar) !== null ? Number(r.bar) : Infinity);
    setNotes((all) => {
      const moved = all.map((r) => (r.key === key ? { ...r, bar: String(bar) } : r));
      return row.section === null ? moved.slice().sort((a, b) => order(a) - order(b)) : moved;
    });
  }
  // A note inside a section shows the bar of the song (17, 18 ...). Leaving the box checks it is inside the section; a taken bar moves on to the next free one.
  function settleSectionBar(key: number) {
    const row = notes.find((r) => r.key === key);
    const i = row ? sections.findIndex((s) => s.key === row.section) : -1;
    if (!row || row.draft === undefined || i < 0) return;
    const { startBar, endBar } = layout[i];
    const typed = toInt(row.draft);
    if (typed === null || typed < startBar || typed > endBar) return; // stays marked until it is fixed
    const taken = new Set(notes.filter((r) => r.key !== key && r.section === row.section && r.draft === undefined).map((r) => toInt(r.bar)));
    let bar = typed;
    while (taken.has(bar - startBar + 1) && bar < endBar) bar++;
    if (taken.has(bar - startBar + 1))
      return editNote(key, {
        draft: undefined,
        bar: String(typed - startBar + 1),
      }); // no free bar: shown as a duplicate
    if (bar !== typed) toast.info(`Bar ${typed} already has a note, so this one moved to bar ${bar}.`);
    editNote(key, { draft: undefined, bar: String(bar - startBar + 1) });
  }
  const addNote = (section: number | null) => {
    let bar = 1;
    const here = notes.filter((r) => r.section === section);
    if (section === null) bar = here.length ? Math.max(...here.map((r) => toInt(r.bar) ?? 0)) + 1 : 1;
    else {
      const taken = new Set(here.map((r) => toInt(r.bar)));
      const limit = layout[sections.findIndex((s) => s.key === section)]?.bars ?? 0;
      while (taken.has(bar) && bar < limit) bar++;
    }
    setNotes((all) => [
      ...all,
      {
        key: nextKey++,
        section,
        bar: String(Math.min(bar, LIMITS.noteBarMax)),
        text: "",
      },
    ]);
  };

  /** The sections as they will be saved, or what is wrong with them. */
  function readSections(): { ok: true; sections: ChartSection[] } | { ok: false; error: string } {
    const out: ChartSection[] = [];
    let total = 0;
    for (const r of sections) {
      if (isEmptySection(r)) return { ok: false, error: EMPTY_SECTION };
      if (isFree(r)) {
        out.push(toSection(r, 0));
        continue;
      }
      const bars = toInt(r.bars);
      if (bars === null || bars < 1 || bars > LIMITS.sectionBarsMax)
        return {
          ok: false,
          error: `Each section needs 1 to ${LIMITS.sectionBarsMax} bars.`,
        };
      total += bars;
      out.push(toSection(r, bars));
    }
    if (total > LIMITS.chartBarsMax)
      return {
        ok: false,
        error: `A chart can have up to ${LIMITS.chartBarsMax} bars in total.`,
      };
    return { ok: true, sections: out };
  }

  /** The notes as they will be saved (counted from the start of the song), or what is wrong with them. */
  function readNotes(): { ok: true; notes: NoteInput[] } | { ok: false; error: string } {
    if (!withNotes) return { ok: true, notes: [] };
    const out: NoteInput[] = [];
    const countInText = clean(countIn);
    if (countInText) out.push({ bar: COUNT_IN_BAR, text: countInText });
    if (manual) {
      for (const r of notes) {
        const text = clean(r.text);
        if (text) out.push({ bar: out.length - (countInText ? 1 : 0) + 1, text });
      }
      return { ok: true, notes: out };
    }
    const seen = new Set<number>();
    for (const r of notes) {
      const text = clean(r.text);
      if (!text && !r.bar.trim()) continue;
      const bar = songBar(r);
      if (bar === null)
        return {
          ok: false,
          error:
            r.section === null ? `A note's bar must be a number from 1 to ${LIMITS.noteBarMax}.` : "A note's bar has to fall inside its section.",
        };
      if (!text) continue; // a bar with no text is the same as no note
      if (seen.has(bar)) return { ok: false, error: `Bar ${bar} has more than one note.` };
      seen.add(bar);
      out.push({ bar, text });
    }
    return { ok: true, notes: out };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (locked) return;
    // A song that is tapped through keeps its chart for later; "notes only" has no chart to keep.
    const s = !manual && use === "notes" ? ({ ok: true, sections: [] as ChartSection[] } as const) : readSections();
    if (!s.ok) return setError(s.error);
    const n = readNotes();
    if (!n.ok) return setError(n.error);
    setError(null);
    const ok = await save(track.id, {
      sections: s.sections,
      notes: n.notes,
      noteMode: mode,
    });
    if (!ok) return;
    // What the choice left out is gone now.
    if (!manual && use === "notes") setSections([]);
    if (!withNotes) {
      setNotes([]);
      setCountIn("");
    }
  }

  const noteInput = (r: NoteRow, i: number, opts: { inSection: boolean; flat: boolean; start?: number }) => {
    const row = (handle?: React.ReactNode) => (
      <>
        {handle}
        {manual ? (
          <span className="w-8 shrink-0 text-center font-mono text-sm font-bold text-muted-foreground">{i + 1}</span>
        ) : (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="eyebrow">Bar</span>
            <Input
              aria-label="Bar number"
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              value={opts.inSection && opts.start !== undefined ? (r.draft ?? String(opts.start + (toInt(r.bar) ?? 1) - 1)) : r.bar}
              onBlur={() => (opts.inSection ? settleSectionBar(r.key) : settleBar(r.key))}
              aria-invalid={isDuplicate(r) || outside.has(r.key) || undefined}
              className={cn("w-16 px-2 text-center font-mono", (isDuplicate(r) || outside.has(r.key)) && "border-stop ring-1 ring-stop")}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 3);
                editNote(r.key, opts.inSection ? { draft: digits } : { bar: digits });
              }}
            />
          </div>
        )}
        <Input
          aria-label="Note"
          value={r.text}
          maxLength={LIMITS.noteTextMax}
          placeholder="e.g. Drum fill"
          aria-invalid={!clean(r.text) || undefined}
          className={cn("min-w-0 flex-1", !clean(r.text) && "border-stop ring-1 ring-stop")}
          onChange={(e) => editNote(r.key, { text: e.target.value })}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Remove note"
          className="text-stop"
          onClick={() => setNotes((all) => all.filter((x) => x.key !== r.key))}
        >
          <Trash2 />
        </Button>
      </>
    );
    if (opts.flat && manual) {
      return (
        <SortableRow key={r.key} id={r.key} label={`note ${i + 1}`} className="flex items-center gap-2">
          {row}
        </SortableRow>
      );
    }
    return (
      <li key={r.key} className="flex items-center gap-2">
        {row()}
      </li>
    );
  };

  const countInRow = (
    <div className="flex flex-col gap-1.5 rounded-lg bg-surface-2 p-2">
      <div className="flex items-center gap-2">
        <span className="eyebrow w-16 shrink-0 text-center">Count-in</span>
        <Input
          aria-label="Count-in note"
          value={countIn}
          maxLength={LIMITS.noteTextMax}
          placeholder="e.g. Start with the hi-hat"
          className="min-w-0 flex-1"
          onChange={(e) => setCountIn(e.target.value)}
        />
      </div>
      <p className="px-1 text-xs text-muted-foreground">
        Shows from the start of the count-in (&ldquo;Intro, 2&rdquo;) and is meant for the &ldquo;1 2 3 4&rdquo; that follows. The first note takes
        over when the song starts.
      </p>
    </div>
  );

  const noteLimitReached = notes.length >= LIMITS.notesPerTrack - 1;
  // Notes counted from the song's start: all of them in "notes only" and tap mode, the ones outside the chart otherwise.
  const flatNotes = notes.filter((r) => (manual || use === "notes" ? true : r.section === null));
  const problems = (
    <>
      {hasEmptyNote && (
        <p role="alert" className="text-sm text-stop">
          A note can&apos;t be empty. Write something in the marked note, or remove it.
        </p>
      )}
      {outside.size > 0 && (
        <p role="alert" className="text-sm text-stop">
          A marked note&apos;s bar is outside its section. Pick a bar between the first and last bar of the section, or give the section more bars.
        </p>
      )}
      {duplicateBars.size > 0 && (
        <p role="alert" className="text-sm text-stop">
          {duplicateBars.size === 1
            ? `Bar ${[...duplicateBars][0]} already has a note.`
            : `Bars ${[...duplicateBars].sort((a, b) => a - b).join(", ")} already have a note.`}{" "}
          Each bar can have only one note, so change the bar number or remove one.
        </p>
      )}
    </>
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
      {locked && (
        <p role="status" className="rounded-xl border border-warning/40 px-4 py-3 text-sm font-semibold text-warning">
          This song is playing, so its chart and notes can&apos;t be changed. Stop the metronome to edit them.
        </p>
      )}
      {/* Locked while the song plays: every field and button inside is switched off (and dimmed) at once. */}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-6">
        <section aria-label="How notes advance" className="panel flex flex-col gap-3 p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-bold">How should this song move through its notes?</h2>
            <p className="text-sm text-muted-foreground">
              Pick once per song. A song that follows a fixed chart can count the bars for you. A song that changes from night to night, or that has no
              intro, is easier to step through by hand.
            </p>
          </div>
          <div role="radiogroup" aria-label="Note mode" className="grid gap-2 sm:grid-cols-2">
            {(
              [
                {
                  id: "auto",
                  title: "Follow the bars",
                  text: "Notes and the chart move on their own, counted from the first bar. Best for songs that are played the same way every time.",
                },
                {
                  id: "manual",
                  title: "Tap to advance",
                  text: "You tap the screen (or a page-turner pedal) to go to the next note. The chart isn't used.",
                },
              ] as const
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={mode === o.id}
                onClick={() => chooseMode(o.id)}
                className={cn(
                  "rounded-xl border p-3 text-left touch-manipulation transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  mode === o.id ? "border-primary/50 bg-primary-soft" : "border-border bg-surface enabled:hover:bg-surface-2",
                )}
              >
                <span className={cn("block font-semibold", mode === o.id && "text-primary")}>{o.title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{o.text}</span>
              </button>
            ))}
          </div>
        </section>

        {!manual && (
          <section aria-label="What this song uses" className="panel flex flex-col gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-bold">What do you want on the Stage?</h2>
              <p className="text-sm text-muted-foreground">Set up the parts of the song and the notes in one place. Or use only one of the two.</p>
            </div>
            <div role="radiogroup" aria-label="What this song uses" className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    id: "both",
                    title: "Chart and notes",
                    text: "Parts with their bars, and notes pinned inside each part.",
                  },
                  {
                    id: "chart",
                    title: "Chart only",
                    text: "Just the parts (Verse, Chorus ...) and their cues.",
                  },
                  {
                    id: "notes",
                    title: "Bar notes only",
                    text: "Just notes on certain bars, with no parts.",
                  },
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={use === o.id}
                  onClick={() => chooseUse(o.id)}
                  className={cn(
                    "rounded-xl border p-3 text-left touch-manipulation transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                    use === o.id ? "border-primary/50 bg-primary-soft" : "border-border bg-surface enabled:hover:bg-surface-2",
                  )}
                >
                  <span className={cn("block font-semibold", use === o.id && "text-primary")}>{o.title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{o.text}</span>
                </button>
              ))}
            </div>
            {losing && (
              <p role="status" className="text-sm font-semibold text-warning">
                {losing}
              </p>
            )}
          </section>
        )}

        {withChart && (
          <section aria-label="Chart" className="panel flex flex-col gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-bold">{inSections ? "Chart and bar notes" : "Chart"}</h2>
              <p className="text-sm text-muted-foreground">
                The parts of the song in order, and how many bars each one lasts. Intro, Verse, Pre-Chorus and Chorus are numbered for you when
                they come back, and a letter (A, B ...) splits one of them into pieces, like Verse 2A and Verse 2B. A dynamic (All In, Drums In, Half
                Time ...) can go with a part, and the cue says them together: &ldquo;Verse 2, all in&rdquo;. For a section that is only a dynamic, pick
                &ldquo;Dynamics only&rdquo; as its part. The cue into each next section says its name two bars before it, then counts
                &ldquo;1 2 3 4&rdquo; in the bar before; turn 1 2 3 4 off on a section to hear only its name. On a one-bar Break, the next section is
                then counted in over the Break: &ldquo;Break&rdquo;, &ldquo;Chorus 1&rdquo;, 1 2 3 4.
                {inSections && " A note shows on the Stage when the song reaches its bar, and stays until the next note."}
              </p>
            </div>

            {inSections && countInRow}

            {sections.length === 0 ? (
              <p className="rounded-lg bg-surface-2 px-4 py-6 text-center text-sm text-muted-foreground">No sections yet.</p>
            ) : (
              <SortableList
                id="chart-sections"
                ids={sections.map((r) => r.key)}
                onReorder={reorderSections}
                disabled={locked}
                className="flex flex-col gap-2"
              >
                {sections.map((r, i) => {
                  const mine = notes.filter((n) => n.section === r.key);
                  const free = isFree(r);
                  const empty = isEmptySection(r);
                  const mark = empty && "border-stop ring-1 ring-stop";
                  return (
                    <SortableRow
                      key={r.key}
                      id={r.key}
                      label={empty ? "section" : (layout[i]?.label ?? "section")}
                      className="@container flex flex-col gap-2 rounded-lg bg-surface-2 p-2"
                    >
                      {(handle) => (
                        <>
                          <div className="flex items-center gap-2">
                            {handle}
                            {/* The whole name, wrapped if it has to be: "Pre-Chorus 2A · Key Change Down" is never cut short. */}
                            <div className="min-w-0 flex-1">
                              <div className={cn("font-semibold leading-tight wrap-break-word", empty && "text-stop")}>
                                {empty ? "Pick a part or a dynamic" : layout[i]?.label}
                              </div>
                              <div className="truncate font-mono text-xs text-muted-foreground">
                                {free ? "free · no bars" : layout[i] ? barSpan(layout[i]) : ""}
                              </div>
                            </div>
                            {/* The first section has no cue of its own: the count-in leads into it. */}
                            {i > 0 && (
                              <button
                                type="button"
                                aria-pressed={r.count}
                                aria-label="Count 1 2 3 4 before this section"
                                title={r.count ? "The cue says the name, then counts 1 2 3 4" : "The cue only says the name"}
                                onClick={() => editSection(r.key, { count: !r.count })}
                                className={cn(
                                  "h-9 shrink-0 rounded-full border px-3 font-mono text-xs font-bold touch-manipulation transition-colors",
                                  r.count ? "border-primary/40 bg-primary-soft text-primary" : "border-border text-muted-foreground line-through",
                                )}
                              >
                                1 2 3 4
                              </button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove section"
                              className="shrink-0 text-stop"
                              onClick={() => removeSection(r.key)}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                          {/* The part (and its letter), then the dynamic and the bars: side by side when the row is wide enough, two lines
                              otherwise (a phone, or a tablet where the side menu takes the room). */}
                          <div className="flex flex-col gap-2 @min-[34rem]:flex-row">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <Select
                                aria-label="Part"
                                wrapperClassName="min-w-0 flex-1"
                                className={cn("h-11", mark)}
                                value={r.part}
                                onChange={(e) => editSection(r.key, { part: e.target.value })}
                              >
                                <option value="">Dynamics only</option>
                                {PART_KINDS.map((k) => (
                                  <option key={k.id} value={k.id}>
                                    {k.label}
                                  </option>
                                ))}
                              </Select>
                              {!free && isLetteredKind(r.part) && (
                                <Select
                                  aria-label="Letter"
                                  title="Letter, like the A in Verse 2A"
                                  wrapperClassName="w-14 shrink-0 md:w-20"
                                  className="h-11 pr-7"
                                  chevronClassName="right-2"
                                  value={r.variant}
                                  onChange={(e) => editSection(r.key, { variant: e.target.value })}
                                >
                                  <option value="">—</option>
                                  {SECTION_VARIANTS.map((v) => (
                                    <option key={v} value={v}>
                                      {v}
                                    </option>
                                  ))}
                                </Select>
                              )}
                            </div>
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <Select
                                aria-label="Dynamic"
                                title="A dynamic, said together with the part"
                                wrapperClassName="min-w-0 flex-1"
                                className={cn("h-11", mark)}
                                value={r.dynamic}
                                onChange={(e) => editSection(r.key, { dynamic: e.target.value })}
                              >
                                <option value="">No dynamics</option>
                                {DYNAMIC_GROUPS.map((g) => (
                                  <optgroup key={g.id} label={g.label}>
                                    {dynamicKinds(g.id).map((k) => (
                                      <option key={k.id} value={k.id}>
                                        {k.label}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                              </Select>
                              {!free && (
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Input
                                    aria-label="Bars"
                                    inputMode="numeric"
                                    autoComplete="off"
                                    maxLength={3}
                                    value={r.bars}
                                    className="w-14 px-2 text-center font-mono md:w-16"
                                    onChange={(e) =>
                                      editSection(r.key, {
                                        bars: e.target.value.replace(/\D/g, "").slice(0, 3),
                                      })
                                    }
                                  />
                                  {/* A narrow phone leaves the word out: the line above already says how many bars. */}
                                  <span className="eyebrow max-[399px]:hidden">bars</span>
                                </div>
                              )}
                            </div>
                          </div>

                          {free && (
                            <p className="px-1 text-xs text-muted-foreground">
                              The chart ends here: the band takes over, and the guide switches itself off when the song reaches this part.
                            </p>
                          )}

                          {inSections && !free && (
                            <div className="flex flex-col gap-2 border-t border-border/60 pt-2">
                              {mine.length > 0 && (
                                <ul className="flex flex-col gap-2">
                                  {mine
                                    .slice()
                                    .sort((a, b) => (toInt(a.bar) ?? 0) - (toInt(b.bar) ?? 0))
                                    .map((n, k) =>
                                      noteInput(n, k, {
                                        inSection: true,
                                        flat: false,
                                        start: layout[i]?.startBar,
                                      }),
                                    )}
                                </ul>
                              )}
                              <div>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={noteLimitReached || mine.length >= (layout[i]?.bars ?? 0)}
                                  onClick={() => addNote(r.key)}
                                >
                                  <Plus /> Add note
                                </Button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </SortableRow>
                  );
                })}
              </SortableList>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button variant="surface" size="lg" disabled={sections.length >= LIMITS.sectionsPerTrack || endsFree} onClick={addSection}>
                <Plus />{" "}
                {endsFree
                  ? "The chart ends at the free part"
                  : sections.length >= LIMITS.sectionsPerTrack
                    ? `Limit of ${LIMITS.sectionsPerTrack} sections reached`
                    : "Add section"}
              </Button>
              {totalBars > 0 && (
                <span className="font-mono text-sm text-muted-foreground">
                  {totalBars} bars · about {formatDuration(seconds)}
                  {endsFree && " · then free"}
                </span>
              )}
            </div>
          </section>
        )}

        {(manual || use === "notes" || (inSections && flatNotes.length > 0)) && (
          <section aria-label="Notes" className="panel flex flex-col gap-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-bold">{manual ? "Notes" : inSections ? "Notes outside the chart" : "Bar notes"}</h2>
              <p className="text-sm text-muted-foreground">
                {manual
                  ? "Notes show one at a time on the Stage screen, in this order. Tap the note (or press the right arrow) to go to the next one. Keep to the important ones so there is little to tap."
                  : inSections
                    ? "These bars come after the last part of the chart. Move them into the chart by giving a part more bars, or remove them."
                    : "A note shows on the Stage screen when the song reaches its bar, and stays until the next note. Use it for reminders such as “Drum fill” or “Stop on 4”."}
              </p>
            </div>

            {!inSections && countInRow}

            {flatNotes.length > 0 &&
              (manual ? (
                <SortableList id="manual-notes" ids={flatNotes.map((r) => r.key)} onReorder={reorderNotes} className="flex flex-col gap-2">
                  {flatNotes.map((r, i) => noteInput(r, i, { inSection: false, flat: true }))}
                </SortableList>
              ) : (
                <ul className="flex flex-col gap-2">{flatNotes.map((r, i) => noteInput(r, i, { inSection: false, flat: true }))}</ul>
              ))}

            {!inSections && (
              <div>
                <Button variant="surface" size="lg" disabled={noteLimitReached} onClick={() => addNote(null)}>
                  <Plus /> {manual ? "Add note" : "Add bar note"}
                </Button>
              </div>
            )}
          </section>
        )}

        {emptySections && (
          <p role="alert" className="text-sm text-stop">
            {EMPTY_SECTION}
          </p>
        )}
        {withNotes && problems}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-stop">
          {error}
        </p>
      )}
      <div className="flex">
        <Button
          type="submit"
          size="lg"
          className="w-full sm:ml-auto sm:w-auto"
          disabled={pending || locked || emptySections || (withNotes && (duplicateBars.size > 0 || hasEmptyNote || outside.size > 0))}
        >
          {pending ? <LoaderCircle className="animate-spin" /> : locked ? "Stop the metronome to edit" : "Save chart and notes"}
        </Button>
      </div>
    </form>
  );
}

function Content({ trackId }: { trackId: string }) {
  const track = useLibrary((s) => s.setlists.flatMap((l) => l.tracks).find((t) => t.id === trackId) ?? null);
  const [asText, setAsText] = useState(false);
  if (!track) {
    return (
      <div className="panel flex flex-col items-start gap-3 p-6 text-sm text-muted-foreground">
        <p>That song no longer exists, or you don&apos;t have access to it.</p>
        <Link href="/setlists" className={buttonClass("surface")}>
          Back to setlists
        </Link>
      </div>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-sm text-muted-foreground">
          {[`${formatBpm(track.bpm)} BPM`, sigLabel(track.timeSignature, track.beatUnit), formatDuration(track.durationSec)].filter(Boolean).join(" · ")}
        </p>
        <Button variant="surface" size="sm" onClick={() => setAsText(true)}>
          <FileText /> Notes as text
        </Button>
      </div>
      <Editor key={track.id} track={track} />
      {asText && (
        <NotesTextDialog
          text={songNotesText(track)}
          description={
            track.noteMode === "manual"
              ? "The saved notes, one to a line, in the order they are tapped through."
              : "The saved chart and bar notes, one line per section."
          }
          onClose={() => setAsText(false)}
        />
      )}
    </>
  );
}

export function ChartView({ trackId }: { trackId: string }) {
  const title = useLibrary((s) => s.setlists.flatMap((l) => l.tracks).find((t) => t.id === trackId)?.title);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-5 md:px-8 md:py-8">
      <Link href="/setlists" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Setlists
      </Link>
      <PageHeader eyebrow="Chart and notes" title={title ?? "Song"} />
      <LibraryGate>
        <Content trackId={trackId} />
      </LibraryGate>
    </div>
  );
}
