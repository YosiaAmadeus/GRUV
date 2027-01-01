import type { CueSay } from "../chart";
import type { MeterInfo } from "../music";
import type { CountInClick, PartCue, PlanClick } from "../practice";
import { PHRASE_TAIL, countInBeatWord, type MetronomeEngine, type TickEvent } from "./MetronomeEngine";

/**
 * What the Practice page shows for a click, delivered when it is heard. `bar` is the bar of the part (1-based); in a
 * count-in it is the count-in bar.
 */
export interface PracticeTick extends TickEvent {
  /** The part (mark) the click belongs to; -1 before the first mark and in a count-in. */
  part: number;
  /** How many bars that part has, when it is whole bars. */
  bars: number | null;
}

/** How the click goes with the recording: see planClicks in practice.ts. */
export interface PracticeTimeline {
  /** Different whenever anything below is (the page passes the timeline again after every save). */
  key: string;
  /** Every click of the recording, in order. */
  clicks: PlanClick[];
  /**
   * Per part (mark): where it starts, its bars when they are whole, the count-in into it (or none), whether that count-in
   * also plays when the recording plays on into the part (see PlanPart.leadIn), and the cue said over the clicks when it
   * doesn't (see partCues in practice.ts).
   */
  parts: { from: number; bars: number | null; countIn: CountInClick[] | null; leadIn: boolean; cue: PartCue | null }[];
  /** The count-in into the first bar the click plays (see PlanIntro in practice.ts), or null. */
  intro: { to: number; countIn: CountInClick[]; part: number; leadIn: boolean } | null;
  meter: MeterInfo;
  /** Say the part's name and count the count-in out loud. Without it the count-in is clicks only. */
  spoken: boolean;
  /** What the count-in into each mark says, or null for a mark with no spoken name (it is counted only). */
  says: (CueSay | null)[];
}

export type PracticeEvent = { type: "tick"; tick: PracticeTick | null } | { type: "state"; playing: boolean };

