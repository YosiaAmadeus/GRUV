// Finding the beat in a recording, for the Practice page. Four steps:
//  1. where new sounds start: an onset envelope, from the rise of a log-compressed spectrum (spectral flux);
//  2. how fast the beats come: the onsets' autocorrelation, from the recording alone (the song's BPM only picks half or
//     double the tempo found, when it is one of those);
//  3. the band's tempo through the song: the same autocorrelation over 16 beats at a time, so a hit, a push, a fill or a
//     loud part doesn't move it but a band that speeds up or drags is followed, and a part with no beat keeps the tempo
//     around it (tempoCurve);
//  4. where each beat is: dynamic programming that follows the onsets and keeps to that tempo (Ellis 2007, as in
//     librosa), firmly where it is clear so louder offbeats don't slide the beat onto the and; the click starts where
//     the band does, stops where it stops, and follows a slowing into the last chord or a last chord pushed early.
// Plain arithmetic on samples, no browser APIs, so it runs in tests too. The page runs the long part a slice at a time
// (analyzeChannels), so the screen and the recording keep going while it works.

/** Bump when the analysis changes: what devices kept from an older one is done again. */
export const ANALYSIS_VERSION = 1;

/** The rate the recording is analysed at: enough for drums and strums, light enough for a phone. */
const TARGET_RATE = 11025;
/** Samples in one spectrum (about 46 ms at the analysis rate). */
const FRAME = 512;
/** Spectra per second, about. */
const FPS = 100;
/** How strongly the spectrum is log-compressed, so a quiet part's onsets count like a loud part's. */
const GAMMA = 100;
/** The low band (kick drum, bass) is below this, in Hz. It helps tell the first beat of a bar. */
const LOW_HZ = 160;
/**
 * How little the pace may bend from one beat to the next (librosa's tightness): firmly where the tempo is clear, so a
 * stretch of louder offbeats (an open hat on every and, accents pushed early) doesn't slide the beat off the kick, as
 * it did by half a beat over 8 beats at 300; loosely where it isn't (hits, a ring-out, a free part), so the band's own
 * last hits are followed.
 */
const TIGHTNESS = { clear: 3000, loose: 300 } as const;
/**
 * Where the tempo search leans when nothing else tells which of a beat's readings to take (60, 120 or 240 for the same
 * song), and how far it lets go of it (octaves): wide, so the pulse that stands out in the recording is what is found.
 * The usual weighting of a beat tracker (librosa's start_bpm and std_bpm); the song's BPM isn't used for it.
 */
const NEUTRAL_BPM = 120;
const NEUTRAL_SPREAD = 1;
/**
 * The tempos it is looked for in, unless the song's BPM says otherwise: slower than this, a piano played freely still
 * seems to repeat (a rubato piece came out at 41 BPM), and faster, the hats are taken for the beat.
 */
const SEARCH_BPM = { min: 50, max: 260 } as const;
/** The song's BPM picks half or double the tempo found instead when it is this close to it (octaves: about 7%). */
const OCTAVE_MATCH = 0.1;
/** Leading and trailing beats quieter than this (against the typical beat) are left out: silence, a pad, a fade. */
const TRIM = 0.2;
/** A beat with less onset than this (against the typical beat) is placed evenly between the beats around it. */
const WEAK = 0.3;
/**
 * How strongly the onsets must repeat at the beat (their autocorrelation there, against at no lag) for the beat to be
 * followed at all. Music with a pulse came out at 0.19 to 0.78; silence, applause and a free piano under 0.1. Kept low:
 * a click on a recording with no real beat is turned off in a tap, a song left without one is worse.
 */
const MIN_PERIODICITY = 0.1;
/**
 * Seconds added to every beat found: the spectral flux of a sharp onset peaks a little before the hit is heard, since
 * the frame starts to take it in early (measured at 10 to 12 ms on drum hits, 7 to 9 on strums and piano).
 */
export const CALIBRATION = 0.011;

/** Where new sound starts in a recording, frame by frame. */
export interface OnsetEnvelope {
  /** Frames per second. */
  fps: number;
  /** Seconds into the recording at frame 0. */
  start: number;
  /** How strongly new sound starts in each frame, over all frequencies (in standard deviations, 0 = nothing new). */
  all: Float32Array;
  /** The same in the low band only. */
  low: Float32Array;
}

// ---------------------------------------------------------------------------
// 1. Onsets

/** Average the channels into one and bring it down to about 11 kHz. Yields how far it is (0-1). */
export function* mixDown(channels: readonly Float32Array[], sampleRate: number): Generator<number, { signal: Float32Array; rate: number }> {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const total = channels.length ? Math.floor(channels[0].length / factor) : 0;
  const signal = new Float32Array(total);
  const scale = 1 / (factor * Math.max(1, channels.length));
  const BLOCK = 1 << 15;
  for (let i = 0; i < total; ) {
    const end = Math.min(total, i + BLOCK);
    for (const channel of channels) {
      for (let j = i; j < end; j++) {
        let sum = 0;
        const from = j * factor;
        for (let k = 0; k < factor; k++) sum += channel[from + k];
        signal[j] += sum * scale;
      }
    }
    i = end;
    yield i / total;
  }
  return { signal, rate: sampleRate / factor };
}

/** A radix-2 FFT of one size, in place. */
class Fft {
  private readonly reverse: Uint32Array;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;

  constructor(private readonly size: number) {
    const bits = Math.round(Math.log2(size));
    this.reverse = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reverse[i] = r;
    }
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let k = 0; k < size / 2; k++) {
      this.cos[k] = Math.cos((-2 * Math.PI * k) / size);
      this.sin[k] = Math.sin((-2 * Math.PI * k) / size);
    }
  }

  run(re: Float64Array, im: Float64Array) {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const j = this.reverse[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let length = 2; length <= n; length <<= 1) {
      const half = length >> 1;
      const stride = n / length;
      for (let start = 0; start < n; start += length) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * stride];
          const wi = this.sin[k * stride];
          const a = start + k;
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
      }
    }
  }
}

/** Bands of FFT bins: one bin each in the lows, wider and wider above (about a ninth of an octave each). */
function bandEdges(rate: number): { edges: number[]; lowBands: number } {
  const top = FRAME / 2; // bins 1 .. top-1 (no DC, no Nyquist)
  const edges = [1];
  while (edges[edges.length - 1] < top) {
    const last = edges[edges.length - 1];
    edges.push(Math.min(top, Math.max(last + 1, Math.round(last * 1.12))));
  }
  const binHz = rate / FRAME;
  let lowBands = 0;
  while (lowBands < edges.length - 1 && edges[lowBands + 1] * binHz <= LOW_HZ) lowBands++;
  return { edges, lowBands: Math.max(1, lowBands) };
}

/** Subtract the local average (about 0.2 s around), keep what rises above it, and scale to one standard deviation. */
function enhance(x: Float32Array, fps: number): Float32Array {
  const n = x.length;
  const half = Math.max(1, Math.round(0.1 * fps));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + x[i];
  const out = new Float32Array(n);
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    const v = Math.max(0, x[i] - (prefix[hi] - prefix[lo]) / (hi - lo));
    out[i] = v;
    sum += v;
    sq += v * v;
  }
  const mean = sum / Math.max(1, n);
  const std = Math.sqrt(Math.max(0, sq / Math.max(1, n) - mean * mean));
  if (std > 1e-9) for (let i = 0; i < n; i++) out[i] /= std;
  return out;
}

