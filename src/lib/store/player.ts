import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getEngine, getPractice } from "@/lib/audio/engine";
import type { TickEvent } from "@/lib/audio/MetronomeEngine";
import {
  bpmFromTaps,
  clampBpm,
  coerceSubdivision,
  isSoundKit,
  isSubdivision,
  isSupportedSig,
  type BeatUnit,
  type SoundKit,
  type Subdivision,
} from "@/lib/music";
import type { SetlistWithTracks, Track } from "@/lib/types";
import { buildCuePlan, isFreeKind, layoutChart } from "@/lib/chart";
import { useLibrary } from "./library";
import { useSettings } from "./settings";
import { toast } from "./toast";

export type Position = TickEvent;

interface PlayerValues {
  bpm: number;
  beats: number;
  beatUnit: BeatUnit;
  subdivision: Subdivision;
  countIn: boolean;
  sound: SoundKit;
  volume: number;
  activeSetlistId: string | null;
  currentTrackId: string | null;
}

interface PlayerState extends PlayerValues {
  muted: boolean;
  playing: boolean;
  /** Last heard note while playing; null when stopped. */
  position: Position | null;
  taps: number[];
  /** Position of the loaded song in its setlist; lets us land on a neighbour after a delete. */
  trackIndexHint: number;
  /** Stage guidance (chart labels, bar notes, and later the spoken cues) is switched off for the rest of this run of the song. */
  guideOff: boolean;
  /** For songs whose notes are tapped through: which note is showing (1 = the first; 0 = before it, where the count-in note shows). */
  noteStep: number;

  setBpm: (bpm: number) => void;
  nudgeBpm: (delta: number) => void;
  setTimeSignature: (beats: number, unit: BeatUnit) => void;
  setSubdivision: (value: Subdivision) => void;
  setCountIn: (value: boolean) => void;
  setSound: (value: SoundKit) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;

  play: () => void;
  stop: () => void;
  togglePlay: () => void;
  sync: () => void;
  /** Tap tempo. Returns true when the tap was accepted (not while playing). */
  tap: () => boolean;
  /** Switch the guidance off for the rest of the song (for when the band goes off the chart). */
  turnGuideOff: () => void;
  /** Start the song from the top again: the guidance comes back on and the next Play begins with the count-in. */
  startOver: () => void;
  /** Move to the next (+1) or previous (-1) tapped note, staying between 0 and `count`. */
  stepNote: (delta: number, count: number) => void;
  /** Give the engine the spoken cues and chart end of the loaded song (or none). Cheap to call: it only acts when an input changed. */
  refreshPlan: () => void;
  /** Asked by the engine when the chart's last bar has played: switches to the next song and answers "next", or answers "stop". */
  chartEnded: () => "next" | "stop" | "continue";
  /** The engine stopped by itself after the last bar of the last song. */
  finished: () => void;

  /** Load a song from a setlist and apply its tempo, meter, subdivision and count-in. */
  loadTrack: (setlistId: string, trackId: string) => void;
  /**
   * Jump to another song. While playing, the song starts over from bar 1 with the new settings,
   * and its count-in plays first when its CUE is on. Does nothing for the song already loaded.
   */
  switchTrack: (setlistId: string, trackId: string) => void;
  /** Select a setlist and load its first song (or just select it when empty). */
  selectSetlist: (setlistId: string) => void;
  step: (direction: -1 | 1) => void;
  /** Leave the setlist and return to free tempo with the default settings. */
  exitSetlist: () => void;
  applyTrack: (track: Track) => void;
  /** Re-point the player after setlists change (deleted setlist/song). */
  reconcile: (setlists: SetlistWithTracks[]) => void;
  /** Push every value into the audio engine (after rehydrating from storage). */
  syncEngine: () => void;
}

const engine = () => getEngine();

