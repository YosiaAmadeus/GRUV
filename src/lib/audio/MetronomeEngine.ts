import { cuePhrases, MAX_SPOKEN_NUMBER, SECTION_KINDS, type BarCue, type CuePlan, type CueSay } from "../chart";
import { beatClickOffsets, isCountInBars, meterInfo, type CountInBars, type MeterInfo, type SoundKit } from "../music";
import { SAMPLE_KITS } from "../soundSamples";

/** What the UI shows for one scheduled note, delivered when the note is actually heard. */
export interface TickEvent {
  /** 0-based main beat inside the bar (6/8 has two, 4/4 has four). */
  beat: number;
  /** 0-based click inside the beat (0 = the beat itself). */
  sub: number;
  /** Eighth-note position inside the bar (used to light the bars of /8 meters). */
  slot: number;
  /** 1-based bar number. During the count-in this is the count-in bar (1 or 2). */
  bar: number;
  countIn: boolean;
  /** Count-in word shown on screen ("INTRO", or the song's first section "VERSE", then "2", "•"); null outside the count-in. */
  countText: string | null;
  /** True on the two bars that lead into the next section, while its name is said and the beats are counted. */
  cueing: boolean;
  /** What that cue says right now ("CHORUS 3", then "1", "2" ...), to show on screen; null outside a cue. */
  cueText: string | null;
}

/**
 * The player's answer when the chart has played to its last bar: start the next song, stop, or carry on with this
 * one as it is (the chart is over, the click just keeps going).
 */
export type ChartEnd = "next" | "stop" | "continue";

type Listener = (event: TickEvent | null) => void; // null = stopped

const TICK_MS = 25;
const LOOKAHEAD_VISIBLE = 0.1; // seconds of audio scheduled ahead while the page is visible
const LOOKAHEAD_HIDDEN = 1.5; // background timers can be throttled to ~1s, so schedule further ahead
const MAX_VISUAL_QUEUE = 256;
/** About how long a frame takes from being drawn to being on screen (seconds); the beat lights are shown this much ahead. */
const DISPLAY_LEAD = 0.02;

const TICKER_SOURCE =
  "var id=null;onmessage=function(e){if(e.data==='start'){if(id===null)id=setInterval(function(){postMessage(0)}," +
  TICK_MS +
  ")}else{clearInterval(id);id=null}}";

/** 0.1 s of silence as a WAV data URI (8-bit mono). */
function silentWavDataUri(): string {
  const sampleRate = 8000;
  const samples = 800;
  const buf = new Uint8Array(44 + samples);
  const view = new DataView(buf.buffer);
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[offset + i] = s.charCodeAt(i);
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  buf.fill(128, 44); // 8-bit PCM silence is 128
  let bin = "";
  buf.forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
}

