import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getEngine } from "@/lib/audio/engine";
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
        if (!engine().start()) {
          toast.error("Audio isn't available in this browser.");
          return;
        }
        set({ playing: true, taps: [] });
      },
      stop: () => {
        engine().stop();
        set({ playing: false, position: null });
      },
      togglePlay: () => (get().playing ? get().stop() : get().play()),
      sync: () => {
        if (get().playing) engine().sync();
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
        set({ activeSetlistId: setlistId, currentTrackId: trackId, trackIndexHint: Math.max(0, hint) });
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
        set({ activeSetlistId: null, currentTrackId: null });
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