/** The onset envelope of a mono signal (from mixDown). Yields how far it is (0-1). */
export function* onsetEnvelope(signal: Float32Array, rate: number): Generator<number, OnsetEnvelope> {
  const hop = Math.max(1, Math.round(rate / FPS));
  const fps = rate / hop;
  const frames = signal.length >= FRAME ? Math.floor((signal.length - FRAME) / hop) + 1 : 0;
  let power = 0;
  for (let i = 0; i < signal.length; i++) power += signal[i] * signal[i];
  const level = Math.sqrt(power / Math.max(1, signal.length));
  // The same compression for a quiet master as for a loud one.
  const gain = level > 1e-6 ? 0.1 / level : 0;
  const window = new Float64Array(FRAME);
  for (let i = 0; i < FRAME; i++) window[i] = gain * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  const { edges, lowBands } = bandEdges(rate);
  const bands = edges.length - 1;
  const fft = new Fft(FRAME);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const before = new Float64Array(bands);
  const first = new Float64Array(bands);
  const second = new Float64Array(bands);
  const all = new Float32Array(frames);
  const low = new Float32Array(frames);

  // How much each band rose from the frame before (only rises count: new sound, not sound that stops).
  const flux = (k: number, now: Float64Array) => {
    let sum = 0;
    let lows = 0;
    for (let b = 0; b < bands; b++) {
      const rise = now[b] - before[b];
      before[b] = now[b];
      if (rise > 0) {
        sum += rise;
        if (b < lowBands) lows += rise;
      }
    }
    if (k > 0) {
      all[k] = sum;
      low[k] = lows;
    }
  };

  // Two frames per FFT: one in the real part, the next in the imaginary part, told apart by symmetry afterwards.
  for (let k = 0; k < frames; k += 2) {
    const a = k * hop;
    const b = (k + 1) * hop;
    const pair = k + 1 < frames;
    for (let i = 0; i < FRAME; i++) {
      re[i] = signal[a + i] * window[i];
      im[i] = pair ? signal[b + i] * window[i] : 0;
    }
    fft.run(re, im);
    for (let band = 0; band < bands; band++) {
      let e1 = 0;
      let e2 = 0;
      for (let f = edges[band]; f < edges[band + 1]; f++) {
        const zr = re[f];
        const zi = im[f];
        const cr = re[FRAME - f];
        const ci = im[FRAME - f];
        const xr = zr + cr;
        const xi = zi - ci;
        const yr = zi + ci;
        const yi = zr - cr;
        e1 += xr * xr + xi * xi;
        e2 += yr * yr + yi * yi;
      }
      first[band] = Math.log1p(GAMMA * 0.5 * Math.sqrt(e1));
      second[band] = Math.log1p(GAMMA * 0.5 * Math.sqrt(e2));
    }
    flux(k, first);
    if (pair) flux(k + 1, second);
    if ((k & 62) === 0) yield k / Math.max(1, frames);
  }
  return { fps, start: FRAME / 2 / rate, all: enhance(all, fps), low: enhance(low, fps) };
}

// ---------------------------------------------------------------------------
// 2 and 3. Tempo and beats

function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * The beat period (frames) the onsets repeat at most, and how strongly they repeat there (0-1); null when there is too
 * little to tell. It is found from the recording alone. The song's BPM only chooses between readings of the same beat:
 * when it is half or double the tempo found (a song counted in half time), that is taken instead.
 */
function estimatePeriod(o: Float32Array, fps: number, hintBpm?: number, unit: 4 | 8 = 4): { period: number; strength: number } | null {
  const n = o.length;
  // In 6/8 and 7/8 the beat counted is an eighth: twice as fast as a quarter-note beat.
  const per = unit === 8 ? 2 : 1;
  const neutral = (60 * fps) / (NEUTRAL_BPM * per);
  const minLag = Math.max(2, Math.floor((60 * fps) / 420));
  const maxLag = Math.min(n - 2, Math.ceil((60 * fps) / 25));
  const searchFrom = Math.max(minLag, Math.floor((60 * fps) / (SEARCH_BPM.max * per)));
  const searchTo = Math.min(maxLag, Math.ceil((60 * fps) / (SEARCH_BPM.min * per)));
  if (maxLag <= minLag + 2) return null;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += o[i];
  mean /= n;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = o[i] - mean;
  let zero = 0;
  for (let i = 0; i < n; i++) zero += x[i] * x[i];
  zero /= n;
  if (!(zero > 0)) return null;
  const r = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = 0, j = lag; j < n; i++, j++) s += x[i] * x[j];
    r[lag] = s / (n - lag);
  }
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = searchFrom; lag <= searchTo; lag++) {
    const octaves = Math.log2(lag / neutral) / NEUTRAL_SPREAD;
    const score = r[lag] * Math.exp(-0.5 * octaves * octaves);
    if (r[lag] > 0 && score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0) return null;
  if (hintBpm && hintBpm > 0) {
    const hint = (60 * fps) / hintBpm;
    // In /8 also a third or three times: the eighth against the dotted quarter.
    for (const factor of unit === 8 ? [2, 0.5, 3, 1 / 3] : [2, 0.5]) {
      const target = best * factor;
      if (Math.abs(Math.log2(hint / target)) > OCTAVE_MATCH) continue;
      // The onsets have to repeat there too: the strongest lag around it.
      let other = -1;
      for (let lag = Math.max(minLag, Math.floor(target * 0.93)); lag <= Math.min(maxLag, Math.ceil(target * 1.07)); lag++) {
        if (r[lag] > 0 && (other < 0 || r[lag] > r[other])) other = lag;
      }
      if (other >= 0) best = other;
      break;
    }
  }
  // Between two lags, by a parabola through the three around the peak.
  const a = r[best - 1];
  const b = r[best];
  const c = r[best + 1];
  const den = a - 2 * b + c;
  const shift = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
  return { period: best + shift, strength: b / zero };
}

/** How fast the beats come (BPM) and how steadily (see MIN_PERIODICITY); see estimatePeriod. Null when it can't tell. */
export function tempoOf(env: OnsetEnvelope, hintBpm?: number, unit: 4 | 8 = 4): { bpm: number; strength: number } | null {
  const tempo = estimatePeriod(env.all, env.fps, hintBpm, unit);
  return tempo && { bpm: (60 * env.fps) / tempo.period, strength: tempo.strength };
}

/** The beats a reading of the tempo is taken over (four bars of 4/4), as seconds at least and at most. */
const CURVE_BEATS = 16;
const CURVE_SPAN = { min: 8, max: 20 } as const;
/** Seconds from one reading of the tempo to the next. */
const CURVE_HOP = 0.5;
/** How far from the song's tempo (found over all of it) the tempo may go at a moment, as a factor either way. */
const CURVE_RANGE = 1.2;
/** The tempos tried in each reading, this fraction apart. */
const CURVE_STEP = 0.002;
/** The beat and up to this many times it are looked at in each reading: the further, the finer the reading. */
const CURVE_MULTIPLES = 4;
/**
 * What a change of tempo from one reading to the next costs: (change / CURVE_BEND)², and never more than CURVE_JUMP,
 * against how clearly the onsets repeat at a tempo in a reading (0-1). A band drifting is followed at no real cost;
 * a sudden change (a new tempo in the song) is taken when the onsets keep saying so for a second or two, not for one
 * hit or a fill.
 */