function sanitize(raw: unknown): Partial<PlayerValues> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<PlayerValues> = {};
  if (typeof r.bpm === "number") out.bpm = clampBpm(r.bpm);
  if (typeof r.beats === "number" && (r.beatUnit === 4 || r.beatUnit === 8) && isSupportedSig(r.beats, r.beatUnit)) {
    out.beats = r.beats;
    out.beatUnit = r.beatUnit;
  }
  if (isSubdivision(r.subdivision)) out.subdivision = r.subdivision;
  if (typeof r.countIn === "boolean") out.countIn = r.countIn;
  if (isSoundKit(r.sound)) out.sound = r.sound;
  if (typeof r.volume === "number" && r.volume >= 0 && r.volume <= 1) out.volume = r.volume;
  if (typeof r.activeSetlistId === "string" || r.activeSetlistId === null) out.activeSetlistId = r.activeSetlistId as string | null;
  if (typeof r.currentTrackId === "string" || r.currentTrackId === null) out.currentTrackId = r.currentTrackId as string | null;
  if (out.subdivision !== undefined) out.subdivision = coerceSubdivision(out.subdivision, out.beatUnit ?? 4);
  return out;
}

function findSetlist(id: string | null) {
  return id ? (useLibrary.getState().setlists.find((s) => s.id === id) ?? null) : null;
}

/** The song loaded from a setlist, or null in Free Tempo. */
function loadedTrack(): Track | null {
  const { activeSetlistId, currentTrackId } = usePlayer.getState();
  return findSetlist(activeSetlistId)?.tracks.find((t) => t.id === currentTrackId) ?? null;
}

