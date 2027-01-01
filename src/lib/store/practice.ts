import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getPractice } from "@/lib/audio/engine";
import type { PracticeTick } from "@/lib/audio/PracticePlayer";
import { ANALYSIS_VERSION, analyzeChannels, bandHits, beatHeight, guessOne, trackBeats, type OnsetEnvelope } from "@/lib/beats";
import { clampBpm, coerceSubdivision, isSupportedSig, meterInfo } from "@/lib/music";
import {
  chartFrom,
  clicksToHits,
  labelMarks,
  makePlan,
  markAtTap,
  moveMark,
  oneAtTap,
  partCues,
  partRange,
  readPractice,
  roundTime,
  setOffbeat,
  shiftClick,
  snapTap,
  stepMark,
  type ClickPlan,
  type PlanSource,
  type PracticeData,
  type TempoScale,
} from "@/lib/practice";
import { MAX_RECORDING_BYTES, deleteRecording, getAnalysis, getRecording, putAnalysis, putRecording } from "@/lib/recordings";
import type { Track } from "@/lib/types";
import { useLibrary } from "./library";
import { usePlayer } from "./player";
import { useSettings } from "./settings";
import { toast } from "./toast";

/** none: no song picked. missing: the song has no recording on this device yet. */
export type RecordingStatus = "none" | "loading" | "missing" | "ready" | "error";

/** Looking for the beat in the open recording: not yet, under way, done (it may have found none), or it broke. */
export type BeatStatus = "none" | "working" | "ready" | "failed";

interface PracticeValues {
  /** The song picked on the Practice page. */
  trackId: string | null;
  /** The recording's volume (the click has the metronome's). */
  volume: number;
  /** Say the part's name and count the count-in out loud before a part. */
  spoken: boolean;
}

interface PracticeState extends PracticeValues {
  status: RecordingStatus;
  /** The song's recording on this device, once it is open. */
  recording: { name: string; size: number; duration: number } | null;
  error: string | null;
  /** Looking for the beat in the recording, and how far along (0-1). */
  beat: { status: BeatStatus; progress: number };
  /** Where the click goes in the recording as the song is now (null while no recording is open). */
  plan: ClickPlan | null;
  playing: boolean;
  /** Last click heard while playing (beat, count-in word, part); null when stopped. */
  tick: PracticeTick | null;
  /** Where the recording stands while paused (seconds). While playing, ask the player: it changes every frame. */
  pausedAt: number;
  /** The mark whose part repeats, or null. */
  loop: number | null;
  /** The bars a click is being fixed in, played over and over instead (see loopStretch), or null. */
  stretch: { from: number; to: number } | null;
  /** The song's practice data as edited here, until it is saved (null: what the song has saved applies). */
  draft: PracticeData | null;