const CURVE_BEND = 0.02;
const CURVE_JUMP = 1;
/**
 * A reading that repeats less clearly than this at its best tempo, against the song's clear parts (the reading 80% of
 * the song is below), says nothing about the tempo: a free intro, a held chord, a pad, a texture with no beat. The tempo
 * around it is kept through it instead of drifting to whatever its few onsets happen to fit (a game track's beatless
 * last 20 seconds drifted from 115 to 98). The song's parts with a beat came out above 0.35 of it, those with none
 * below.
 */
const CURVE_GATE = 0.35;
const CURVE_CLEAR_PART = 0.8;

interface TempoCurve {
  /** The beat period at each frame (frames). */
  periods: Float64Array;
  /** How clearly the onsets repeat around each frame at that period or a few of it (autocorrelation, against at no lag). */
  pulse: Float64Array;
  /** Whether the tempo is clear around each frame: 1, or 0 where it was kept from around (see CURVE_GATE). */
  sure: Uint8Array;
}

/**
 * The band's tempo through the song, from how the onsets repeat over about four bars around each moment (their
 * autocorrelation, at the beat and its multiples) rather than from the beats one by one: a hit, a push, a fill or a
 * loud chorus doesn't change it, a band speeding up or slowing down over a few bars does. The readings are joined by
 * the path that best fits them while changing least (Viterbi), so a stretch with no beat (a break, a held chord) keeps
 * the tempo around it. `overall` is the period found for the whole song (frames).
 */
function tempoCurve(o: Float32Array, fps: number, overall: number): TempoCurve {
  const n = o.length;
  // The onsets less their average over two seconds around: what repeats, not how loud it is there.
  const reach = Math.round(fps);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + o[i];
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - reach);
    const hi = Math.min(n, i + reach + 1);
    x[i] = o[i] - (prefix[hi] - prefix[lo]) / (hi - lo);
  }
  const span = Math.min(CURVE_SPAN.max * fps, Math.max(CURVE_SPAN.min * fps, CURVE_BEATS * overall));
  const hop = Math.max(1, Math.round(CURVE_HOP * fps));
  const centres: number[] = [];
  for (let c = 0; c < n; c += hop) centres.push(c);
  const from = centres.map((c) => Math.max(0, Math.round(c - span / 2)));
  const to = centres.map((c) => Math.min(n, Math.round(c + span / 2)));
  const readings = centres.length;

  // Each reading's autocorrelation at the lags the tempos tried need (running sums of x[i]·x[i+lag], one lag at a time).
  const lagMin = Math.max(1, Math.floor(overall / CURVE_RANGE) - 1);
  const lagMax = Math.min(n - 1, Math.ceil(overall * CURVE_RANGE * CURVE_MULTIPLES) + 1);
  const lags = lagMax - lagMin + 1;
  const r = new Float64Array(readings * lags);
  const zero = new Float64Array(readings);
  const sums = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + x[i] * x[i];
  for (let j = 0; j < readings; j++) zero[j] = (sums[to[j]] - sums[from[j]]) / Math.max(1, to[j] - from[j]);
  for (let lag = lagMin; lag <= lagMax; lag++) {
    for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + (i + lag < n ? x[i] * x[i + lag] : 0);
    for (let j = 0; j < readings; j++) {
      const count = to[j] - lag - from[j];
      r[j * lags + lag - lagMin] = count > 0 ? (sums[to[j] - lag] - sums[from[j]]) / count : 0;
    }
  }

  // How clearly each reading repeats at each tempo tried: at the beat and its multiples that fit in the reading.
  const half = Math.round(Math.log(CURVE_RANGE) / Math.log(1 + CURVE_STEP));
  const states = 2 * half + 1;
  const period = (k: number) => overall * (1 + CURVE_STEP) ** (k - half);
  const fit = new Float64Array(readings * states);
  for (let j = 0; j < readings; j++) {
    if (!(zero[j] > 1e-9)) continue;
    const length = to[j] - from[j];
    for (let k = 0; k < states; k++) {
      const p = period(k);
      let sum = 0;
      let count = 0;
      for (let m = 1; m <= CURVE_MULTIPLES && (m === 1 || m * p <= length / 2); m++) {
        const lag = m * p - lagMin;
        const l = Math.floor(lag);
        if (l < 0 || l + 1 >= lags) break;
        sum += r[j * lags + l] + (lag - l) * (r[j * lags + l + 1] - r[j * lags + l]);
        count++;
      }
      fit[j * states + k] = count ? sum / count / zero[j] : 0;
    }
  }
  // A reading with no clear tempo leaves the path as it is (see CURVE_GATE).
  const best = new Float64Array(readings);
  for (let j = 0; j < readings; j++) for (let k = 0; k < states; k++) best[j] = Math.max(best[j], fit[j * states + k]);
  const sounding = Array.from(best).filter((_, j) => zero[j] > 1e-9).sort((a, b) => a - b);
  const clearPart = sounding.length ? sounding[Math.min(sounding.length - 1, Math.floor(CURVE_CLEAR_PART * sounding.length))] : 0;
  const heard = new Uint8Array(readings);
  for (let j = 0; j < readings; j++) {
    if (best[j] >= CURVE_GATE * clearPart) heard[j] = 1;
    else fit.fill(0, j * states, (j + 1) * states);
  }

  // The path through the readings that fits best while changing least.
  const near = Math.max(1, Math.floor(CURVE_BEND * Math.sqrt(CURVE_JUMP) / CURVE_STEP));
  const back = new Int32Array(readings * states);
  let score = new Float64Array(states);
  let next = new Float64Array(states);
  for (let k = 0; k < states; k++) score[k] = fit[k];
  for (let j = 1; j < readings; j++) {
    let top = 0;
    for (let k = 1; k < states; k++) if (score[k] > score[top]) top = k;
    for (let k = 0; k < states; k++) {
      let best = score[top] - CURVE_JUMP;
      let arg = top;
      for (let q = Math.max(0, k - near); q <= Math.min(states - 1, k + near); q++) {
        const bend = ((k - q) * CURVE_STEP) / CURVE_BEND;
        const s = score[q] - bend * bend;
        if (s > best) {
          best = s;
          arg = q;
        }
      }
      next[k] = fit[j * states + k] + best;
      back[j * states + k] = arg;
    }
    [score, next] = [next, score];
  }
  const path = new Int32Array(readings);
  for (let k = 1; k < states; k++) if (score[k] > score[path[readings - 1]]) path[readings - 1] = k;
  for (let j = readings - 1; j > 0; j--) path[j - 1] = back[j * states + path[j]];

  // How clearly each reading repeats at its tempo: at the beat or a few of it, whichever most (a sparse part in time,
  // a hit or two a bar, repeats at the bar).
  const clear = new Float64Array(readings);
  for (let j = 0; j < readings; j++) {
    if (!(zero[j] > 1e-9)) continue;
    const p = period(path[j]);
    let most = -Infinity;
    for (let m = 1; m <= CURVE_MULTIPLES && (m === 1 || m * p <= (to[j] - from[j]) / 2); m++) {
      const lag = m * p - lagMin;
      const l = Math.floor(lag);
      if (l < 0 || l + 1 >= lags) break;
      most = Math.max(most, r[j * lags + l] + (lag - l) * (r[j * lags + l + 1] - r[j * lags + l]));
    }
    clear[j] = Number.isFinite(most) ? most / zero[j] : 0;
  }

  // Frame by frame, between the readings.
  const periods = new Float64Array(n);
  const pulse = new Float64Array(n);
  const sure = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const at = i / hop;
    const j = Math.min(readings - 1, Math.floor(at));
    const k = Math.min(readings - 1, j + 1);
    const w = Math.min(1, at - j);
    periods[i] = Math.exp((1 - w) * Math.log(period(path[j])) + w * Math.log(period(path[k])));
    pulse[i] = (1 - w) * clear[j] + w * clear[k];
    sure[i] = heard[Math.min(readings - 1, Math.round(at))];
  }
  return { periods, pulse, sure };
}