/** What the engine last got for its cue plan, so a change anywhere in the stores only rebuilds it when something it depends on moved. */
let planInputs: unknown[] = [];

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => ({
      bpm: 120,
      beats: 4,
      beatUnit: 4,
      subdivision: 1,
      countIn: false,
      sound: "digital",
      volume: 1,
      activeSetlistId: null,
      currentTrackId: null,
      muted: false,
      playing: false,
      position: null,
      taps: [],
      trackIndexHint: 0,
      guideOff: false,
      noteStep: 0,

      setBpm: (value) => {
        const bpm = clampBpm(value);
        engine().setBpm(bpm);
        set({ bpm });
      },
      nudgeBpm: (delta) => get().setBpm(get().bpm + delta),
      setTimeSignature: (beats, unit) => {
        if (!isSupportedSig(beats, unit)) return;
        engine().setTimeSignature(beats, unit);
        const subdivision = coerceSubdivision(get().subdivision, unit);
        engine().setSubdivision(subdivision);
        set({ beats, beatUnit: unit, subdivision });
      },
      setSubdivision: (value) => {
        const subdivision = coerceSubdivision(value, get().beatUnit);
        engine().setSubdivision(subdivision);
        set({ subdivision });
      },
      setCountIn: (value) => {
        engine().setCountIn(value);
        set({ countIn: value });
      },
      setSound: (value) => {
        engine().setSoundType(value);
        set({ sound: value });
      },
      setVolume: (value) => {
        const volume = Math.min(1, Math.max(0, value));
        engine().setVolume(volume);
        set({ volume });
      },
      toggleMute: () => {
        const muted = !get().muted;
        engine().setMuted(muted);
        set({ muted });
      },

      play: () => {
        if (get().playing) return;
        // A song that was stopped or synced after its opening cue is already under way, so it picks up with no count-in
        // (Free Tempo has no song, so it always counts in). `guideOff` is the flag for "under way": it also switches the
        // chart labels, notes and spoken cues off, which no longer line up once the song has been interrupted.
        const resuming = get().guideOff && !!loadedTrack();
        getPractice().pause(); // one thing plays at a time: a recording on the Practice page stops for the metronome
        get().refreshPlan();
        if (!engine().start(!resuming)) {
          toast.error("Audio isn't available in this browser.");
          return;
        }
        set({ playing: true, taps: [], noteStep: resuming ? get().noteStep : 0 });
      },
      stop: () => {
        const { playing, position, guideOff } = get();
        engine().stop();
        // Stopped while the opening cue was still counting in: the song never started, so Play repeats the cue.
        // Stopped after that: the song is under way, and Play picks it up again without the cue or the guidance.
        const underway = playing && !!loadedTrack() && (position ? !position.countIn : guideOff);
        set({ playing: false, position: null, guideOff: underway ? true : guideOff, noteStep: underway ? get().noteStep : 0 });
      },
      togglePlay: () => (get().playing ? get().stop() : get().play()),
      sync: () => {
        const { playing, position } = get();
        // Not while the spoken cue is on: the opening count-in, or the words that lead into a section.
        if (!playing || position?.countIn || position?.cueing) return;
        // Sync starts counting bars over from 1, so the song is now picked up from here: no chart, notes or cues from
        // this point, and the next Play carries on without a count-in. Set before the sync so no cue for bar 1 is scheduled.
        if (loadedTrack()) {
          set({ guideOff: true });
          get().refreshPlan();
        }
        engine().sync();
      },
      tap: () => {
        if (get().playing) return false;
        engine().unlock();
        const now = performance.now();
        const prev = get().taps;
        const taps = prev.length && now - prev[prev.length - 1] > 2000 ? [now] : [...prev, now].slice(-5);
        set({ taps });
        const bpm = bpmFromTaps(taps);
        if (bpm) get().setBpm(bpm);
        return true;
      },

      turnGuideOff: () => set({ guideOff: true }),
      startOver: () => set({ guideOff: false, noteStep: 0 }),
      refreshPlan: () => {
        const s = get();
        const track = loadedTrack();
        const { countInBars } = useSettings.getState();
        // Compared by content: every save reloads the whole library, which hands out new song objects even when this
        // song didn't change. Rebuilding the plan then would also forget that the chart's end was already answered.
        const sections = track?.sections?.map((x) => `${x.kind}:${x.variant ?? ""}:${x.dynamic ?? ""}:${x.bars}`).join("|") ?? "";
        const inputs = [track?.id ?? null, track?.noteMode ?? null, sections, s.guideOff, s.countIn, countInBars];
        if (inputs.length === planInputs.length && inputs.every((v, i) => v === planInputs[i])) return;
        planInputs = inputs;
        // Spoken cues and the end of the chart only follow songs that count bars, and only until the song has been interrupted.
        if (!track || track.noteMode === "manual" || !track.sections?.length || s.guideOff) {
          engine().setCuePlan(null);
          return;
        }
        engine().setCuePlan(buildCuePlan(layoutChart(track.sections), countInBars, s.countIn));
      },
      chartEnded: () => {
        // The last bar of the chart has played. A chart that ends in a free part (Worship) hands over to the band: the guide
        // switches itself off, like the GUIDE button. Otherwise carry on with the next song in the setlist, or stop after the last one.
        const { activeSetlistId, currentTrackId } = get();
        const sections = loadedTrack()?.sections;
        if (sections?.length && isFreeKind(sections[sections.length - 1].kind)) {
          set({ guideOff: true });
          get().refreshPlan();
          return "continue";
        }
        if (!useSettings.getState().autoAdvance) return "continue";
        const setlist = findSetlist(activeSetlistId);
        const index = setlist ? setlist.tracks.findIndex((t) => t.id === currentTrackId) : -1;
        const next = setlist && index >= 0 ? setlist.tracks[index + 1] : undefined;
        if (!setlist || !next) return "stop";
        get().loadTrack(setlist.id, next.id);
        get().refreshPlan();
        return "next";
      },
      finished: () => set({ playing: false, position: null, guideOff: false, noteStep: 0 }),
      stepNote: (delta, count) => set((s) => ({ noteStep: Math.min(Math.max(0, count), Math.max(0, s.noteStep + delta)) })),
      applyTrack: (track) => {
        const s = get();
        s.setBpm(track.bpm);
        if (isSupportedSig(track.timeSignature, track.beatUnit)) s.setTimeSignature(track.timeSignature, track.beatUnit as BeatUnit);
        else if (isSupportedSig(track.timeSignature, 4)) s.setTimeSignature(track.timeSignature, 4);
        else s.setTimeSignature(4, 4);
        s.setSubdivision(isSubdivision(track.subdivision) ? track.subdivision : 1);
        s.setCountIn(track.countIn === true);
      },
      loadTrack: (setlistId, trackId) => {
        const track = findSetlist(setlistId)?.tracks.find((t) => t.id === trackId);
        if (!track) return;
        get().applyTrack(track);
        const hint = findSetlist(setlistId)?.tracks.findIndex((t) => t.id === trackId) ?? 0;
        set({ activeSetlistId: setlistId, currentTrackId: trackId, trackIndexHint: Math.max(0, hint), guideOff: false, noteStep: 0 });
      },
      switchTrack: (setlistId, trackId) => {
        const { activeSetlistId, currentTrackId } = get();
        if (activeSetlistId === setlistId && currentTrackId === trackId) return;
        get().loadTrack(setlistId, trackId);
        if (get().currentTrackId === trackId && get().playing) engine().restart();
      },
      selectSetlist: (setlistId) => {
        const setlist = findSetlist(setlistId);
        if (!setlist) return;
        const first = setlist.tracks[0];
        if (first) get().switchTrack(setlist.id, first.id);
        else set({ activeSetlistId: setlist.id, currentTrackId: null });
      },
      step: (direction) => {
        const { activeSetlistId, currentTrackId } = get();
        const setlist = findSetlist(activeSetlistId);
        if (!setlist) return;
        const count = setlist.tracks.length;
        if (count < 2) return;
        // Endless loop: after the last song comes the first, and before the first comes the last.
        const index = setlist.tracks.findIndex((t) => t.id === currentTrackId);
        const from = index < 0 ? (direction > 0 ? -1 : 0) : index;
        const next = setlist.tracks[(from + direction + count) % count];
        get().switchTrack(setlist.id, next.id);
      },
      exitSetlist: () => {
        const d = useSettings.getState();
        const s = get();
        set({ activeSetlistId: null, currentTrackId: null, guideOff: false, noteStep: 0 });
        s.setBpm(d.defaultBpm);
        s.setTimeSignature(d.defaultBeats, d.defaultBeatUnit);
        s.setSubdivision(d.defaultSubdivision);
        s.setCountIn(d.defaultCountIn);
      },
      reconcile: (setlists) => {
        const { activeSetlistId, currentTrackId, playing } = get();
        if (!activeSetlistId) return;
        const setlist = setlists.find((s) => s.id === activeSetlistId);
        if (!setlist) {
          set({ activeSetlistId: null, currentTrackId: null });
          return;
        }
        if (currentTrackId && setlist.tracks.some((t) => t.id === currentTrackId)) return;
        // The loaded song disappeared (deleted): land on the song that took its place, or the new last one.
        const landed = setlist.tracks[Math.min(get().trackIndexHint, setlist.tracks.length - 1)] ?? null;
        set({ currentTrackId: landed?.id ?? null, trackIndexHint: landed ? setlist.tracks.indexOf(landed) : 0 });
        if (landed && !playing) get().applyTrack(landed);
      },
      syncEngine: () => {
        const s = get();
        const e = engine();
        e.setBpm(s.bpm);
        e.setTimeSignature(s.beats, s.beatUnit);
        e.setSubdivision(s.subdivision);
        e.setCountIn(s.countIn);
        e.setSoundType(s.sound);
        e.setVolume(s.volume);
        e.setMuted(s.muted);
      },
    }),
    {
      name: "gruv-player",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true, // rehydrated by MetronomeController after mount (avoids SSR mismatch)
      partialize: (s): PlayerValues => ({
        bpm: s.bpm,
        beats: s.beats,
        beatUnit: s.beatUnit,
        subdivision: s.subdivision,
        countIn: s.countIn,
        sound: s.sound,
        volume: s.volume,
        activeSetlistId: s.activeSetlistId,
        currentTrackId: s.currentTrackId,
      }),
      merge: (persisted, current) => ({ ...current, ...sanitize(persisted) }),
    },
  ),
);

/** True when the player's settings differ from the saved song. */
export function hasUnsavedChanges(
  s: Pick<PlayerValues, "bpm" | "beats" | "beatUnit" | "subdivision" | "countIn">,
  track: Track | null,
): boolean {
  if (!track) return false;
  return (
    track.bpm !== s.bpm ||
    track.timeSignature !== s.beats ||
    (track.beatUnit || 4) !== s.beatUnit ||
    (track.subdivision || 1) !== s.subdivision ||
    (track.countIn === true) !== s.countIn
  );
}