  /** The page opened: pick up the song from last time. */
  enter: () => void;
  /** The page closed: stop, and save what is left to save. */
  leave: () => void;
  selectTrack: (trackId: string | null) => void;
  addRecording: (file: File) => Promise<void>;
  removeRecording: () => Promise<void>;
  /** Look for the beat in the recording again (after it broke). */
  findBeat: () => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (seconds: number) => void;
  /** Play a part from its count-in. While a part is looping, the loop moves to this one. */
  playMark: (index: number) => void;
  setLoop: (index: number | null) => void;
  setVolume: (volume: number) => void;
  setSpoken: (spoken: boolean) => void;
  /** Change the song's practice data (marks, the click's fixes). It is saved a moment later. */
  edit: (change: (data: PracticeData) => PracticeData) => void;
  /**
   * Where the recording is right now, as it is heard: a tap's place is taken when the finger lands, and the tap acts
   * when it is let go (a touch that turns into a scroll is no tap).
   */
  position: () => number;
  /** A new mark where the recording is, or was at `at` (on the beat a tap there meant). */
  tapMark: (at?: number) => void;
  /** Bar 1 of the chart is where the recording is (or was at `at`): mark every part of the chart from there. */
  tapBarOne: (at?: number) => void;
  /** Mark the chart's parts again, from the first mark. */
  markFromChart: () => void;
  /** The beat where the recording is (or was at `at`), is a "1". */
  tapOne: (at?: number) => void;
  /** A mark one beat earlier or later; returns its new time, or null when it couldn't move. */
  stepMark: (index: number, by: 1 | -1) => number | null;
  /** A mark moved to the beat where the recording is; returns its new time, or null. */
  markToHere: (index: number) => number | null;
  /** The beats found, at the speed found or double or half of it. */
  setScale: (scale: TempoScale) => void;
  /** The click halfway between the beats found (they were found on the "and"), or back on them. */
  setOffbeat: (on: boolean) => void;
  /** Set the song to the tempo the click goes at here (at any speed), for the Play page too. */
  setSongBpm: (bpm: number) => Promise<void>;
  /** A steady tempo for the click instead of the beats found (null: back to those). */
  setSteady: (bpm: number | null) => void;
  /** Move the whole click (seconds). */
  nudgeShift: (by: number) => void;
  /** Fix clicks one by one (see the click fixes in practice.ts). Returns whether it was done; if not, it says why. */
  fixClicks: (change: (plan: ClickPlan, data: PracticeData) => PracticeData | string) => boolean;
  /** The clicks from..to (beats of the plan) each onto the band's hit near it (see clicksToHits). */
  clicksToHits: (from: number, to: number) => boolean;
  /** Play a stretch of the recording over and over, from its start (the bars a click is fixed in); null stops that. */
  loopStretch: (range: { from: number; to: number } | null) => void;
  /** Give the player the click and loop that go with the song as it is now. */
  sync: () => void;
}

/** The song picked on the Practice page, as the library has it. */
export function practiceTrack(trackId: string | null): Track | null {
  if (!trackId) return null;
  for (const s of useLibrary.getState().setlists) {
    const track = s.tracks.find((t) => t.id === trackId);
    if (track) return track;
  }
  return null;
}

/** A song's practice data: what is being edited, else what it has saved. */
export function practiceDataOf(track: Track | null, draft: PracticeData | null): PracticeData {
  return draft ?? readPractice(track?.practice);
}

/** The song's meter on the Practice page (a meter the app doesn't offer any more falls back to 4/4). */
export function practiceMeter(track: Track) {
  return isSupportedSig(track.timeSignature, track.beatUnit) ? meterInfo(track.timeSignature, track.beatUnit) : meterInfo(4, 4);
}

// What was found in the open recording, and the beats found from it at the song's tempo. Kept out of the state: big,
// and nothing shows it directly (the plan does).
let envelope: OnsetEnvelope | null = null;
/** Changes with `envelope`, so the plan is made again. */
let envelopeId = 0;
let tracked: { env: OnsetEnvelope; hint: number; unit: 4 | 8; beats: number[] | null; typical?: number } | null = null;
/** The look for the beat under way; a newer one (or another recording) stops it. */
let job = 0;
/** The decoded recording that is open, to look for its beat. */
let openBuffer: AudioBuffer | null = null;
/** What the last plan was made from. */
let planKey = "";

/**
 * The beats found in the open recording, at the tempo found in it. The song's BPM only picks half or double that tempo
 * when it is one of those (the BPM the beats were found at before, when the song was set to the click at double or half
 * speed), and the meter says whether a beat is a quarter or an eighth (found again when they change).
 */
function foundBeats(track: Track, data: PracticeData): number[] | null {
  const env = envelope;
  if (!env) return null;
  const unit = isSupportedSig(track.timeSignature, track.beatUnit) && track.beatUnit === 8 ? 8 : 4;
  const hint = (data.tempo.kind === "found" && data.tempo.findAt) || track.bpm;
  if (!tracked || tracked.env !== env || tracked.hint !== hint || tracked.unit !== unit) {
    tracked = { env, hint, unit, beats: trackBeats(env, hint, unit) };
  }
  return tracked.beats;
}