/** The onsets lightly smoothed (a Gaussian a 32nd of a beat wide), which is what the beats are placed on. */
function localScore(o: Float32Array, period: number): Float64Array {
  const n = o.length;
  const reach = Math.max(1, Math.round(period));
  const kernel = new Float64Array(2 * reach + 1);
  for (let k = -reach; k <= reach; k++) kernel[k + reach] = Math.exp(-0.5 * ((k * 32) / period) ** 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const lo = Math.max(0, i - reach);
    const hi = Math.min(n - 1, i + reach);
    for (let j = lo; j <= hi; j++) s += o[j] * kernel[j - i + reach];
    out[i] = s;
  }
  return out;
}

/**
 * The chain of beats that best follows the onsets at the pace given, bending it as little as `tightness` says (both
 * per frame). Frames, in order.
 */
function dynamicBeats(local: Float64Array, periods: Float64Array, tightness: Float64Array): number[] {
  const n = local.length;
  const cum = new Float64Array(n);
  const back = new Int32Array(n);
  let top = 0;
  let maxPeriod = 1;
  for (let i = 0; i < n; i++) {
    if (local[i] > top) top = local[i];
    if (periods[i] > maxPeriod) maxPeriod = periods[i];
  }
  const floor = 0.01 * top;
  const logs = new Float64Array(Math.ceil(2 * maxPeriod) + 2);
  for (let d = 1; d < logs.length; d++) logs[d] = Math.log(d);
  let started = false;
  for (let i = 0; i < n; i++) {
    const p = periods[i];
    const logP = Math.log(p);
    const near = Math.max(1, Math.round(p / 2));
    const far = Math.round(2 * p);
    let best = -Infinity;
    let from = -1;
    for (let d = near; d <= far; d++) {
      const x = logs[d] - logP;
      const score = (i >= d ? cum[i - d] : 0) - tightness[i] * x * x;
      if (score > best) {
        best = score;
        from = i - d;
      }
    }
    cum[i] = local[i] + best;
    if (!started && local[i] < floor) back[i] = -1;
    else {
      back[i] = from;
      started = true;
    }
  }
  // The last beat: the last peak of the running score that is at least half a typical peak.
  const peaks: number[] = [];
  for (let i = 1; i < n - 1; i++) if (cum[i] > cum[i - 1] && cum[i] >= cum[i + 1]) peaks.push(i);
  if (!peaks.length) return [];
  const typical = median(peaks.map((i) => cum[i]));
  let last = -1;
  for (let k = peaks.length - 1; k >= 0 && last < 0; k--) if (cum[peaks[k]] * 2 > typical) last = peaks[k];
  if (last < 0) return [];
  const beats = [last];
  while (back[beats[beats.length - 1]] >= 0) beats.push(back[beats[beats.length - 1]]);
  return beats.reverse();
}

/**
 * Leave out the quiet beats at the start and the end: from the first one where three of four in a row are strong, to
 * the last strong one with another among the three before it (a sparse ending in time, a hit or two a bar, keeps its
 * beats; one that only rings out is left out where the beat stops repeating, see keepPulse). A beat's strength is the
 * onset at most two frames from it, where it is placed later (see peakNear).
 */
function trimBeats(beats: number[], local: Float64Array): number[] {
  const n = beats.length;
  if (n < 4) return beats;
  const s = beats.map((f) => {
    let most = local[f];
    for (let k = Math.max(0, f - 2); k <= Math.min(local.length - 1, f + 2); k++) most = Math.max(most, local[k]);
    return most;
  });
  const rms = Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / n);
  const strong = s.map((v) => v > TRIM * rms);
  const run = (from: number, dir: 1 | -1) => {
    let count = 0;
    for (let k = 0; k < 4; k++) {
      const i = from + k * dir;
      if (i >= 0 && i < n && strong[i]) count++;
    }
    return strong[from] && count >= 3;
  };
  let first = 0;
  while (first < n && !run(first, 1)) first++;
  let last = n - 1;
  while (last > first && !(strong[last] && strong.slice(Math.max(0, last - 3), last).some(Boolean))) last--;
  return first < n ? beats.slice(first, last + 1) : [];
}

/**
 * Leading and trailing beats are left out where the onsets hardly repeat at the beat, against how clearly they do
 * through the song (this share of it): a free intro (a piano or a voice out of time), a held last chord. A quiet intro
 * played in time keeps its beats. Measured against the song itself, since a live recording repeats far less clearly
 * than a studio one all through.
 */
const PULSE_SHARE = 0.35;
/** The beats in a row, each with an onset, that the click starts with. */
const START_RUN = 4;

function keepPulse(beats: number[], pulse: Float64Array): number[] {
  const at = beats.map((f) => pulse[Math.min(pulse.length - 1, Math.max(0, Math.round(f)))]);
  const typical = median(at);
  if (!(typical > 0)) return beats;
  let first = 0;
  let last = beats.length - 1;
  while (first <= last && at[first] < PULSE_SHARE * typical) first++;
  while (last >= first && at[last] < PULSE_SHARE * typical) last--;
  return beats.slice(first, last + 1);
}

/**
 * How a band slowing down into the last chord (a ritardando) is followed past the beats found at the song's tempo:
 * each next beat is the strongest onset a little before or later than the last gap ([early, late] of it), at least
 * this strong against a typical beat. The last chord may come early instead, pushed into its beat (from `pushed` of the
 * gap on, often an eighth early): that beat still gets its click, on time, so the count ends where the band does (on the 1).
 */
const FOLLOW = { early: 0.92, late: 1.2, pushed: 0.4, height: 0.5 } as const;

/**
 * The beats after the last one found, where the band slows down to the end: from the last beat on an onset, on along
 * the strong onsets that come a little later each time. Stops at the first gap with none (the last chord ringing), or
 * on the last chord pushed early with nothing after it but its ring: then `pushed`, and that beat is left for the caller
 * to place (see trackBeats). `at` is in frames, each on its onset.
 */