/** One pass through a stretch of the recording. A loop is a pass after a pass; a jump cuts one short and starts another. */
interface Run {
  /** Context time at which `recFrom` plays. */
  ctxStart: number;
  recFrom: number;
  /** Where the pass ends by itself: the end of the loop, or of the recording. */
  recTo: number;
  /** Context time it was cut off at (a pause, a jump), when it was. */
  cutAt: number | null;
  /** The click starts here (after a count-in it starts at the part, not before). */
  clickFrom: number;
  /** Recording time up to which its clicks are scheduled. */
  clicked: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface CountInBeat {
  time: number;
  /** Count-in bar (1 or 2). */
  bar: number;
  beat: number;
  sub: number;
  slot: number;
}

/**
 * A count-in into a part, or (with `clicks` off) the spoken cue before a part the recording plays on into: the same
 * words over the clicks that are playing there anyway, like the metronome's cue before a section.
 */
interface CountIn {
  beats: CountInBeat[];
  /** The next beat to schedule. */
  next: number;
  /** Context time it is over at: the part's first beat. */
  end: number;
  /** Recording time of the part it leads into. */
  to: number;
  /** Its own clicks (a count-in), or words only over the clicks of the recording (a cue). */
  clicks: boolean;
  /** A cue's text on screen from each beat on (a count-in shows its own ticks instead). */
  texts: { time: number; text: string }[];
  bars: number;
  /** Seconds from its first click to the part. */
  length: number;
  say: CueSay | null;
  /** The beats are counted after the name; off, a cue says only the name and shows it until it is over. */
  count: boolean;
  /** The part whose cue it is, as the recording plays on into it; -1 for a count-in. */
  part: number;
  /** When the part's name is over, and what the screen shows while it is said. */
  phraseEnd: number;
  name: string | null;
}

const TICK_MS = 25;
const LOOKAHEAD_VISIBLE = 0.15;
const LOOKAHEAD_HIDDEN = 1.5;
/** A start is scheduled this far ahead, so its first notes aren't late. */
const START_LEAD = 0.08;
/**
 * After a quiet while (or with the audio suspended) the output may have gone to sleep: browsers stop it after some
 * silence, and waking it takes a moment, which swallowed the first clicks of a count-in. Such a start is scheduled this
 * far ahead, with an inaudible signal from the tap on to wake the output up.
 */
const WAKE_LEAD = 0.3;
const QUIET_AFTER = 1;
/** Every cut in the recording (start, stop, jump, the turn of a loop) fades over this long, so it never clicks. */
const FADE = 0.006;
/** See MetronomeEngine: a light is shown this much before its click is heard. */
const DISPLAY_LEAD = 0.02;
/** A loop's next pass is queued this long before the current one ends. */
const LOOP_AHEAD = 0.3;

const TICKER_SOURCE =
  "var id=null;onmessage=function(e){if(e.data==='start'){if(id===null)id=setInterval(function(){postMessage(0)}," +
  TICK_MS +
  ")}else{clearInterval(id);id=null}}";

const runEnd = (r: Run) => r.cutAt ?? r.ctxStart + (r.recTo - r.recFrom);

/** The first click at or after `t` (binary search). */
function firstClickFrom(clicks: readonly PlanClick[], t: number): number {
  let lo = 0;
  let hi = clicks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (clicks[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Plays a song's recording with the click on top, for the Practice page. Both run on the audio clock, so the click stays
 * exactly with the recording; jumps and loops are cut on the sample. It uses the metronome's sounds and voice (through
 * the engine), but not its timing: the metronome is stopped while this plays.
 */
export class PracticePlayer {
  private buffer: AudioBuffer | null = null;
  /** The recording's volume, apart from the click's (the engine's master volume). */
  private bus: GainNode | null = null;
  private volume = 0.8;
  private timeline: PracticeTimeline | null = null;
  private loop: { from: number; to: number } | null = null;
  private playing = false;
  private runs: Run[] = [];
  private countIn: CountIn | null = null;
  /** Where the recording stands while paused. */
  private pausedAt = 0;
  /** Context time it went quiet at (a pause, the end), or -Infinity before it has played. */
  private quietFrom = -Infinity;
  private queue: Array<PracticeTick & { time: number }> = [];
  private listeners = new Set<(event: PracticeEvent) => void>();
  private worker: Worker | null = null;
  private workerFailed = false;
  private timeoutId: number | null = null;
  private rafId = 0;
  private watching = false;

  constructor(private readonly engine: MetronomeEngine) {}

  get isPlaying() {
    return this.playing;
  }

  /** Length of the loaded recording in seconds (0 without one). */
  get duration() {
    return this.buffer?.duration ?? 0;
  }

  subscribe(listener: (event: PracticeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Decode a recording file. Throws when the browser can't read it. */
  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.engine.audio();
    if (!ctx) throw new Error("Audio isn't available in this browser.");
    return ctx.decodeAudioData(data);
  }

  /** The recording to play (or none). Stops what was playing and goes back to its start. */
  setRecording(buffer: AudioBuffer | null) {
    this.pause();
    this.buffer = buffer;
    this.pausedAt = 0;
  }

  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    const ctx = this.engine.audio();
    if (this.bus && ctx) this.bus.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.01);
  }

  /** How the click goes with the recording. While playing, the clicks from now on follow the new one. */
  setTimeline(timeline: PracticeTimeline | null) {
    if ((timeline?.key ?? null) === (this.timeline?.key ?? null)) return; // the page passes it again after each save
    this.timeline = timeline;
    const ctx = this.engine.audio();
    if (this.playing && ctx) this.replan(ctx.currentTime + 0.03);
  }

  /**
   * Repeat a stretch of the recording, or stop repeating (null). While playing, the recording carries on from where it
   * is with the new end in place; it only plays into the loop from before it, so the caller jumps when it is past it.
   */
  setLoop(range: { from: number; to: number } | null) {
    const next = range && range.to - range.from >= 0.1 ? range : null;
    const same = next === this.loop || (!!next && !!this.loop && next.from === this.loop.from && next.to === this.loop.to);
    this.loop = next;
    const ctx = this.engine.audio();
    if (same || !this.playing || !ctx || !this.buffer) return;
    const at = ctx.currentTime + START_LEAD;
    const pos = this.recAt(at);
    if (pos === null) return; // still in the silence before the recording: the pass that is queued ends where it did
    // A count-in under way carries on into its part: its clicks and words from here on are put back after the cut, and
    // the recording's own clicks still wait for the part (they would play on top of the count-in otherwise).
    const c = this.countIn && at < this.countIn.end ? this.countIn : null;
    this.cut(at);
    if (c) {
      const left = c.beats.findIndex((b) => b.time >= at - 0.0005);
      c.next = left < 0 ? c.beats.length : left;
      c.texts = c.texts.filter((t) => t.time < at);
    } else this.countIn = null;
    this.runs.push(this.startRun(at, pos, this.endFrom(pos), c?.clicks ? Math.max(pos, c.to) : pos));
    this.schedule();
  }

  /** The recording time of the part a count-in under way leads into (not a cue), or null. */
  countingTo(): number | null {
    const ctx = this.engine.audio();
    const c = this.countIn;
    return c && c.clicks && ctx && ctx.currentTime < c.end ? c.to : null;
  }

  /** Where the recording is (seconds), as it is heard right now. */
  position(): number {
    if (!this.playing) return this.pausedAt;
    const pos = this.recAt(this.engine.heardTime());
    return Math.min(this.duration, Math.max(0, pos ?? 0));
  }

  /** Play from `from` (seconds into the recording) right away, with no count-in. Returns false when it can't. */
  play(from: number): boolean {
    return this.begin(from, null);
  }

  /** Play the part at mark `index`: a count-in first (when it has one), over the recording that leads into it, then the part. */
  playMark(index: number): boolean {
    const part = this.timeline?.parts[index];
    return part ? this.begin(part.from, index) : false;
  }

  /** Play from the top: the count-in into the first bar the click plays, then on from there. */
  playIntro(): boolean {
    const intro = this.timeline?.intro;
    return intro ? this.begin(intro.to, "intro") : false;
  }

  /** Move to `to` (seconds): playing on from there when playing, else just the new place to start from. */
  seek(to: number) {
    const pos = Math.min(Math.max(0, to), this.duration);
    if (this.playing) this.begin(pos, null);
    else this.pausedAt = pos;
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = this.position();
    const ctx = this.engine.audio();
    if (ctx) this.cut(ctx.currentTime);
    if (ctx) this.quietFrom = ctx.currentTime;
    this.stopLoops();
    this.emit({ type: "tick", tick: null });
    this.emit({ type: "state", playing: false });
  }

  // ---------------------------------------------------------------------------

  private emit(event: PracticeEvent) {
    this.listeners.forEach((l) => l(event));
  }

  /** Queue what the screen shows for a click, in the order they are heard. */
  private pushTick(tick: PracticeTick & { time: number }) {
    if (document.hidden) return; // nobody is looking
    const q = this.queue;
    q.push(tick);
    if (q.length > 1 && q[q.length - 2].time > tick.time) q.sort((a, b) => a.time - b.time);
    if (q.length > 256) q.splice(0, q.length - 256);
  }

  private begin(from: number, mark: number | "intro" | null): boolean {
    const ctx = this.engine.audio();
    const buffer = this.buffer;
    if (!ctx || !buffer) return false;
    const asleep = ctx.state !== "running" || (!this.playing && ctx.currentTime - this.quietFrom > QUIET_AFTER);
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
    this.watch(ctx);
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = this.volume;
      this.bus.connect(ctx.destination);
    }
    const at = ctx.currentTime + (asleep ? WAKE_LEAD : START_LEAD);
    if (asleep) this.wake(ctx, at);
    this.cut(at);
    this.countIn = null;

    let recFrom = Math.min(Math.max(0, from), buffer.duration);
    let ctxStart = at;
    let clickFrom = recFrom;
    const tl = this.timeline;
    const intro = mark === "intro" ? (tl?.intro ?? null) : null;
    const part = intro ? { from: intro.to, countIn: intro.countIn } : typeof mark === "number" ? tl?.parts[mark] : undefined;
    const sayFor = intro ? intro.part : typeof mark === "number" ? mark : -1;
    if (tl && part && part.countIn?.length) {
      // The count-in plays on the beats that lead into the part, over the recording there.
      this.countIn = this.planCountIn(at, part.from, part.countIn, tl.spoken && sayFor >= 0 ? (tl.says[sayFor] ?? null) : null);
      clickFrom = part.from;
      recFrom = part.countIn[0].t;
      if (recFrom < 0) {
        // The part starts sooner than a count-in lasts: the count-in starts over silence, and the recording joins in.
        ctxStart = at - recFrom;
        recFrom = 0;
      }
    }
    const recTo = this.endFrom(recFrom);
    if (recTo - recFrom < 0.02) return false;
    this.runs.push(this.startRun(ctxStart, recFrom, recTo, clickFrom));
    if (!this.playing) {
      this.playing = true;
      this.startTicker();
      this.startVisuals();
      this.emit({ type: "state", playing: true });
    }
    this.schedule();
    return true;
  }

  /**
   * Wake the output up before a start at `at`: a signal far below hearing (-80 dB) from now until just after it. A
   * silent buffer wouldn't do, as the browser goes by whether the output is silent.
   */
  private wake(ctx: AudioContext, at: number) {
    try {
      const source = ctx.createConstantSource();
      source.offset.value = 1e-4;
      source.connect(ctx.destination);
      source.start();
      source.stop(at + 0.1);
      source.onended = () => source.disconnect();
    } catch {
      // No ConstantSourceNode (old browsers): the longer lead alone has to do.
    }
  }

  /** Where a pass that starts at `pos` ends: the end of the loop when it plays into the loop, else the end of the recording. */
  private endFrom(pos: number): number {
    return this.loop && pos < this.loop.to ? this.loop.to : this.duration;
  }

  /** The recording time playing at context time `time`, or null before the recording has started. */
  private recAt(time: number): number | null {
    let pos: number | null = null;
    for (const r of this.runs) {
      if (time >= r.ctxStart) pos = r.recFrom + (Math.min(time, runEnd(r)) - r.ctxStart);
    }
    return pos;
  }

  private startRun(when: number, recFrom: number, recTo: number, clickFrom: number): Run {
    const ctx = this.engine.audio()!;
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    const gain = ctx.createGain();
    const end = when + (recTo - recFrom);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(1, when + FADE);
    if (recTo < this.duration - 0.001) {
      gain.gain.setValueAtTime(1, Math.max(when + FADE, end - FADE));
      gain.gain.linearRampToValueAtTime(0, end);
    }
    source.connect(gain).connect(this.bus!);
    source.start(when, recFrom);
    source.stop(end + FADE);
    return { ctxStart: when, recFrom, recTo, cutAt: null, clickFrom, clicked: Math.max(recFrom, clickFrom), source, gain };
  }

  /** Cut off everything from `at` on: the passes of the recording (faded), and the clicks and words not yet heard. */
  private cut(at: number) {
    for (const r of this.runs) {
      if (runEnd(r) <= at) continue;
      const g = r.gain.gain;
      g.cancelScheduledValues(at);
      g.setValueAtTime(at > r.ctxStart ? 1 : 0, at);
      g.linearRampToValueAtTime(0, at + FADE);
      try {
        r.source.stop(Math.max(at, r.ctxStart) + FADE);
      } catch {
        // A browser that takes only one stop() per pass: the fade has silenced it, so let it go once that is over.
        const gain = r.gain;
        window.setTimeout(() => gain.disconnect(), Math.max(0, at - this.engine.audio()!.currentTime + FADE) * 1000 + 50);
      }
      r.cutAt = Math.max(at, r.ctxStart);
    }
    this.engine.cancelAfter(at - 0.0005);
    this.queue = this.queue.filter((e) => e.time < at);
  }

  /**
   * Schedule the clicks again from `at` on, after the timeline changed. A count-in under way plays out as it was planned
   * (the marks don't change it), so the part's name isn't cut off halfway.
   */
  private replan(at: number) {
    const from = Math.max(at, this.countIn?.end ?? 0);
    this.engine.cancelAfter(from - 0.0005);
    this.queue = this.queue.filter((e) => e.time < from);
    for (const r of this.runs) {
      const start = Math.max(r.ctxStart, from);
      if (start >= runEnd(r)) continue;
      r.clicked = Math.min(r.clicked, Math.max(r.recFrom + (start - r.ctxStart), r.clickFrom));
    }
    this.schedule();
  }

  /** The count-in's clicks on the context clock, its first one at `at`. */
  private planCountIn(at: number, partFrom: number, clicks: CountInClick[], say: CueSay | null, own = true, count = true, part = -1): CountIn {
    const first = clicks[0].t;
    const beats: CountInBeat[] = clicks.map((c) => ({ time: at + (c.t - first), bar: c.bar, beat: c.beat, sub: c.sub, slot: c.slot }));
    const bars = clicks.reduce((n, c) => Math.max(n, c.bar), 1);
    const length = partFrom - first;
    // With no name to say, it is counted.
    const counted = count || !say;
    const end = at + length;
    return { beats, next: 0, end, to: partFrom, clicks: own, texts: [], bars, length, say, count: counted, part, phraseEnd: 0, name: null };
  }

  /** Schedule the count-in's (or cue's) beats that come before `horizon`. */
  private scheduleCountIn(horizon: number, tl: PracticeTimeline) {
    const c = this.countIn;
    if (c) while (c.next < c.beats.length && c.beats[c.next].time < horizon) this.scheduleCountInBeat(c, c.beats[c.next++], tl);
  }

  /** What a cue shows at context time `time` (a click of the recording under it), or null when no cue is being said. */
  private cueAt(time: number): string | null {
    const c = this.countIn;
    if (!c || c.clicks || !c.beats.length || time < c.beats[0].time - 0.0005 || time >= c.end - 0.0005) return null;
    let text: string | null = null;
    for (const t of c.texts) if (t.time <= time + 0.0005) text = t.text;
    return text;
  }

  /** One beat of the count-in: its click, its word (like the metronome's: the part's name first, then the count), what it shows. */
  private scheduleCountInBeat(c: CountIn, b: CountInBeat, tl: PracticeTimeline) {
    if (b.sub !== 0) {
      if (c.clicks) this.engine.clickAt(b.time, 3);
      return;
    }
    if (c.clicks) this.engine.clickAt(b.time, b.beat === 0 ? 1 : 2);
    const beats = tl.meter.beatLengths.length;
    const beatInBar = b.beat + 1;
    let text: string;
    if (b.bar === 1 && b.beat === 0 && c.say) {
      c.phraseEnd = this.engine.sayNameAt(b.time, c.say, c.length);
      c.name = c.say.lines.join("\n").toUpperCase();
      text = c.name;
    } else if (c.name && (!c.count || (!c.clicks && b.bar < c.bars) || b.time < c.phraseEnd - PHRASE_TAIL)) {
      // A cue that only names the part shows the name until it is over. A two-bar cue (not a count-in) says only the name
      // in its first bar, as the metronome's does: "Chorus 1" | 1 2 3 4.
      text = c.name;
    } else if (tl.spoken) {
      // A part with no spoken name is counted "1, 2, 1 2 3 4": the "Intro" of the metronome's count-in would be wrong here.
      // In three or four bars, where the half-time bar has its own "1", the first bar only clicks.
      const word = countInBeatWord(c.bars, b.bar, beats, beatInBar);
      const intro = word.vocalKey === "intro";
      const key = intro ? (c.bars === 2 ? "1" : "") : word.vocalKey;
      if (key) this.engine.sayCountAt(b.time, key, b.bar < c.bars);
      text = intro ? (key || "•") : word.word;
    } else {
      text = String(beatInBar);
    }
    if (c.clicks) this.pushTick({ time: b.time, beat: b.beat, sub: 0, slot: b.slot, bar: b.bar, countIn: true, countText: text, cueing: false, cueText: null, part: -1, bars: null });
    else c.texts.push({ time: b.time, text });
  }

  private schedule = () => {
    const ctx = this.engine.audio();
    const tl = this.timeline;
    if (!ctx || !this.playing || !this.buffer) return;
    const now = ctx.currentTime;
    const horizon = now + (document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE);

    // The next pass of a loop, queued before this one ends so the turn is seamless.
    if (this.loop) {
      let last = this.runs[this.runs.length - 1];
      while (last && last.cutAt === null && runEnd(last) < horizon + LOOP_AHEAD) {
        last = this.startRun(runEnd(last), this.loop.from, this.loop.to, this.loop.from);
        this.runs.push(last);
      }
    }

    if (tl) {
      for (const r of this.runs) {
        const until = Math.min(horizon, runEnd(r));
        if (until <= r.ctxStart) continue;
        const recUntil = r.recFrom + (until - r.ctxStart);
        if (recUntil <= r.clicked) continue;
        // Playing on into a part that has no click before it: its count-in comes in as it would after a jump.
        const leads = tl.parts.map((part, index) => ({ from: part.from, countIn: part.countIn, leadIn: part.leadIn, say: index }));
        if (tl.intro) leads.push({ from: tl.intro.to, countIn: tl.intro.countIn, leadIn: tl.intro.leadIn, say: tl.intro.part });
        for (const lead of leads) {
          const first = lead.countIn?.[0]?.t;
          // (A pass that ends where the part starts, the turn of a loop, never gets to it.)
          if (!lead.leadIn || first === undefined || first < r.clicked || first >= recUntil || first < r.recFrom || lead.from >= r.recTo) continue;
          const say = tl.spoken && lead.say >= 0 ? (tl.says[lead.say] ?? null) : null;
          this.countIn = this.planCountIn(r.ctxStart + (first - r.recFrom), lead.from, lead.countIn!, say);
        }
        // Playing on into a part over the clicks: its name (and dynamic) is said before it, then the count, as the
        // metronome cues a section (see partCues). Not where its count-in plays anyway (a jump to it, a lead-in). Where the
        // cue's first bar is missed (a count-in into the part before still has it, after a jump to a short part, or the
        // recording starts after it), its last bar says it all: the name, then the beats left.
        if (tl.spoken) {
          tl.parts.forEach((part, p) => {
            const cue = part.cue;
            const say = tl.says[p];
            if (!cue || !say || part.leadIn || part.from >= r.recTo) return;
            for (const clicks of cue.short ? [cue.clicks, cue.short] : [cue.clicks]) {
              const first = clicks[0].t;
              if (first < r.clicked || first >= recUntil || first < r.recFrom || first < r.clickFrom) continue;
              const at = r.ctxStart + (first - r.recFrom);
              const c = this.countIn;
              if (c && c.clicks && at < c.end - 0.001) continue; // a count-in still has it
              if (c && !c.clicks && c.part === p && at < c.end + 0.001) continue; // its cue is being said, or has just said the name
              // The cue into the part before starts here too (its first bar was missed): it keeps the bar, this one's last bar follows.
              if (c && !c.clicks && c.part !== p && Math.abs(c.beats[0].time - at) < 0.001) continue;
              this.scheduleCountIn(at, tl); // what is left before it of the one it takes over from (a long lookahead)
              this.countIn = this.planCountIn(at, clicks === cue.short ? part.from : cue.to, clicks, say, false, cue.count, p);
            }
          });
        }
        this.scheduleCountIn(Math.min(horizon, runEnd(r)), tl);
        for (let i = firstClickFrom(tl.clicks, r.clicked); i < tl.clicks.length && tl.clicks[i].t < recUntil; i++) {
          const click = tl.clicks[i];
          const time = r.ctxStart + (click.t - r.recFrom);
          this.engine.clickAt(time, click.tier);
          const bars = click.part >= 0 ? (tl.parts[click.part]?.bars ?? null) : null;
          const cueText = this.cueAt(time);
          this.pushTick({ time, beat: click.beat, sub: click.sub, slot: click.slot, bar: click.bar, countIn: false, countText: null, cueing: cueText !== null, cueText, part: click.part, bars });
        }
        r.clicked = recUntil;
      }
    }

    if (tl) this.scheduleCountIn(horizon, tl);

    const last = this.runs[this.runs.length - 1];
    if (!last || (!this.loop && now >= runEnd(last))) {
      // The recording has played to its end: ready to start again from the top.
      this.playing = false;
      this.pausedAt = 0;
      this.quietFrom = now;
      this.runs = [];
      this.stopLoops();
      this.emit({ type: "tick", tick: null });
      this.emit({ type: "state", playing: false });
      return;
    }
    // Passes long over are forgotten (the recent ones still tell where the recording is, as the sound reaches the ear later).
    if (this.runs.length > 2) this.runs = this.runs.filter((r, i) => i === this.runs.length - 1 || runEnd(r) > now - 2);
  };

  // ---------------------------------------------------------------------------
  // Timing and screen, as in MetronomeEngine.

  /** Keep the context running while playing (a call or another app can suspend it), and fill ahead when the page hides. */
  private watch(ctx: AudioContext) {
    if (this.watching) return;
    this.watching = true;
    ctx.addEventListener("statechange", () => {
      if (this.playing && ctx.state !== "running") void ctx.resume().catch(() => {});
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.schedule();
    });
  }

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

  private loopTimeout() {
    if (this.timeoutId !== null) window.clearTimeout(this.timeoutId);
    this.timeoutId = window.setTimeout(() => {
      this.timeoutId = null;
      this.schedule();
      if (this.playing && !this.worker) this.loopTimeout();
    }, TICK_MS);
  }

  private startVisuals() {
    cancelAnimationFrame(this.rafId);
    const loop = () => {
      const heard = this.engine.heardTime() + DISPLAY_LEAD;
      let latest: PracticeTick | null = null;
      while (this.queue.length && this.queue[0].time <= heard) {
        const { time, ...tick } = this.queue.shift()!;
        void time;
        latest = tick;
      }
      if (latest) this.emit({ type: "tick", tick: latest });
      if (this.playing) this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  /** Stop the ticker and the screen updates, and forget the plan. */
  private stopLoops() {
    this.playing = false;
    this.worker?.postMessage("stop");
    if (this.timeoutId !== null) {
      window.clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    cancelAnimationFrame(this.rafId);
    this.runs = [];
    this.countIn = null;
    this.queue = [];
  }
}