function isIos(): boolean {
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/**
 * The word for a beat of a count-in `bars` long, in its bar `bar` (from 1): the last bar counts every beat ("1 2 3 4"),
 * the one before it counts in half time ("Intro • 2 •" in two bars). In three or four bars "Intro" opens the first bar
 * instead and the half-time bar counts "1 • 2 •" ("Intro • • • | 1 • 2 • | 1 2 3 4"); the second of four only clicks.
 * One bar just counts.
 */
export function countInBeatWord(bars: number, bar: number, beats: number, beatInBar: number): { vocalKey: string; word: string } {
  if (bars <= 1 || bar >= bars) return countInWord(beats, 2, beatInBar);
  if (bar === bars - 1) {
    const word = countInWord(beats, 1, beatInBar);
    return bars > 2 && word.vocalKey === "intro" ? { vocalKey: "1", word: "1" } : word;
  }
  return bar === 1 && beatInBar === 1 ? { vocalKey: "intro", word: "INTRO" } : { vocalKey: "", word: "•" };
}

/** Count-in words for the 2-bar cue. Bar 1 is "half time", bar 2 counts every beat. */
export function countInWord(beats: number, bar: number, beatInBar: number): { vocalKey: string; word: string } {
  if (bar === 1) {
    if (beatInBar === 1) return { vocalKey: "intro", word: "INTRO" };
    const marks: Record<number, Record<number, string>> = {
      4: { 3: "2" },
      6: { 4: "2" },
      7: { 5: "2" },
      8: { 3: "2", 5: "3", 7: "4" },
    };
    const key = marks[beats]?.[beatInBar];
    return key ? { vocalKey: key, word: key } : { vocalKey: "", word: "•" };
  }
  return { vocalKey: String(beatInBar), word: String(beatInBar) };
}

/** Every spoken word that has a recording (public/sounds/vocal-<key>.wav): the section names, the digits and the letters. */
const VOCAL_FILES = [
  ...SECTION_KINDS.map((k) => k.id),
  "1", "2", "3", "4", "5", "6", "7", "8",
  // Numbered names ("Verse two") are recorded as one word each; the letters that split them follow as a separate word.
  ...Object.entries(MAX_SPOKEN_NUMBER).flatMap(([kind, max]) => Array.from({ length: max }, (_, i) => `${kind}-${i + 1}`)),
  "a", "b", "c", "d",
];

/** A count beat that falls this close to the end of the section name still plays (the name's tail is quiet). */
export const PHRASE_TAIL = 0.04;
/** The breath between a section's name and its dynamic, like a comma: "Verse two A, all in". */
const PHRASE_GAP = 0.1;
/**
 * The fastest a section's name is said when it would not be over before the section starts (a long name and dynamic in
 * one short bar). Faster also sounds higher, and past this the voice stops sounding like itself.
 */
const MAX_CUE_RATE = 1.25;

export class MetronomeEngine {
  private ctx: AudioContext | null = null;
  /** Entry node of the master chain (low shelf, then compressor). Every sound connects here. */
  private compressor: AudioNode | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private vocalBuffers: Record<string, AudioBuffer> = {};
  /** Where the speech starts and ends inside a recording (seconds), so the silence around it does not make the name drag. */
  private speechSpans = new WeakMap<AudioBuffer, [number, number]>();
  /** Sample kits, loaded the first time they are chosen. Key = "<kit>-low" or "<kit>-high"; null while loading/failed. */
  private kitBuffers: Record<string, AudioBuffer | null> = {};

  // Settings
  private bpm = 120;
  private sigBeats = 4;
  private sigUnit = 4;
  private meter: MeterInfo = meterInfo(4, 4);
  private subdivision = 1;
  private soundType: SoundKit = "digital";
  private countInEnabled = false;
  /**
   * 1 = one bar that counts every beat; 2 = a half-time "intro" bar followed by a bar counting every beat. A song with a
   * chart opens either one with the name of its first section.
   */
  private countInBars: CountInBars = 2;
  private volume = 1;
  private muted = false;

  // Transport
  private playing = false;
  private nextNoteTime = 0;
  private currentBeat = 0;
  private currentSub = 0;
  private currentBar = 1;
  private countingIn = false;
  private countInBeatIndex = 0;
  /** Spoken section cues and the end of the chart for the song that is playing; null when there is nothing to follow. */
  private plan: CuePlan | null = null;
  /** The chart ended on the last song: no more clicks are scheduled, and the engine stops once the last bar has sounded. */
  private finishing = false;
  /** The chart's end was already answered for this run ("continue"), so it isn't asked again on every click. */
  private chartDone = false;
  /** Audio time at which the phrase that names the next section is over (the count must not talk over it). */
  private phraseEnd = 0;
  /** The first section as the count-in that is playing named it ("VERSE"), or null when it said "Intro" or nothing. */
  private countInName: string | null = null;
  private onChartEnd: (() => ChartEnd) | null = null;
  private onFinished: (() => void) | null = null;

  // Timing / bookkeeping
  private silentEl: HTMLAudioElement | null = null;
  private worker: Worker | null = null;
  private workerFailed = false;
  private timeoutId: number | null = null;
  private rafId = 0;
  private visualQueue: Array<TickEvent & { time: number }> = [];
  private scheduled: Array<{ node: AudioScheduledSourceNode; time: number }> = [];
  private listeners = new Set<Listener>();

  get isPlaying() {
    return this.playing;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Create/resume the AudioContext. Call from a user gesture (required on iOS). */
  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
    try {
      // A silent buffer unlocks output on older iOS Safari.
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
  }

  /** Create the AudioContext early (it stays suspended until a tap) so samples are decoded before the first play. */
  prepare() {
    this.ensureContext();
  }

  /**
   * Play sample clicks (4/4 at 100 BPM, as many bars as the count-in length) with the current click sound,
   * so the count-in setting can be heard from the Settings page. With `spoken` the count-in is spoken over
   * the clicks; without it only the clicks play, which is what a song with the cue off sounds like.
   * Respects mute. Returns how long it lasts in seconds, or 0 when it could not start (e.g. the metronome
   * is playing). Call from a user gesture.
   */
  previewCountIn(spoken: boolean): number {
    const ctx = this.ensureContext();
    if (!ctx || this.playing) return 0;
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
    const beat = 60 / 100;
    const start = ctx.currentTime + 0.1;
    const total = 4 * this.countInBars;
    for (let i = 0; i < total; i++) {
      const bar = Math.floor(i / 4) + 1;
      const beatInBar = (i % 4) + 1;
      const time = start + i * beat;
      const { vocalKey } = countInBeatWord(this.countInBars, bar, 4, beatInBar);
      this.playSoundKit(time, true, beatInBar === 1, 1);
      if (spoken && vocalKey) this.playVocalCount(time, vocalKey, bar < this.countInBars);
    }
    return total * beat + 0.6; // seconds until the last word has finished
  }

  /** Cut off a running preview: everything not yet heard is cancelled. */
  stopPreview() {
    if (this.ctx && !this.playing) this.cancelScheduledAfter(this.ctx.currentTime);
  }

  // ---------------------------------------------------------------------------
  // For the Practice page (PracticePlayer), which plays a recording with the same clicks and voice, through the same
  // output. It does its own timing; the metronome is stopped while it plays.

  /** The audio context, made on first use. */
  audio(): AudioContext | null {
    return this.ensureContext();
  }

  /** One click at `time`: tier 1 = the first beat of a bar, 2 = another counted beat, 3 = a soft click in between. Silent while muted. */
  clickAt(time: number, tier: 1 | 2 | 3) {
    this.playSoundKit(time, tier !== 3, tier === 1, 1);
  }

  /** Say a section's name from `time` on, over by `room` seconds (see sayName). Returns when it is over, also while muted. */
  sayNameAt(time: number, say: CueSay, room: number): number {
    return this.sayName(time, say, room);
  }

  /** Say one count-in word ("2", "intro") at `time`. */
  sayCountAt(time: number, vocalKey: string, firstBar: boolean) {
    this.playVocalCount(time, vocalKey, firstBar);
  }

  /** The audio time coming out of the speaker right now, or 0 before there is a context. */
  heardTime(): number {
    return this.ctx ? this.audioTimeHeardAt(this.ctx, performance.now()) : 0;
  }

  /** Cut off every click and word scheduled after `time`. */
  cancelAfter(time: number) {
    this.cancelScheduledAfter(time);
  }

  /** Resume after the OS suspended/interrupted audio (phone call, app switch). */
  resume() {
    if (this.ctx && this.ctx.state !== "running") void this.ctx.resume().catch(() => {});
  }

  setBpm(bpm: number) {
    // Reject nonsense (NaN, 0, negative, huge): a tiny interval would spin the scheduler loop forever.
    if (Number.isFinite(bpm) && bpm >= 20 && bpm <= 400) this.bpm = bpm;
  }

  setTimeSignature(beats: number, unit: number) {
    if (!Number.isInteger(beats) || beats < 1 || beats > 16 || (unit !== 4 && unit !== 8)) return;
    this.sigBeats = beats;
    this.sigUnit = unit;
    this.rebuildMeter();
  }

  /** 1 = the count itself, 2/3/4 = split in two/three/four, 5 = swing (triplet skip). */
  setSubdivision(sub: number) {
    if (Number.isInteger(sub) && sub >= 1 && sub <= 5) {
      this.subdivision = sub;
      this.rebuildMeter();
    }
  }

  private rebuildMeter() {
    this.meter = meterInfo(this.sigBeats, this.sigUnit);
    // Changing meter mid-song: never leave the beat counter past the end of the new bar.
    if (this.currentBeat >= this.meter.beatLengths.length) {
      this.currentBeat = 0;
      this.currentSub = 0;
    }
  }

  setSoundType(type: SoundKit) {
    this.soundType = type;
    if (this.sampleKit(type)) void this.loadKit(type);
  }

  private async loadKit(kit: string) {
    const ctx = this.ctx;
    if (!ctx) return; // ensureContext() calls this again once the context exists
    await Promise.all(
      (["low", "high"] as const).map(async (part) => {
        const key = `${kit}-${part}`;
        if (key in this.kitBuffers) return;
        this.kitBuffers[key] = null;
        try {
          const res = await fetch(`/sounds/kits/${key}.wav`);
          if (res.ok) this.kitBuffers[key] = await ctx.decodeAudioData(await res.arrayBuffer());
          else delete this.kitBuffers[key];
        } catch {
          delete this.kitBuffers[key];
        }
      }),
    );
  }

  private sampleKit(id: string) {
    return SAMPLE_KITS.find((k) => k.id === id);
  }

  /**
   * Sample kits play the original file untouched: the "high" file on the downbeat, "low" on the other beats,
   * "low" a bit softer on subdivisions. They skip the low shelf and the compressor (those are tuned for the
   * synth kits) and go straight to the master volume. `gain` only evens out loudness between kits.
   */
  private playSampleKit(time: number, kit: { id: string; high: number; low: number }, tier1: boolean, tier2: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const buffer = this.kitBuffers[`${kit.id}-${tier1 ? "high" : "low"}`];
    if (!buffer) return; // still loading: skip this click rather than playing the wrong sound
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = tier1 ? kit.high : tier2 ? kit.low : kit.low * 0.82;
    source.connect(gain).connect(this.master);
    source.start(time);
    this.track(source, time);
  }

  setCountIn(enabled: boolean) {
    this.countInEnabled = enabled;
  }

  /** The spoken cues and chart end to follow (counted in song bars from 1), or null for none. */
  setCuePlan(plan: CuePlan | null) {
    this.plan = plan && (plan.bars.size > 0 || plan.endBar > 0 || plan.opening) ? plan : null;
    this.chartDone = false;
  }

  /** The stretch of a recording that holds the speech (a little silence kept on both sides), cached. */
  private speechSpan(buffer: AudioBuffer): [number, number] {
    const known = this.speechSpans.get(buffer);
    if (known) return known;
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    const floor = peak * 0.04;
    let first = 0;
    while (first < data.length && Math.abs(data[first]) < floor) first++;
    let last = data.length - 1;
    while (last > first && Math.abs(data[last]) < floor) last--;
    const span: [number, number] = [Math.max(0, first / buffer.sampleRate - 0.01), Math.min(buffer.duration, last / buffer.sampleRate + 0.03)];
    this.speechSpans.set(buffer, span);
    return span;
  }

  /** How long the spoken part of a recording lasts, in seconds. */
  private speechLength(buffer: AudioBuffer): number {
    const [from, to] = this.speechSpan(buffer);
    return to - from;
  }

  /**
   * Play only the spoken part of a recording at `time` (its leading silence is skipped), `rate` times as fast. Returns
   * when it is over, also when muted, so the screen keeps the name up just as long whether it is heard or not.
   */
  private playSpeech(time: number, buffer: AudioBuffer, rate = 1): number {
    const [from, to] = this.speechSpan(buffer);
    const ctx = this.ctx;
    if (ctx && this.compressor && !this.muted) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const boost = ctx.createGain();
      boost.gain.value = 5.0;
      source.connect(boost).connect(this.compressor);
      source.start(time, from, to - from); // the length is counted in the recording's own time, before the rate
      this.track(source, time);
    }
    return time + (to - from) / rate;
  }

  /**
   * `onEnd` is asked when the song has played the last bar of its chart. It switches the settings over to the next
   * song and answers "next" (the engine then starts that song right on the beat, with its count-in when it has one),
   * or answers "stop" (the engine lets the last bar finish, then calls `onFinished`).
   */
  setChartHandlers(onEnd: (() => ChartEnd) | null, onFinished: (() => void) | null) {
    this.onChartEnd = onEnd;
    this.onFinished = onFinished;
  }

  setCountInBars(bars: number) {
    if (isCountInBars(bars)) this.countInBars = bars;
  }

  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    this.applyGain();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyGain();
  }

  /**
   * Start playback. Must run inside a user gesture handler on iOS. Returns false when audio is unavailable.
   * `withCountIn: false` skips the count-in (for picking a song up in the middle).
   */
  start(withCountIn = true): boolean {
    if (this.playing) return true;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state !== "running") void ctx.resume().catch(() => {});

    this.cancelScheduledAfter(ctx.currentTime); // drop a count-in preview that may still be sounding
    this.playing = true;
    this.finishing = false;
    this.chartDone = false;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.currentBar = 1;
    this.countingIn = withCountIn && this.countInEnabled;
    this.countInBeatIndex = 0;
    this.visualQueue = [];
    this.nextNoteTime = ctx.currentTime + 0.05;

    this.startSilentKeepAlive();
    this.startTicker();
    this.schedule();
    this.startVisualLoop();
    return true;
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    this.finishing = false;
    this.countingIn = false;
    this.stopTicker();
    this.silentEl?.pause();
    cancelAnimationFrame(this.rafId);
    // Drop clicks that were scheduled ahead but haven't sounded yet.
    if (this.ctx) this.cancelScheduledAfter(this.ctx.currentTime);
    this.visualQueue = [];
    this.emit(null);
  }

  /**
   * Start the current song over right now: bar 1, with the count-in first when it is enabled.
   * Used when jumping to another song while the metronome is running, so a song with CUE on gets its count-in.
   */
  restart() {
    const ctx = this.ctx;
    if (!this.playing || !ctx) return;
    const now = ctx.currentTime;
    this.cancelScheduledAfter(now);
    this.visualQueue = this.visualQueue.filter((e) => e.time <= now);
    this.finishing = false;
    this.chartDone = false;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.currentBar = 1;
    this.countingIn = this.countInEnabled;
    this.countInBeatIndex = 0;
    this.nextNoteTime = now + 0.05;
    this.schedule();
  }

  /** Restart the bar at beat 1 right now (skips any remaining count-in). */
  sync() {
    const ctx = this.ctx;
    if (!this.playing || !ctx) return;
    const now = ctx.currentTime;
    this.cancelScheduledAfter(now);
    this.visualQueue = this.visualQueue.filter((e) => e.time <= now);
    this.finishing = false;
    this.chartDone = false;
    this.currentBeat = 0;
    this.currentSub = 0;
    this.currentBar = 1;
    this.countingIn = false;
    this.nextNoteTime = now;
    this.schedule();
  }

  // ---------------------------------------------------------------------------
  // Setup

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === "undefined") return null;
    const AudioContextClass =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;

    // iOS 17+: let Web Audio play even when the ring/silent switch is on.
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        nav.audioSession.type = "playback";
      } catch {
        // ignore
      }
    }

    const ctx = new AudioContextClass({ latencyHint: "interactive" });

    // Low shelf in front of the compressor gives every kit weight, so the click does not sound thin.
    const shelf = ctx.createBiquadFilter();
    shelf.type = "lowshelf";
    shelf.frequency.setValueAtTime(220, ctx.currentTime);
    shelf.gain.setValueAtTime(5, ctx.currentTime);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-5, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(20, ctx.currentTime);
    compressor.attack.setValueAtTime(0.001, ctx.currentTime);
    compressor.release.setValueAtTime(0.05, ctx.currentTime);

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    shelf.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    // A phone call or app switch can suspend/interrupt the context mid-song; try to bring it back.
    ctx.onstatechange = () => {
      if (this.playing && ctx.state !== "running") void ctx.resume().catch(() => {});
    };

    this.ctx = ctx;
    this.compressor = shelf; // entry of the master chain: shelf -> compressor -> master
    this.master = master;
    this.createNoiseBuffer();
    void this.loadVocalSamples();
    if (this.sampleKit(this.soundType)) void this.loadKit(this.soundType);

    // Fill a longer buffer right before the page goes to the background.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.schedule();
    });

    return ctx;
  }

  private createNoiseBuffer() {
    const ctx = this.ctx;
    if (!ctx) return;
    const size = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
  }

  private async loadVocalSamples() {
    const ctx = this.ctx;
    if (!ctx) return;
    await Promise.all(
      VOCAL_FILES.map(async (file) => {
        try {
          const res = await fetch(`/sounds/vocal-${file}.wav`);
          if (!res.ok) return;
          this.vocalBuffers[file] = await ctx.decodeAudioData(await res.arrayBuffer());
        } catch {
          // Missing sample: playVocalCount falls back to a tone.
        }
      }),
    );
  }

  private applyGain() {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.01);
    }
  }

  /**
   * iPhones with the Silent switch on mute plain Web Audio. Older iOS has no navigator.audioSession,
   * so a looping silent <audio> element (started inside the tap that starts playback) moves the page
   * to the "playback" session. Newer iOS is handled in ensureContext().
   */
  private startSilentKeepAlive() {
    const nav = navigator as Navigator & { audioSession?: unknown };
    if (nav.audioSession || !isIos()) return;
    try {
      if (!this.silentEl) {
        const el = new Audio(silentWavDataUri());
        el.loop = true;
        el.setAttribute("playsinline", "");
        this.silentEl = el;
      }
      void this.silentEl.play().catch(() => {});
    } catch {
      // ignore
    }
  }

  // ---------------------------------------------------------------------------
  // Timing

  private startTicker() {
    if (!this.worker && !this.workerFailed && typeof Worker !== "undefined") {
      try {
        const url = URL.createObjectURL(new Blob([TICKER_SOURCE], { type: "text/javascript" }));
        const worker = new Worker(url);
        worker.onmessage = () => this.schedule();
        worker.onerror = () => {
          this.workerFailed = true;
          worker.terminate();
          this.worker = null;
          if (this.playing) this.loopTimeout();
        };
        this.worker = worker;
      } catch {
        this.workerFailed = true;
        this.worker = null;
      }
    }
    if (this.worker) this.worker.postMessage("start");
    else this.loopTimeout();
  }

  private stopTicker() {
    this.worker?.postMessage("stop");
    if (this.timeoutId !== null) {
      window.clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }

  private loopTimeout() {
    if (this.timeoutId !== null) window.clearTimeout(this.timeoutId);
    this.timeoutId = window.setTimeout(() => {
      this.timeoutId = null;
      this.schedule();
      if (this.playing && !this.worker) this.loopTimeout();
    }, TICK_MS);
  }

  private schedule = () => {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    const now = ctx.currentTime;
    // If timers stalled (frozen tab), skip the missed notes instead of firing them all at once.
    if (this.nextNoteTime < now - 0.2) this.nextNoteTime = now + 0.05;
    const lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    if (this.finishing) {
      // The last bar of the last song is all scheduled; stop right as it has sounded, not before.
      if (now >= this.nextNoteTime) {
        this.stop();
        this.onFinished?.();
      }
      return;
    }
    while (!this.finishing && this.nextNoteTime < now + lookahead) {
      if (this.countingIn) this.scheduleCountInNote();
      else this.scheduleRegularNote();
    }
    // Forget nodes that have finished playing.
    if (this.scheduled.length > 64) this.scheduled = this.scheduled.filter((s) => s.time > now - 1);
  };

  /** Seconds per eighth note, derived from the BPM and what one BPM beat is in this meter. */
  private secondsPerEighth() {
    return 60 / this.bpm / this.meter.eighthsPerBpmBeat;
  }

  /** Seconds one bar lasts at the current tempo and meter. */
  private barSeconds() {
    return this.meter.totalEighths * this.secondsPerEighth();
  }

  private clickOffsets(beat: number): number[] {
    return beatClickOffsets(this.subdivision, this.meter.beatLengths[beat] ?? 2);
  }

  /**
   * Move to the click after the current one. Returns true when that wraps into a new bar.
   * Inside a beat the gap is the distance between click offsets; after the last click it runs to the next beat.
   */
  private stepForward(): boolean {
    const spe = this.secondsPerEighth();
    const beat = this.currentBeat;
    const offsets = this.clickOffsets(beat);
    const k = this.currentSub;
    if (k + 1 < offsets.length) {
      this.nextNoteTime += (offsets[k + 1] - offsets[k]) * spe;
      this.currentSub = k + 1;
      return false;
    }
    this.nextNoteTime += ((this.meter.beatLengths[beat] ?? 2) - (offsets[k] ?? 0)) * spe;
    this.currentSub = 0;
    this.currentBeat = beat + 1;
    if (this.currentBeat >= this.meter.beatLengths.length) {
      this.currentBeat = 0;
      return true;
    }
    return false;
  }

  /** Keep the position valid after the meter or subdivision changed under a running metronome. */
  private clampPosition() {
    if (this.currentBeat >= this.meter.beatLengths.length) this.currentBeat = 0;
    if (this.currentSub >= this.clickOffsets(this.currentBeat).length) this.currentSub = 0;
  }

  private scheduleRegularNote() {
    this.clampPosition();
    // The chart has played to its last bar: hand over to the next song, or finish.
    if (this.plan && !this.chartDone && this.plan.endBar > 0 && this.currentBar > this.plan.endBar && this.currentBeat === 0 && this.currentSub === 0) {
      if (this.endOfChart()) return;
    }
    const time = this.nextNoteTime;
    const offsets = this.clickOffsets(this.currentBeat);
    const isBeatStart = this.currentSub === 0;
    const isFirst = isBeatStart && this.currentBeat === 0;
    // Medium accent on the beats that carry one; every other click (e.g. 2, 3, 5, 6 in 6/8) is a soft ghost note.
    const isAccent = isBeatStart && this.meter.accentBeats.has(this.currentBeat);
    const slot = Math.floor(this.meter.beatStarts[this.currentBeat] + offsets[this.currentSub]);
    const cue = this.plan?.bars.get(this.currentBar);

    if (!this.muted) this.playSoundKit(time, isFirst || isAccent, isFirst, 1);
    if (cue && isBeatStart) this.playBarCue(time, cue, this.currentBeat + 1);
    this.pushVisual({
      time,
      beat: this.currentBeat,
      sub: this.currentSub,
      slot,
      bar: this.currentBar,
      countIn: false,
      countText: null,
      cueing: !!cue,
      cueText: cue ? this.cueText(cue, this.currentBeat + 1, time) : null,
    });

    if (this.stepForward()) this.currentBar++;
  }

  /** The chart is over. Returns true when the note about to be scheduled must not be, because the song has moved on or ended. */
  private endOfChart(): boolean {
    const answer = this.onChartEnd?.() ?? "stop";
    if (answer === "next") {
      // The next song's tempo and meter are in place; its bar 1 (or its count-in) starts right on this beat.
      this.currentBar = 1;
      this.countingIn = this.countInEnabled;
      this.countInBeatIndex = 0;
      this.clampPosition();
      return true;
    }
    if (answer === "continue") {
      this.chartDone = true;
      return false; // this click plays as usual; the chart just isn't followed any more
    }
    this.finishing = true;
    return true;
  }

  /**
   * The words a cue bar says, by beat (1-based): the section name ("Verse two A") and its dynamic ("all in") on beat 1,
   * or the beats counted out.
   */
  private playBarCue(time: number, cue: BarCue, beatInBar: number) {
    const beats = this.meter.beatLengths.length;
    if (cue.say && beatInBar === 1) {
      // The name has until its section starts: this one bar when the count shares it, else this bar and the count bar.
      this.phraseEnd = this.sayName(time, cue.say, (cue.count ? 1 : 2) * this.barSeconds());
      return;
    }
    // With a one-bar cue the count follows the name, so a beat that falls inside the name is left out.
    if (cue.count && beatInBar <= 8 && time >= this.phraseEnd - PHRASE_TAIL) {
      const { vocalKey } = countInWord(beats, 2, beatInBar);
      if (vocalKey) this.playVocalCount(time, vocalKey, false, false);
    }
  }

  /**
   * What the cue shows on screen on this beat: the name (with its dynamic on a second line) while it is being said, then
   * the beat. On a one-bar cue a beat that the count leaves out, because the name is still being said, keeps the name.
   */
  private cueText(cue: BarCue, beatInBar: number, time: number): string {
    if (cue.say && (!cue.count || beatInBar === 1 || time < this.phraseEnd - PHRASE_TAIL)) return cue.say.lines.join("\n").toUpperCase();
    return String(beatInBar);
  }

  /**
   * Say a section's name from `time` on, then its dynamic after a short breath ("Verse two A", "all in"). "Verse two" is
   * one recording and a letter ("A") follows straight after it; a word with no recording is skipped. It must be over
   * within `room` seconds, by the time the section starts: if it would run longer, the breath gets shorter, and if that
   * is not enough the words are said faster, up to MAX_CUE_RATE. Returns when it is over.
   */
  private sayName(time: number, say: CueSay, room: number): number {
    const phrases = cuePhrases(say)
      .map((words) => words.map((word) => this.vocalBuffers[word]).filter((buffer) => !!buffer))
      .filter((buffers) => buffers.length > 0);
    const speech = phrases.flat().reduce((n, buffer) => n + this.speechLength(buffer), 0);
    const breaths = phrases.length - 1;
    const gap = breaths > 0 ? Math.min(PHRASE_GAP, Math.max(0, (room - speech) / breaths)) : 0;
    const rate = Math.min(MAX_CUE_RATE, Math.max(1, speech / room));
    let end = time;
    phrases.forEach((buffers, i) => {
      if (i > 0) end += gap;
      for (const buffer of buffers) end = this.playSpeech(end, buffer, rate);
    });
    return end;
  }

  /**
   * Say one beat of the count-in and return what the screen shows for it. A song with a chart is counted in with the name
   * of its first section on the first beat: in place of "Intro" in two bars or more ("Verse, 2, 1 2 3 4"), in place of
   * "1" in one ("Verse, 3, 4"). A beat that falls while that name is still being said says nothing and keeps the name on
   * screen, like a section cue does.
   */
  private sayCountIn(time: number, beats: number, bar: number, beatInBar: number, first: boolean): string {
    const opening = this.plan?.opening;
    if (opening && first) {
      this.phraseEnd = this.sayName(time, opening, this.countInBars * this.barSeconds());
      this.countInName = opening.lines.join("\n").toUpperCase();
      return this.countInName;
    }
    if (this.countInName && time < this.phraseEnd - PHRASE_TAIL) return this.countInName;
    const { vocalKey, word } = countInBeatWord(this.countInBars, bar, beats, beatInBar);
    if (vocalKey) this.playVocalCount(time, vocalKey, bar < this.countInBars);
    return word;
  }

  /** Count-in (one to four bars). Vocals and on-screen words only on main beats; other clicks are ghost notes. */
  private scheduleCountInNote() {
    const beats = this.meter.beatLengths.length;
    const countBeat = this.countInBeatIndex % beats;
    const barNumber = Math.floor(this.countInBeatIndex / beats) + 1;
    const beatInBar = countBeat + 1;
    this.currentBeat = countBeat;
    this.clampPosition();

    const time = this.nextNoteTime;
    const offsets = this.clickOffsets(countBeat);
    const slot = Math.floor(this.meter.beatStarts[countBeat] + offsets[this.currentSub]);

    const first = this.countInBeatIndex === 0 && this.currentSub === 0;
    if (first) {
      // A new count-in: a cue that a stop or a change of song cut off is not being said any more.
      this.phraseEnd = 0;
      this.countInName = null;
    }
    if (this.currentSub === 0) {
      this.playSoundKit(time, true, beatInBar === 1, 1);
      const countText = this.sayCountIn(time, beats, barNumber, beatInBar, first);
      this.pushVisual({ time, beat: countBeat, sub: 0, slot, bar: barNumber, countIn: true, countText, cueing: false, cueText: null });
    } else {
      this.playSoundKit(time, false, false, 1);
    }

    this.stepForward();
    if (this.currentSub === 0) this.countInBeatIndex++; // a whole beat is done
    if (this.countInBeatIndex >= beats * this.countInBars) {
      this.countingIn = false;
      this.currentBeat = 0;
      this.currentSub = 0;
      this.currentBar = 1;
    }
  }

  private track(node: AudioScheduledSourceNode, time: number) {
    this.scheduled.push({ node, time });
    // The Practice page schedules through here while the metronome's own loop (which tidies up as it goes) is not running.
    if (this.scheduled.length > 512 && this.ctx) {
      const now = this.ctx.currentTime;
      this.scheduled = this.scheduled.filter((s) => s.time > now - 1);
    }
  }

  private cancelScheduledAfter(time: number) {
    const keep: typeof this.scheduled = [];
    for (const s of this.scheduled) {
      if (s.time > time) {
        try {
          s.node.stop();
          s.node.disconnect();
        } catch {
          // already stopped
        }
      } else {
        keep.push(s);
      }
    }
    this.scheduled = keep;
  }

  // ---------------------------------------------------------------------------
  // Visual sync: events are queued with their audio time and delivered on the frame they are heard.

  private pushVisual(event: TickEvent & { time: number }) {
    if (document.hidden) return; // nobody is looking; avoids an unbounded queue in the background
    this.visualQueue.push(event);
    if (this.visualQueue.length > MAX_VISUAL_QUEUE) this.visualQueue.splice(0, this.visualQueue.length - MAX_VISUAL_QUEUE);
  }

  private startVisualLoop() {
    cancelAnimationFrame(this.rafId);
    const loop = () => {
      this.drainVisuals();
      if (this.playing) this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  /**
   * The audio time that comes out of the speaker at `perfNow` (a performance.now() time). The browser's output timestamp
   * says which audio time the device was playing at a known moment, which covers every delay on the way out; without one,
   * the delays the context reports are taken off its clock.
   */
  private audioTimeHeardAt(ctx: AudioContext, perfNow: number): number {
    const now = ctx.currentTime;
    const fallback = now - ((ctx.baseLatency || 0) + (ctx.outputLatency || 0));
    if (typeof ctx.getOutputTimestamp !== "function") return fallback;
    const ts = ctx.getOutputTimestamp();
    if (!ts.contextTime || !ts.performanceTime) return fallback; // not playing yet
    const heard = ts.contextTime + (perfNow - ts.performanceTime) / 1000;
    // A stamp that is far off the clock (stale, or from before a suspend) is not trusted.
    return heard > now - 0.5 && heard < now + 0.05 ? Math.min(heard, now) : fallback;
  }

  private drainVisuals() {
    const ctx = this.ctx;
    if (!ctx) return;
    // What is drawn now reaches the screen about a frame later, so show what will be heard by then: the light then comes
    // on with the click instead of just after it. A light a hair early is hard to notice, a late one is not.
    const heard = this.audioTimeHeardAt(ctx, performance.now()) + DISPLAY_LEAD;
    let latest: TickEvent | null = null;
    while (this.visualQueue.length && this.visualQueue[0].time <= heard) {
      const e = this.visualQueue.shift()!;
      latest = { beat: e.beat, sub: e.sub, slot: e.slot, bar: e.bar, countIn: e.countIn, countText: e.countText, cueing: e.cueing, cueText: e.cueText };
    }
    if (latest) this.emit(latest);
  }

  private emit(event: TickEvent | null) {
    this.listeners.forEach((l) => l(event));
  }

  // ---------------------------------------------------------------------------
  // Sounds

  /** Play one spoken recording at `time`, at the voice level (the recordings are quiet, so they are boosted). */
  private playVocalBuffer(time: number, buffer: AudioBuffer) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.compressor) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const boost = ctx.createGain();
    boost.gain.value = 5.0;
    source.connect(boost).connect(this.compressor);
    source.start(time);
    this.track(source, time);
  }

  /** Play a spoken word. When its recording is missing, the count-in falls back to a beep; section cues stay silent. */
  private playVocalCount(time: number, vocalKey: string, isFirstBar: boolean, beepIfMissing = true) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.compressor) return;

    const buffer = this.vocalBuffers[vocalKey];
    if (!buffer && !beepIfMissing) return;
    if (buffer) {
      this.playVocalBuffer(time, buffer);
      return;
    }

    // Fallback tone when the sample is missing.
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(vocalKey === "intro" ? 900 : isFirstBar ? 600 : 500, time);
    gain.gain.setValueAtTime(5.0, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
    osc.connect(gain).connect(this.compressor);
    osc.start(time);
    osc.stop(time + 0.1);
    this.track(osc, time);
  }

  /** Low "body" of a click: a sine whose pitch drops fast, like a small drum. Gives weight under the bright top. */
  private addThump(time: number, out: AudioNode, fromHz: number, toHz: number, peak: number, decay: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(fromHz, time);
    osc.frequency.exponentialRampToValueAtTime(toHz, time + 0.035);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + decay);
    osc.connect(g).connect(out);
    osc.start(time);
    osc.stop(time + decay + 0.02);
    this.track(osc, time);
  }

  /** 3-tier dynamics: tier 1 = downbeat, tier 2 = other beats, tier 3 = subdivisions (ghost notes). */
  private playSoundKit(time: number, isMain: boolean, isFirst: boolean, level: number) {
    const ctx = this.ctx;
    if (!ctx || this.muted || !this.compressor) return;

    const tier1 = isFirst;
    const tier2 = isMain && !isFirst;

    let out: AudioNode = this.compressor;
    if (level !== 1) {
      const scale = ctx.createGain();
      scale.gain.value = level;
      scale.connect(this.compressor);
      out = scale;
    }

    const sample = this.sampleKit(this.soundType);
    if (sample) {
      this.playSampleKit(time, sample, tier1, tier2);
      return;
    }

    const gain = ctx.createGain();

    switch (this.soundType) {
      default: {
        // digital: a bright square body plus a 3-5 ms noise tick on top. The tick is what the ear locks onto in a band mix.
        const osc = ctx.createOscillator();
        osc.type = "square";
        const [freq, peak, decay] = tier1 ? [1500, 8.0, 0.1] : tier2 ? [1150, 7.0, 0.085] : [900, 3.5, 0.05];
        osc.frequency.setValueAtTime(freq, time);
        gain.gain.setValueAtTime(peak, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + decay);
        osc.connect(gain).connect(out);
        osc.start(time);
        osc.stop(time + decay + 0.02);
        this.track(osc, time);
        this.addThump(time, out, tier1 ? 240 : tier2 ? 210 : 180, 110, tier1 ? 6 : tier2 ? 5 : 2.2, 0.1);
        if (this.noiseBuffer) {
          const tick = ctx.createBufferSource();
          tick.buffer = this.noiseBuffer;
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.setValueAtTime(3000, time);
          const tickGain = ctx.createGain();
          tickGain.gain.setValueAtTime(tier1 ? 4.0 : tier2 ? 3.5 : 1.5, time);
          tickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.008);
          tick.connect(hp).connect(tickGain).connect(out);
          tick.start(time);
          tick.stop(time + 0.02);
          this.track(tick, time);
        }
        break;
      }
    }
  }
}