function followOn(at: number[], o: Float32Array, typical: number): { beats: number[]; pushed: boolean } {
  const out: number[] = [];
  if (at.length < 2) return { beats: out, pushed: false };
  // The strongest onset from one frame to another, at least FOLLOW.height of a typical beat; -1 when there is none.
  const strongest = (from: number, to: number) => {
    let best = -1;
    for (let f = Math.max(1, Math.ceil(from)); f <= Math.min(o.length - 2, Math.floor(to)); f++) {
      if (o[f] > o[f - 1] && o[f] >= o[f + 1] && o[f] >= FOLLOW.height * typical && (best < 0 || o[f] > o[best])) best = f;
    }
    return best;
  };
  let prev = at[at.length - 1];
  let gap = prev - at[at.length - 2];
  for (;;) {
    const best = strongest(prev + FOLLOW.early * gap, prev + FOLLOW.late * gap);
    if (best < 0) {
      // Only when the recording goes on long enough after it to tell that nothing follows (not one cut off mid-song).
      const pushed = strongest(prev + FOLLOW.pushed * gap, prev + FOLLOW.early * gap);
      const after = pushed + FOLLOW.late * gap;
      return { beats: out, pushed: pushed >= 0 && after < o.length - 2 && strongest(pushed + FOLLOW.pushed * gap, after) < 0 };
    }
    const next = peakNear(o, best).at;
    out.push(next);
    gap = next - prev;
    prev = next;
  }
}

/** The highest onset within two frames of `frame`, and where it is between frames (by a parabola). */
function peakNear(o: Float32Array, frame: number): { at: number; height: number } {
  const n = o.length;
  let m = Math.min(n - 1, Math.max(0, Math.round(frame)));
  const centre = m;
  for (let k = Math.max(0, centre - 2); k <= Math.min(n - 1, centre + 2); k++) if (o[k] > o[m]) m = k;
  if (m <= 0 || m >= n - 1) return { at: m, height: o[m] };
  const a = o[m - 1];
  const b = o[m];
  const c = o[m + 1];
  const den = a - 2 * b + c;
  const shift = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
  return { at: m + shift, height: b };
}

/**
 * Where the beats of the recording are (seconds, in order), at the tempo found in it; the song's BPM, when given, only
 * picks half or double that tempo when it is one of those (see estimatePeriod). The tempo is read over 16 beats at a time
 * (tempoCurve), so it follows a band that speeds up or drags but not a single hit or push. The beats start on the first
 * of four in a row that are heard (a free intro before the band gets none), stop where the pulse fades (a last chord
 * ringing out), and follow the band's own last beats when it slows into the end or pushes the last chord early
 * (followOn); in a song played to a click, only once the band stops playing the click's beats (see steadyGrid). Null
 * when no steady beat stands out (a song with no drums or strumming, a free intro all through) or the recording is too
 * short.
 */
export function trackBeats(env: OnsetEnvelope, hintBpm?: number, unit: 4 | 8 = 4): number[] | null {
  const o = env.all;
  const n = o.length;
  if (n < env.fps * 4) return null;
  const tempo = estimatePeriod(o, env.fps, hintBpm, unit);
  if (!tempo || tempo.strength < MIN_PERIODICITY) return null;
  const { period } = tempo;
  const local = localScore(o, period);
  // The band's tempo through the song first (over a few bars at a time), then the beats that follow it: firmly where
  // that tempo is clear, loosely where it isn't.
  const curve = tempoCurve(o, env.fps, period);
  const tightness = Float64Array.from(curve.sure, (sure) => (sure ? TIGHTNESS.clear : TIGHTNESS.loose));
  let frames = trimBeats(keepPulse(trimBeats(dynamicBeats(local, curve.periods, tightness), local), curve.pulse), local);
  if (frames.length < 8) return null;

  let peaks = frames.map((f) => peakNear(o, f));
  // The click starts where the band does: on the first of four beats in a row with an onset on each (not on a stray
  // note of a free intro).
  const typical = median(peaks.map((p) => p.height));
  const heardAt = (k: number) => peaks[k].height >= WEAK * typical;
  let begin = 0;
  while (begin + START_RUN <= frames.length && !Array.from({ length: START_RUN }, (_, j) => heardAt(begin + j)).every(Boolean)) begin++;
  if (frames.length - begin < 8) return null;
  frames = frames.slice(begin);
  peaks = peaks.slice(begin);

  // Each beat on its onset, between frames; a beat with hardly any onset (a break with no drums) evenly between the
  // beats around it that have one, so the click stays steady through it.
  const at = peaks.map((p, k) => (p.height >= WEAK * typical ? p.at : frames[k]));
  const strong = peaks.map((p) => p.height >= WEAK * typical);
  let prev = -1;
  for (let k = 0; k < at.length; k++) {
    if (!strong[k]) continue;
    if (prev >= 0 && k - prev > 1) for (let j = prev + 1; j < k; j++) at[j] = at[prev] + ((at[k] - at[prev]) * (j - prev)) / (k - prev);
    prev = k;
  }
  // The beats at the end with no onset (the band slowed down off the tempo, or stopped) give way to the band's own
  // last beats, followed one by one.
  let end = at.length;
  while (end > 2 && !strong[end - 1]) end--;
  const tail = followOn(at.slice(0, end), o, typical);
  const even = evenOut(repairSlips(at.slice(0, end), o), o);
  const heard = even.map((f) => peakNear(o, f).height >= WEAK * typical);
  const toSeconds = (f: number) => env.start + f / env.fps + CALIBRATION;
  // The band plays at a time when an onset as strong as a heard beat's is within 30 ms of it (a drummer to a click is).
  const played = (t: number) => {
    const f = Math.round((t - CALIBRATION - env.start) * env.fps);
    for (let k = Math.max(0, f - 3); k <= Math.min(n - 1, f + 3); k++) if (o[k] >= WEAK * typical) return true;
    return false;
  };
  const times = steadyGrid(smoothBeats(even, heard).map(toSeconds), even.map(toSeconds), { after: tail.beats.map(toSeconds), played });
  // A last chord pushed early still gets its beat's click, but where that beat is at the pace the band ended at: the
  // band plays ahead of the click, and the click (and the bars it goes on for after) doesn't jump.
  if (tail.pushed && times.length >= 2) times.push(2 * times[times.length - 1] - times[times.length - 2]);
  return times.map((t) => Math.round(t * 1000) / 1000);
}

/** How many beats on each side a beat's place is worked out from (two bars of 4/4). */
const SMOOTH_REACH = 8;
/** A beat further than this from the line through the beats around it (a fraction of a beat) doesn't pull that line. */
const SMOOTH_OUTLIER = 0.12;
/** A window before or after a beat is taken over the one around it when the beats are this much closer to its line. */
const SMOOTH_SIDE = 0.5;
/** How much the pace before a beat and after it must differ (fraction) for the band to have changed tempo there. */
const SMOOTH_STEP = 0.05;