/** Where new sounds start in the open recording (see beats.ts), or null: to draw the band's hits under the clicks. */
export function practiceEnvelope(): OnsetEnvelope | null {
  return envelope;
}

/**
 * How strong the band's hit on a typical beat of the open recording is (0 when its beat isn't found yet), and its hits
 * from one time to another (seconds): to fix a click by hand.
 */
export function practiceHits(from: number, to: number): { typical: number; hits: { t: number; height: number }[] } {
  const env = envelope;
  const beats = env && tracked?.env === env ? tracked.beats : null;
  if (!env || !tracked || !beats?.length) return { typical: 0, hits: [] };
  tracked.typical ??= beatHeight(env, beats);
  return { typical: tracked.typical, hits: bandHits(env, from, to, tracked.typical) };
}

function sourceFor(track: Track, data: PracticeData): PlanSource {
  const env = envelope;
  return {
    found: foundBeats(track, data),
    meter: practiceMeter(track),
    subdivision: coerceSubdivision(track.subdivision, isSupportedSig(track.timeSignature, track.beatUnit) ? track.beatUnit : 4),
    countInBars: useSettings.getState().countInBars,
    duration: getPractice().duration,
    guessOne: env
      ? (beats, cycle, shift) => {
          const one = guessOne(
            beats.map((t) => t - shift),
            env,
            cycle,
          );
          return one === null ? null : one + shift;
        }
      : undefined,
  };
}

const SAVE_AFTER_MS = 700;
let saveTimer = 0;
let unsaved: { trackId: string; data: PracticeData } | null = null;

/** Save the edits waiting to be saved, now. The draft is dropped once the song has it (unless it was edited again meanwhile). */
function saveNow() {
  window.clearTimeout(saveTimer);
  const job = unsaved;
  unsaved = null;
  if (!job) return;
  void useLibrary
    .getState()
    .saveTrackPractice(job.trackId, job.data)
    .then((ok) => {
      const s = usePractice.getState();
      if (ok && s.trackId === job.trackId && s.draft === job.data) usePractice.setState({ draft: null });
    });
}

const player = () => getPractice();

/**
 * Play from `pos` (seconds) the way Play does there. Right on a mark: from its count-in. From the start of the count-in
 * into the first bar the click plays up to that bar (the top, when the count-in starts before the recording does):
 * counted in from its start, so it is heard whole. Anywhere else: on from there with no count-in (from further back the
 * recording plays up to the count-in and it comes in then, see PlanIntro.leadIn).
 */
function startFrom(plan: ClickPlan | null, pos: number): boolean {
  const atMark = plan ? plan.starts.findIndex((t, i) => Math.abs(t - pos) < 0.01 && !plan.parts[i].silent) : -1;
  if (atMark >= 0) return player().playMark(atMark);
  const intro = plan?.intro;
  if (intro && pos >= Math.max(0, intro.countIn[0].t) - 0.05 && pos < intro.to - 0.01) return player().playIntro();
  return player().play(pos);
}