/**
 * Each beat where the band's tempo puts it, not where one hit is: a straight line through the beats around it (two bars
 * each side), fitted again without the ones far off it. The click follows the band speeding up or slowing down over a
 * few bars, but a hit a little early or late, a fill or a push doesn't move it. Where the band changes tempo at once,
 * the beats on either side are each fitted from their own side (of the windows before, around and after a beat, the
 * one the line fits best), so the two tempos aren't mixed. `at` is in frames.
 */
function smoothBeats(at: number[], heard: boolean[]): number[] {
  const n = at.length;
  const width = 2 * SMOOTH_REACH;
  if (n < width + 1) return at;
  /** The line through the beats lo..hi (fitted again without the far ones), and how far they are from it on average. */
  const fit = (lo: number, hi: number) => {
    // Only the beats with a hit on them: one guessed where nothing is played (the last chord ringing out) says nothing
    // of the band's tempo, unless there are too few of the others.
    const all = Array.from({ length: hi - lo + 1 }, (_, j) => lo + j);
    let use = all.filter((j) => heard[j]);
    if (use.length < SMOOTH_REACH) use = all;
    let a = 0;
    let b = 0;
    for (let pass = 0; pass < 2; pass++) {
      const mx = use.reduce((sum, j) => sum + j, 0) / use.length;
      const my = use.reduce((sum, j) => sum + at[j], 0) / use.length;
      let sxx = 0;
      let sxy = 0;
      for (const j of use) {
        sxx += (j - mx) ** 2;
        sxy += (j - mx) * (at[j] - my);
      }
      b = sxx > 0 ? sxy / sxx : 0;
      a = my - b * mx;
      const keep = use.filter((j) => Math.abs(at[j] - (a + b * j)) <= SMOOTH_OUTLIER * Math.abs(b));
      if (keep.length < SMOOTH_REACH) break;
      use = keep;
    }
    const miss = use.reduce((sum, j) => sum + Math.abs(at[j] - (a + b * j)), 0) / use.length;
    return { a, b, miss };
  };
  const out = new Array<number>(n);
  for (let k = 0; k < n; k++) {
    const window = (lo: number) => {
      const from = Math.max(0, Math.min(lo, n - 1 - width));
      return fit(from, from + width);
    };
    // The window around the beat, unless the band changed tempo right here (the pace before and after differs) and one
    // side fits far better. Hits off the beat at one pace don't count: choosing a side beat by beat there would make
    // the click lurch between them.
    let best = window(k - SMOOTH_REACH);
    const sides = [window(k - width), window(k)];
    const step = Math.abs(sides[0].b - sides[1].b) / Math.max(sides[0].b, sides[1].b);
    if (step > SMOOTH_STEP) for (const side of sides) if (side.miss < SMOOTH_SIDE * best.miss) best = side;
    out[k] = best.a + best.b * k;
  }
  return out;
}

/** How far a beat may sit from halfway between the two around it (a fraction of the beat) before it is put back there. */
const WOBBLE = 0.07;
/** How alike the pace around such a beat must be (fraction) for it to be a stray beat and not the band slowing or rushing. */
const WOBBLE_SAME_PACE = 0.05;

/**
 * Put back a beat that the tracker pulled onto a hit just off it (a flam, a push), when the beats around it keep an even
 * pace: halfway between them, on the onset right there if there is one. A drummer is rarely that far off one beat and
 * back on the next, so that's the tracker, and the click would stumble there for one beat. `at` is in frames.
 */
function evenOut(at: number[], o: Float32Array): number[] {
  const out = [...at];
  for (let k = 3; k + 3 < out.length; k++) {
    const pace = (out[k + 1] - out[k - 1]) / 2;
    const around = median([out[k - 1] - out[k - 2], out[k - 2] - out[k - 3], out[k + 2] - out[k + 1], out[k + 3] - out[k + 2]]);
    if (Math.abs(pace - around) / around > WOBBLE_SAME_PACE) continue;
    const mid = (out[k - 1] + out[k + 1]) / 2;
    if (Math.abs(out[k] - mid) <= WOBBLE * pace) continue;
    const peak = peakNear(o, mid);
    out[k] = Math.abs(peak.at - mid) <= 1.5 ? peak.at : mid;
  }
  return out;
}

/** The longest stretch (in beats) looked at for a beat too many or too few, and the shortest. */
const SLIP_SPAN = { min: 4, max: 12 } as const;
/** How alike the pace before and after a stretch must be (fraction) for it to be a slip and not the band changing tempo. */
const SLIP_SAME_PACE = 0.04;
/** How close a stretch must come to a whole number of beats at that pace (in beats) to be laid out again with it. */
const SLIP_FIT = 0.2;
/**
 * How many beats on each side of a stretch its pace is read from: two bars' worth (16), or down to 8 near the start or
 * end of the recording, so a slip in the intro or the outro (hits before the last chord) is put right too.
 */
const SLIP_SIDE = { most: 16, least: 8 } as const;

/**
 * Put right a beat too many or too few in a short stretch: where the band pushes hits off the beat (on the "and"), the
 * tracker can follow them and fit 9 beats where the band plays 8, so the click rushes for a few seconds and the bars
 * after it are counted a beat off. A stretch of 4 to 12 beats is laid out again with the count its length holds, at the
 * pace the band keeps on both sides of it. Where that pace differs before and after, the band changed tempo: left be.
 * `at` is in frames; each new beat goes on the onset right there, if there is one.
 */
function repairSlips(at: number[], o: Float32Array): number[] {
  const out = [...at];
  const gaps = (from: number, to: number) => {
    const g: number[] = [];
    for (let k = Math.max(1, from); k <= Math.min(out.length - 1, to); k++) g.push(out[k] - out[k - 1]);
    return g;
  };
  for (let i = SLIP_SIDE.least; i + SLIP_SPAN.min + SLIP_SIDE.least < out.length; i++) {
    const before = median(gaps(i - SLIP_SIDE.most + 1, i));
    let best: { width: number; count: number; miss: number } | null = null;
    for (let width = SLIP_SPAN.min; width <= SLIP_SPAN.max; width++) {
      if (i + width + SLIP_SIDE.least >= out.length) break;
      const after = median(gaps(i + width + 1, i + width + SLIP_SIDE.most));
      if (Math.abs(before - after) / before > SLIP_SAME_PACE) continue;
      const pace = (before + after) / 2;
      const beats = (out[i + width] - out[i]) / pace;
      const count = Math.round(beats);
      const miss = Math.abs(beats - count);
      if (count === width || count < 1 || Math.abs(count - width) > 1 || miss > SLIP_FIT) continue;
      if (!best || miss < best.miss) best = { width, count, miss };
    }
    if (!best) continue;
    const from = out[i];
    const span = out[i + best.width] - from;
    const inner = Array.from({ length: best.count - 1 }, (_, k) => {
      const even = from + (span * (k + 1)) / best.count;
      const peak = peakNear(o, even);
      return Math.abs(peak.at - even) <= 2 ? peak.at : even;
    });
    out.splice(i + 1, best.width - 1, ...inner);
    i += best.count - 1;
  }
  return out;
}