export const usePractice = create<PracticeState>()(
  persist(
    (set, get) => {
      /** Forget the beat of the recording that was open (another one is opening, or none). */
      function forgetBeat() {
        job++;
        envelope = null;
        tracked = null;
        envelopeId++;
        set({ beat: { status: "none", progress: 0 } });
      }

      /** Look for the beat in a recording, a slice at a time. `keepFor` is the recording's addedAt, to keep what is found with it. */
      async function analyse(trackId: string, buffer: AudioBuffer, keepFor: number | null) {
        forgetBeat();
        const id = job;
        set({ beat: { status: "working", progress: 0 } });
        let shown = 0;
        try {
          const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
          const env = await analyzeChannels(channels, buffer.sampleRate, {
            progress: (done) => {
              const percent = Math.floor(done * 100);
              if (percent !== shown && job === id) {
                shown = percent;
                set({ beat: { status: "working", progress: done } });
              }
            },
            cancelled: () => job !== id,
          });
          if (!env || job !== id || get().trackId !== trackId) return;
          envelope = env;
          envelopeId++;
          set({ beat: { status: "ready", progress: 1 } });
          get().sync();
          if (keepFor !== null) {
            void putAnalysis({ trackId, recording: keepFor, version: ANALYSIS_VERSION, fps: env.fps, start: env.start, all: env.all, low: env.low }).catch(() => {});
          }
        } catch {
          if (job === id) set({ beat: { status: "failed", progress: 0 } });
        }
      }

      /** Open the picked song's recording from this device, and what was found in it (or look for its beat again). */
      async function open() {
        const trackId = get().trackId;
        forgetBeat();
        openBuffer = null;
        if (!trackId || !practiceTrack(trackId)) {
          set({ status: "none", recording: null });
          return;
        }
        set({ status: "loading", error: null, recording: null });
        try {
          const stored = await getRecording(trackId);
          if (get().trackId !== trackId) return; // another song was picked meanwhile
          if (!stored) {
            set({ status: "missing" });
            return;
          }
          const buffer = await player().decode(stored.data);
          if (get().trackId !== trackId) return;
          player().setRecording(buffer);
          openBuffer = buffer;
          set({ status: "ready", recording: { name: stored.name, size: stored.size, duration: buffer.duration }, pausedAt: 0 });
          get().sync();
          const kept = await getAnalysis(trackId).catch(() => null);
          if (get().trackId !== trackId || openBuffer !== buffer) return;
          if (kept && kept.recording === stored.addedAt && kept.version === ANALYSIS_VERSION) {
            forgetBeat();
            envelope = { fps: kept.fps, start: kept.start, all: kept.all, low: kept.low };
            set({ beat: { status: "ready", progress: 1 } });
            get().sync();
          } else {
            void analyse(trackId, buffer, stored.addedAt);
          }
        } catch {
          if (get().trackId === trackId) set({ status: "error", error: "The recording on this device couldn't be opened. Add it again." });
        }
      }

      /** What the actions below work on: the song, its data and plan, when its recording is open. */
      function current() {
        const track = practiceTrack(get().trackId);
        if (!track || get().status !== "ready") return null;
        get().sync();
        const plan = get().plan;
        return plan ? { track, data: practiceDataOf(track, get().draft), plan } : null;
      }

      /** Apply a change, or tell why it can't be made. */
      function apply<T>(result: T | string, change: (value: T) => void) {
        if (typeof result === "string") toast.info(result);
        else change(result);
      }

      return {
        trackId: null,
        volume: 0.8,
        spoken: true,
        status: "none",
        recording: null,
        error: null,
        beat: { status: "none", progress: 0 },
        plan: null,
        playing: false,
        tick: null,
        pausedAt: 0,
        loop: null,
        stretch: null,
        draft: null,

        enter: () => {
          player().setVolume(get().volume);
          if (get().status === "none" || get().status === "error") void open();
          else get().sync();
        },
        leave: () => {
          get().pause();
          saveNow();
        },
        selectTrack: (trackId) => {
          if (trackId === get().trackId) return;
          get().pause();
          saveNow();
          player().setRecording(null);
          const status = trackId ? "loading" : "none";
          set({ trackId, status, recording: null, error: null, draft: null, loop: null, stretch: null, pausedAt: 0, tick: null });
          void open();
        },
        addRecording: async (file) => {
          const track = practiceTrack(get().trackId);
          if (!track) return;
          if (file.size > MAX_RECORDING_BYTES) {
            toast.error(`That file is ${Math.round(file.size / 1048576)} MB. Pick one under ${MAX_RECORDING_BYTES / 1048576} MB, like an mp3.`);
            return;
          }
          const before = get().status;
          get().pause();
          set({ status: "loading", error: null });
          let data: ArrayBuffer;
          let buffer: AudioBuffer;
          try {
            data = await file.arrayBuffer();
            buffer = await player().decode(data.slice(0)); // decoding takes the bytes it is given; keep these to store
          } catch {
            if (get().trackId !== track.id) return;
            set({ status: before === "ready" ? "ready" : "missing" }); // the recording there was (if any) stays
            toast.error("That file couldn't be played. Try an mp3, m4a or wav file.");
            return;
          }
          // Kept on the device for next time. When there's no room for it, it still plays now.
          const addedAt = Date.now();
          const owner = useLibrary.getState().setlists.find((s) => s.id === track.setlistId)?.userId;
          const kept = await putRecording({ trackId: track.id, name: file.name, type: file.type, size: file.size, data, addedAt, owner }).then(
            () => true,
            () => false,
          );
          if (get().trackId !== track.id) return;
          player().setRecording(buffer);
          openBuffer = buffer;
          const recording = { name: file.name, size: file.size, duration: buffer.duration };
          set({ status: "ready", recording, loop: null, stretch: null, pausedAt: 0 });
          if (!kept) toast.error("There's no room to keep this recording on the device. It plays now, but you'll need to add it again next time.");
          // The marks belong to this recording when there are none yet, or they were set on it.
          const current = practiceDataOf(track, get().draft);
          if (!current.marks.length || !current.file) get().edit((d) => ({ ...d, file: { name: file.name, duration: roundTime(buffer.duration) } }));
          void analyse(track.id, buffer, kept ? addedAt : null);
          get().sync();
        },
        removeRecording: async () => {
          const trackId = get().trackId;
          if (!trackId) return;
          get().pause();
          try {
            await deleteRecording(trackId);
          } catch {
            toast.error("Couldn't remove the recording from this device.");
            return;
          }
          forgetBeat();
          openBuffer = null;
          player().setRecording(null);
          set({ status: "missing", recording: null, loop: null, stretch: null, pausedAt: 0, tick: null });
          get().sync();
        },
        findBeat: () => {
          const trackId = get().trackId;
          if (trackId && openBuffer && get().status === "ready") void analyse(trackId, openBuffer, null);
        },
        play: () => {
          const s = get();
          if (s.status !== "ready" || s.playing) return;
          // One thing plays at a time: the metronome stops for the recording.
          if (usePlayer.getState().playing) usePlayer.getState().stop();
          s.sync();
          const track = practiceTrack(s.trackId);
          const plan = get().plan;
          const marks = track ? practiceDataOf(track, s.draft).marks : [];
          const range = s.loop !== null && plan ? partRange(plan, marks, s.loop) : null;
          const stretch = s.stretch;
          // A part starts from its count-in: a loop the recording doesn't stand in yet. The bars a click is fixed in
          // start from their first beat, as they go round.
          const started = stretch
            ? player().play(s.pausedAt >= stretch.from && s.pausedAt < stretch.to ? s.pausedAt : stretch.from)
            : range && (s.pausedAt < range.from || s.pausedAt >= range.to)
              ? player().playMark(s.loop!)
              : startFrom(plan, s.pausedAt);
          if (!started) toast.error("Audio isn't available in this browser.");
        },
        pause: () => player().pause(),
        toggle: () => (get().playing ? get().pause() : get().play()),
        seek: (seconds) => {
          // While playing, a move starts from there as Play does (counted in, at the top or on a mark).
          if (get().playing) startFrom(get().plan, Math.min(Math.max(0, seconds), player().duration));
          else {
            player().seek(seconds);
            set({ pausedAt: player().position() });
          }
        },
        playMark: (index) => {
          const s = get();
          if (s.status !== "ready") return;
          if (usePlayer.getState().playing) usePlayer.getState().stop();
          if (s.loop !== null && s.loop !== index) set({ loop: index });
          if (s.stretch) set({ stretch: null }); // a part, not the bars a click was fixed in
          get().sync();
          if (!player().playMark(index)) toast.error("Audio isn't available in this browser.");
        },
        setLoop: (index) => {
          set({ loop: index, stretch: null });
          get().sync();
          const s = get();
          const track = practiceTrack(s.trackId);
          if (index === null || !track || !s.plan) return;
          const range = partRange(s.plan, practiceDataOf(track, s.draft).marks, index);
          if (!range) return set({ loop: null });
          const pos = player().position();
          // Looping a part the recording isn't in: go there (from its count-in when playing), unless it is being counted in.
          if ((pos < range.from || pos >= range.to) && !(s.playing && player().countingTo() === range.from)) {
            if (s.playing) get().playMark(index);
            else get().seek(range.from);
          }
        },
        setVolume: (volume) => {
          const v = Math.min(1, Math.max(0, volume));
          player().setVolume(v);
          set({ volume: v });
        },
        setSpoken: (spoken) => {
          set({ spoken });
          get().sync();
        },
        edit: (change) => {
          const track = practiceTrack(get().trackId);
          if (!track) return;
          const before = practiceDataOf(track, get().draft);
          const data = change(before);
          if (data === before) return;
          // The loop goes by the place of its mark in the list, which changes when a mark is added or removed.
          set({ draft: data, loop: data.marks.length === before.marks.length ? get().loop : null });
          get().sync();
          unsaved = { trackId: track.id, data };
          window.clearTimeout(saveTimer);
          saveTimer = window.setTimeout(saveNow, SAVE_AFTER_MS);
        },

        position: () => player().position(),
        tapMark: (at) => {
          const c = current();
          if (c) apply(markAtTap(c.data.marks, c.plan, at ?? player().position()), (marks) => get().edit((d) => ({ ...d, marks })));
        },
        tapBarOne: (at) => {
          const c = current();
          if (!c) return;
          const made = chartFrom(sourceFor(c.track, c.data), c.data, c.track.sections ?? [], at ?? player().position());
          apply(made, (data) => get().edit(() => data));
        },
        markFromChart: () => {
          const c = current();
          if (!c) return;
          const made = chartFrom(sourceFor(c.track, c.data), c.data, c.track.sections ?? [], c.plan.starts[0] ?? 0, true);
          apply(made, (data) => get().edit(() => data));
        },
        tapOne: (at) => {
          const c = current();
          if (!c) return;
          apply(oneAtTap(sourceFor(c.track, c.data), c.data, at ?? player().position()), (data) => {
            if (data === c.data) toast.info("That beat is a 1 already.");
            else get().edit(() => data);
          });
        },
        stepMark: (index, by) => {
          const c = current();
          if (!c) return null;
          const moved = stepMark(c.data.marks, c.plan, index, by);
          if (typeof moved === "string") {
            toast.info(moved);
            return null;
          }
          const t = moved.find((m) => !c.data.marks.includes(m))?.t ?? null;
          get().edit((d) => ({ ...d, marks: moved }));
          return t;
        },
        markToHere: (index) => {
          const c = current();
          if (!c) return null;
          const t = snapTap(c.plan.beats, player().position());
          const moved = moveMark(c.data.marks, index, t);
          if (typeof moved === "string") {
            toast.info(moved);
            return null;
          }
          get().edit((d) => ({ ...d, marks: moved }));
          return t;
        },
        setScale: (scale) =>
          get().edit((d) => {
            const findAt = d.tempo.kind === "found" ? d.tempo.findAt : undefined;
            return { ...d, tempo: findAt ? { kind: "found", scale, findAt } : { kind: "found", scale } };
          }),
        setOffbeat: (on) => {
          const c = current();
          if (c) get().edit(() => setOffbeat(sourceFor(c.track, c.data), c.data, on));
        },
        setSongBpm: async (bpm) => {
          const c = current();
          if (!c) return;
          const { track, data } = c;
          // At double or half speed, the beats stay the ones found at the song's BPM now: the new BPM would have them found
          // at that speed instead (and the speed button would double or halve that again).
          if (data.tempo.kind === "found" && data.tempo.scale !== 1 && !data.tempo.findAt) {
            const findAt = track.bpm;
            get().edit((d) => (d.tempo.kind === "found" ? { ...d, tempo: { ...d.tempo, findAt } } : d));
            saveNow();
          }
          const { timeSignature, beatUnit, subdivision, countIn } = track;
          await useLibrary.getState().updateTrackSettings(track.id, { bpm, timeSignature, beatUnit, subdivision, countIn });
        },
        setSteady: (bpm) => get().edit((d) => ({ ...d, tempo: bpm === null ? { kind: "found", scale: 1 } : { kind: "steady", bpm: clampBpm(bpm) } })),
        nudgeShift: (by) => {
          const c = current();
          if (c) apply(shiftClick(c.data, by), (data) => get().edit(() => data));
        },
        fixClicks: (change) => {
          const c = current();
          if (!c) return false;
          const result = change(c.plan, c.data);
          if (typeof result === "string") {
            toast.info(result);
            return false;
          }
          if (result !== c.data) get().edit(() => result);
          return true;
        },
        clicksToHits: (from, to) => {
          const c = current();
          if (!c) return false;
          const { hits } = practiceHits((c.plan.beats[from] ?? 0) - 1, (c.plan.beats[to] ?? 0) + 1);
          return get().fixClicks((plan, data) => clicksToHits(plan, data, from, to, hits));
        },
        loopStretch: (wanted) => {
          const from = Math.max(0, wanted?.from ?? 0);
          const to = Math.min(player().duration, wanted?.to ?? 0);
          const range = wanted && to - from >= 0.1 ? { from, to } : null;
          set({ stretch: range });
          get().sync();
          if (!range) return;
          if (usePlayer.getState().playing) usePlayer.getState().stop();
          if (!player().play(range.from)) toast.error("Audio isn't available in this browser.");
        },

        sync: () => {
          const s = get();
          const track = practiceTrack(s.trackId);
          if (!track || s.status !== "ready") {
            player().setTimeline(null);
            player().setLoop(null);
            planKey = "";
            if (s.plan) set({ plan: null });
            return;
          }
          const data = practiceDataOf(track, s.draft);
          const source = sourceFor(track, data);
          const key = [track.id, track.bpm, track.timeSignature, track.beatUnit, source.subdivision, source.countInBars, source.duration, envelopeId, JSON.stringify(data)].join("|");
          let plan = s.plan;
          if (!plan || key !== planKey) {
            plan = makePlan(source, data);
            planKey = key;
            set({ plan });
          }
          const perBar = plan.perBar;
          const cues = partCues(plan, data.marks);
          player().setTimeline({
            key: `${key}|${s.spoken}`,
            clicks: plan.clicks,
            parts: plan.parts.map((p, i) => {
              const bars = !p.silent && p.beats > 0 && p.beats % perBar === 0 ? p.beats / perBar : null;
              return { from: p.from, bars, countIn: p.countIn, leadIn: p.leadIn, cue: cues[i] };
            }),
            intro: plan.intro,
            meter: source.meter,
            spoken: s.spoken,
            says: labelMarks(data.marks).map((l) => l.say),
          });
          const range = s.loop !== null ? partRange(plan, data.marks, s.loop) : null;
          if (s.loop !== null && !range) set({ loop: null });
          player().setLoop(s.stretch ?? range);
        },
      };
    },
    {
      name: "gruv-practice",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true, // rehydrated by the Practice page after mount
      partialize: (s): PracticeValues => ({ trackId: s.trackId, volume: s.volume, spoken: s.spoken }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Record<keyof PracticeValues, unknown>>;
        return {
          ...current,
          trackId: typeof p.trackId === "string" ? p.trackId : current.trackId,
          volume: typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1 ? p.volume : current.volume,
          spoken: typeof p.spoken === "boolean" ? p.spoken : current.spoken,
        };
      },
    },
  ),
);

// The player tells what is heard and when it stops by itself (the end of the recording, or the metronome took over).
if (typeof window !== "undefined") {
  getPractice().subscribe((event) => {
    if (event.type === "tick") usePractice.setState({ tick: event.tick });
    else usePractice.setState(event.playing ? { playing: true } : { playing: false, tick: null, pausedAt: getPractice().position() });
  });
}