/** How many beats on each side of a grid beat its place is read from (eight bars of 4/4 in all). */
const GRID_REACH = 16;
/** Of the beats found, how many must sit on one even grid for the recording to count as played to a click. */
const STEADY_SHARE = 0.8;
/** How far off the grid a beat may be and still be on it (seconds; less for a fast beat). */
const onGrid = (period: number) => Math.min(0.04, 0.12 * period);
/**
 * The longest stretch off the grid (in beats) that is put back on it, between beats that are on it on both sides; a
 * longer one is left as it was found. A recording made to a click comes back onto the same grid after a stretch where
 * the tracker went off it (a breakdown with hits on the "and" took it off for 25 beats in a live recording).
 */
const MAX_OFF_GRID = 64;

interface Grid {
  start: number;
  period: number;
  /** Each beat's place on the grid, and whether it is on it. */
  index: number[];
  good: boolean[];
}

/** The even grid (about `period` apart) that most of the beats sit on, or null when not enough of them do. */
function fitGrid(beats: readonly number[], period: number): Grid | null {
  const n = beats.length;
  let start = beats[0];
  // Number the beats along it, fit a line to those near it, and again, closer each time.
  for (const near of [0.3, 0.2, 0.12, onGrid(period) / period, onGrid(period) / period]) {
    let sk = 0, st = 0, skk = 0, skt = 0, m = 0;
    for (const t of beats) {
      const k = Math.round((t - start) / period);
      if (Math.abs(t - (start + k * period)) > near * period) continue;
      sk += k; st += t; skk += k * k; skt += k * t; m++;
    }
    const d = m * skk - sk * sk;
    if (m < n / 2 || !(d > 0)) return null;
    period = (m * skt - sk * st) / d;
    start = (st - period * sk) / m;
    if (!(period > 0)) return null;
  }
  const index = beats.map((t) => Math.round((t - start) / period));
  const tol = onGrid(period);
  const good = beats.map((t, i) => Math.abs(t - (start + index[i] * period)) <= tol);
  return good.filter(Boolean).length >= STEADY_SHARE * n ? { start, period, index, good } : null;
}

/** The ends of a recording, for steadyGrid: the beats followed one by one at the end, and where the band plays. */
export interface GridEnds {
  /** Beats after the others, followed one by one at the end (see followOn); not used to fit the grid. */
  after: readonly number[];
  /** Whether the band plays something at this time (seconds): an onset there. */
  played: (t: number) => boolean;
}

/**
 * A recording made to a click (most studio songs) has its beats on one even grid. When most of the beats found sit on
 * one, they are all put on it: the few ms each beat carries of where it was found go, and so does a short stretch
 * where the finder lost its place (a few beats on the "and" around a pushed accent, which sounds like the click
 * slowing down and catching up). Counted at half speed, the finder can go from beats 1 and 3 to 2 and 4 and back, for
 * long stretches: on a grid of the song's own beats, the click then keeps to every other one all through, on the side
 * most beats were found on (a recording made to a click doesn't turn around halfway). Before the first beat on the grid
 * and after the last, the grid goes on for as long as the band still plays its beats (`ends`): near the ends the finder
 * can follow hits between the beats instead (accents on a swung "and" took it a third of a beat off; the off-beat notes
 * of a fill looked like a band slowing down), while the band is still with its click. Where the band stops playing the
 * grid's beats (two in a row with nothing there: a free intro, a band slowing into the end), the beats found from there
 * on stay as found; without `ends`, every beat outside the stretch on the grid that isn't near it does. A recording whose
 * beats drift (a live band) is left as it is. The grid's pace is read a few bars at a time (GRID_REACH), so a band that
 * keeps close to one tempo without a click, a few ms slower in one part and catching up in another, is followed too.
 * `found` are the beats as found, before they were smoothed (as many): the grid is fitted to them, since smoothing turns
 * a slip onto the "and" into a ramp of beats just off the grid, which would tilt it.
 */
export function steadyGrid(beats: readonly number[], found?: readonly number[], ends?: GridEnds): number[] {
  const n = beats.length;
  const after = ends?.after ?? [];
  if (n < 16) return [...beats, ...after];
  const stretch = 16;
  const paces: number[] = [];
  for (let i = 0; i + stretch < n; i++) paces.push((beats[i + stretch] - beats[i]) / stretch);
  const pace = median(paces);
  if (!(pace > 0)) return [...beats, ...after];
  const fitOn = found && found.length === n ? found : beats;
  let step = 1;
  let fit = fitGrid(fitOn, pace);
  if (!fit) {
    step = 2;
    fit = fitGrid(fitOn, pace / 2);
  }
  if (!fit) return [...beats, ...after];
  const { start, period, index } = fit;
  // The side of the grid the click is on (every grid beat, or every other one): where most beats on it were found.
  const sides = new Array(step).fill(0);
  index.forEach((k, i) => fit.good[i] && sides[((k % step) + step) % step]++);
  const side = sides.indexOf(Math.max(...sides));
  const onSide = (k: number) => ((k % step) + step) % step === side;
  const good = fit.good;

  // Grid beat k: on the line through the beats on the grid nearest it (GRID_REACH beats each side), as found.
  const ks: number[] = [];
  const ts: number[] = [];
  good.forEach((g, i) => {
    if (!g) return;
    ks.push(index[i]);
    ts.push(fitOn[i]);
  });
  const reach = GRID_REACH * step;
  const placed = new Map<number, number>();
  const grid = (k: number) => {
    const known = placed.get(k);
    if (known !== undefined) return known;
    let lo = 0;
    let hi = ks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ks[mid] < k) lo = mid + 1;
      else hi = mid;
    }
    const to = Math.min(ks.length, Math.max(0, lo - reach) + 2 * reach);
    const from = Math.max(0, to - 2 * reach);
    let sk = 0, st = 0, skk = 0, skt = 0;
    const m = to - from;
    for (let j = from; j < to; j++) {
      sk += ks[j];
      st += ts[j];
      skk += ks[j] * ks[j];
      skt += ks[j] * ts[j];
    }
    const d = m * skk - sk * sk;
    const b = m >= 4 && d > 0 ? (m * skt - sk * st) / d : period;
    const at = m >= 4 && d > 0 ? (st - b * sk) / m + b * k : start + k * period;
    placed.set(k, at);
    return at;
  };
  const first = good.indexOf(true);
  const last = good.lastIndexOf(true);
  if (first < 0) return [...beats, ...after];
  // The click's beat on the grid: each grid beat, or every other one.
  const click = period * step;
  const out: number[] = [];
  /** A beat outside the stretch on the grid: when it is near a grid beat, on that one (the next one on the click's side). */
  const nearGrid = (t: number) => {
    const k = Math.round((t - start) / period);
    if (Math.abs(t - grid(k)) > 0.25 * period) return t;
    return grid(onSide(k) ? k : k + 1);
  };
  /**
   * The grid's beats on the click's side on from grid beat `from` (later with `dir` 1, earlier with -1), up to the one
   * nearest the last (or first) of the beats found `outside` the stretch on the grid there, while the band plays them. A single one with nothing there is
   * taken when the band plays the next, or at the very end when a beat was found close to it; two in a row and the band
   * has `stopped` playing the grid.
   */
  const playOn = (from: number, dir: 1 | -1, outside: readonly number[]) => {
    const taken: number[] = [];
    if (!outside.length) return { taken, stopped: false };
    const to = dir > 0 ? outside[outside.length - 1] : outside[0];
    let missed: number | null = null;
    for (let k = from + dir; ; k += dir) {
      if (!onSide(k)) continue;
      const t = grid(k);
      if (dir * (t - to) > click / 2) {
        const lone = missed;
        if (lone !== null && outside.some((f) => Math.abs(f - lone) <= click / 4)) taken.push(lone);
        return { taken, stopped: false };
      }
      if (ends?.played(t)) {
        if (missed !== null) taken.push(missed);
        missed = null;
        taken.push(t);
      } else if (missed !== null) return { taken, stopped: true };
      else missed = t;
    }
  };
  // Before the first beat on the grid: the grid back to the first beat found while the band plays it; the beats found
  // before where it stops stay (near the grid, on it).
  const head = playOn(index[first], -1, beats.slice(0, first));
  const headFrom = head.taken.length ? head.taken[head.taken.length - 1] : Infinity;
  if (!head.taken.length || head.stopped) for (let i = 0; i < first; i++) if (beats[i] < headFrom - click / 2) out.push(nearGrid(beats[i]));
  out.push(...[...head.taken].reverse());
  for (let i = first; i <= last; ) {
    let j = i + 1;
    while (j <= last && !good[j]) j++;
    if (j > last) {
      out.push(nearGrid(beats[i]));
      break;
    }
    // From one beat on the grid to the next: every grid beat (of the click's side) between them, unless the stretch is
    // too long to be a slip.
    if (index[j] - index[i] <= MAX_OFF_GRID * step) {
      for (let k = index[i]; k < index[j]; k++) if (onSide(k)) out.push(grid(k));
    } else {
      out.push(nearGrid(beats[i]));
      for (let q = i + 1; q < j; q++) out.push(beats[q]);
    }
    i = j;
  }
  // After the last beat on the grid, the same on to the last beat found (those followed one by one at the end too).
  const rest = [...beats.slice(last + 1), ...after];
  const tail = playOn(index[last], 1, rest);
  out.push(...tail.taken);
  const tailTo = tail.taken.length ? tail.taken[tail.taken.length - 1] : -Infinity;
  if (!tail.taken.length || tail.stopped) for (const t of rest) if (t > tailTo + click / 2) out.push(nearGrid(t));
  // In order, no two on one place (a beat near the grid at an end can land on a grid beat already there).
  const result: number[] = [];
  for (const t of out) if (!result.length || t - result[result.length - 1] > 0.25 * period * step) result.push(t);
  return result;
}

/**
 * How close (a fraction below the best) the score of the beats the click starts on has to be for them to be taken as
 * the "1" instead. A kick on 1 and 3 scores those two within a few percent of each other (2 to 7% in real songs), so
 * the best alone is a coin toss between them; a band nearly always comes in on a "1".
 */
const ONE_TIE = 0.1;

/**
 * A guess at where a bar starts: of every `cycle`-th beat (the beats in a bar, or two bars' worth of beats at half
 * speed), the set with the most low end (the kick drum, a new bass note) and onset; the set the first beat is in when
 * it scores close to that (see ONE_TIE). Returns one of `beats`, or null without any.
 */
export function guessOne(beats: readonly number[], env: OnsetEnvelope, cycle: number): number | null {
  if (!beats.length) return null;
  if (cycle <= 1 || beats.length < cycle * 2) return beats[0];
  const frame = (t: number) => (t - CALIBRATION - env.start) * env.fps;
  const low = beats.map((t) => peakNear(env.low, frame(t)).height);
  const all = beats.map((t) => peakNear(env.all, frame(t)).height);
  const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length || 1;
  const meanLow = mean(low);
  const meanAll = mean(all);

  let best = 0;
  let bestScore = -Infinity;
  let firstScore = 0;
  for (let phase = 0; phase < cycle; phase++) {
    let score = 0;
    let count = 0;
    for (let i = phase; i < beats.length; i += cycle) {
      score += (2 * low[i]) / meanLow + all[i] / meanAll;
      count++;
    }
    if (phase === 0) firstScore = count ? score / count : 0;
    if (count && score / count > bestScore) {
      bestScore = score / count;
      best = phase;
    }
  }
  return beats[firstScore >= (1 - ONE_TIE) * bestScore ? 0 : best];
}

// ---------------------------------------------------------------------------
// The band's hits, for fixing a click by hand

/** How strong the onset at a typical beat is (the middle one at `beats`, seconds), to tell the band's hits from the rest. */
export function beatHeight(env: OnsetEnvelope, beats: readonly number[]): number {
  const heights = beats.map((t) => peakNear(env.all, (t - CALIBRATION - env.start) * env.fps).height);
  return heights.length ? median(heights) : 0;
}

/**
 * The band's hits from one time to another (seconds): each onset that peaks at least WEAK of a typical beat's (`typical`,
 * see beatHeight), where it peaks as a beat on it is placed (CALIBRATION in), and how strong it is (as the envelope).
 */
export function bandHits(env: OnsetEnvelope, from: number, to: number, typical: number): { t: number; height: number }[] {
  const o = env.all;
  const out: { t: number; height: number }[] = [];
  const first = Math.max(1, Math.floor((from - CALIBRATION - env.start) * env.fps));
  const last = Math.min(o.length - 2, Math.ceil((to - CALIBRATION - env.start) * env.fps));
  for (let f = first; f <= last; f++) {
    if (!(o[f] > o[f - 1] && o[f] >= o[f + 1] && o[f] >= WEAK * typical && o[f] > 0)) continue;
    const p = peakNear(o, f);
    out.push({ t: env.start + p.at / env.fps + CALIBRATION, height: p.height });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Running it a slice at a time

/** Let the page breathe: the next task, without the clamping timers get. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel === "undefined") {
      setTimeout(resolve, 0);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

async function drive<T>(job: Generator<number, T>, from: number, to: number, options: AnalyzeOptions): Promise<T | null> {
  for (;;) {
    // Short slices while the page is in view; longer ones when nobody is looking (timers are slowed down then).
    const hidden = typeof document !== "undefined" && document.hidden;
    const until = now() + (hidden ? 150 : 10);
    let step = job.next();
    while (!step.done && now() < until) step = job.next();
    if (step.done) return step.value;
    options.progress?.(from + (to - from) * step.value);
    await nextTask();
    if (options.cancelled?.()) return null;
  }
}

export interface AnalyzeOptions {
  /** How far it is, 0-1. */
  progress?: (done: number) => void;
  /** Checked between slices: true stops it (the result is null). */
  cancelled?: () => boolean;
}

/** The onset envelope of a decoded recording (its channels' samples), a slice at a time. Null when cancelled. */
export async function analyzeChannels(channels: readonly Float32Array[], sampleRate: number, options: AnalyzeOptions = {}): Promise<OnsetEnvelope | null> {
  const mixed = await drive(mixDown(channels, sampleRate), 0, 0.15, options);
  if (!mixed) return null;
  return drive(onsetEnvelope(mixed.signal, mixed.rate), 0.15, 1, options);
}
