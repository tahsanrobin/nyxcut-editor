/**
 * Beat detection for music clips.
 *
 * 1. Onset strength: the audio is reduced to mono ~24 kHz, cut into overlapping 1024-sample
 *    windows (hop 256, ~10.7 ms), and for each window the rise in log-magnitude spectrum over
 *    the previous one is summed ("spectral flux"). Peaks mark drum hits and note starts.
 * 2. Tempo: autocorrelation of that curve between 60 and 200 BPM, gently weighted towards
 *    ~120 BPM so a song is not read at half or double speed.
 * 3. Beats: dynamic programming (Ellis 2007) picks the chain of onset peaks that best fits the
 *    tempo while allowing small drift, so beats follow the music instead of a rigid grid.
 * 4. Each beat is refined between analysis frames, and silent lead-in/tail beats are dropped.
 *
 * Everything here is plain math on Float32Arrays, so it is the same on every device and is
 * covered by node tests with synthetic music.
 */

export const BEAT_MIN_BPM = 60;
export const BEAT_MAX_BPM = 200;
const TARGET_RATE = 24000;
const WIN = 1024;
const HOP = 256;
const BAND_COUNT = 20;
/** Longest stretch analysed (10 minutes). */
export const BEAT_MAX_ANALYSIS_SEC = 600;
/** Below this, the clip is reported as having no steady beat. */
export const BEAT_MIN_CONFIDENCE = 0.15;

export interface BeatAnalysis {
  /** Tempo in beats per minute (one decimal). */
  bpm: number;
  /** Beat times in seconds from the start of the analysed audio (3 decimals). */
  times: number[];
  /** 0..1: how clearly the beats stand out from the rest of the sound. */
  confidence: number;
}

/** Mono at ~24 kHz by averaging blocks of samples (a simple low-pass before thinning). */
export function downsampleForBeats(samples: Float32Array, sampleRate: number): { data: Float32Array; rate: number } {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const maxIn = Math.min(samples.length, Math.round(BEAT_MAX_ANALYSIS_SEC * sampleRate));
  if (factor === 1) return { data: samples.subarray(0, maxIn), rate: sampleRate };
  const out = new Float32Array(Math.floor(maxIn / factor));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    const base = i * factor;
    for (let k = 0; k < factor; k++) s += samples[base + k];
    out[i] = s / factor;
  }
  return { data: out, rate: sampleRate / factor };
}

/** In-place radix-2 FFT (re, im of length n, n a power of two). */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/**
 * Onset strength per analysis frame (spectral flux on a log-magnitude spectrum), with the
 * slow-moving level removed so only sudden rises remain. Frame i is centred at
 * (i * HOP + WIN / 2) / rate seconds.
 */
export function onsetEnvelope(data: Float32Array, rate: number): { env: Float32Array; frameRate: number } {
  const frames = Math.max(0, Math.floor((data.length - WIN) / HOP) + 1);
  const env = new Float32Array(frames);
  const bins = WIN / 2;
  const hann = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN);
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  // ~20 bands spaced like hearing (30 Hz .. 8 kHz), so a kick drum counts as much as a
  // hi-hat that covers hundreds of high-frequency bins.
  const binHz = rate / WIN;
  const edges: number[] = [];
  for (let b = 0; b <= BAND_COUNT; b++) {
    const hz = 30 * Math.pow(8000 / 30, b / BAND_COUNT);
    edges.push(Math.max(1, Math.min(bins - 1, Math.round(hz / binHz))));
  }
  const bands: [number, number][] = [];
  for (let b = 0; b < BAND_COUNT; b++) {
    const lo = edges[b];
    const hi = Math.max(lo + 1, edges[b + 1]);
    if (bands.length && bands[bands.length - 1][1] >= hi) continue;
    bands.push([Math.max(lo, bands.length ? bands[bands.length - 1][1] : lo), hi]);
  }
  let prev = new Float64Array(bands.length);
  let cur = new Float64Array(bands.length);
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < WIN; i++) {
      re[i] = data[off + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let b = 0; b < bands.length; b++) {
      const [lo, hi] = bands[b];
      let e = 0;
      for (let k = lo; k < hi; k++) e += re[k] * re[k] + im[k] * im[k];
      const v = Math.log1p(100 * Math.sqrt(e / (hi - lo)));
      cur[b] = v;
      if (f > 0) {
        const d = v - prev[b];
        if (d > 0) flux += d;
      }
    }
    env[f] = flux;
    [prev, cur] = [cur, prev];
  }
  // Remove the local average (~0.4 s) and keep only rises.
  const frameRate = rate / HOP;
  const half = Math.max(1, Math.round(0.2 * frameRate));
  const out = new Float32Array(frames);
  let sum = 0;
  let lo = 0;
  let hi = -1;
  for (let i = 0; i < frames; i++) {
    while (hi < Math.min(frames - 1, i + half)) sum += env[++hi];
    while (lo < i - half) sum -= env[lo++];
    out[i] = Math.max(0, env[i] - sum / (hi - lo + 1));
  }
  // Normalise to unit standard deviation so thresholds don't depend on loudness.
  let sq = 0;
  for (let i = 0; i < frames; i++) sq += out[i] * out[i];
  const sd = Math.sqrt(sq / Math.max(1, frames)) || 1;
  for (let i = 0; i < frames; i++) out[i] /= sd;
  return { env: out, frameRate };
}

/**
 * Tempo from the onset curve: best autocorrelation lag, weighted towards ~120 BPM.
 * The curve's average is removed first: busy songs (a hi-hat or bass note on every eighth)
 * otherwise correlate almost equally at every lag. Measured on the built-in songs, also
 * checking 3 and 4 beats ahead made results worse (138 BPM read as 92), so only the
 * 2-beat check is used.
 */
export function estimateTempo(env: Float32Array, frameRate: number): { bpm: number; periodFrames: number; strength: number } {
  const minLag = Math.max(2, Math.floor((60 * frameRate) / BEAT_MAX_BPM));
  const maxLag = Math.min(env.length - 1, Math.ceil((60 * frameRate) / BEAT_MIN_BPM));
  if (maxLag <= minLag + 2) return { bpm: 0, periodFrames: 0, strength: 0 };
  const HARMONICS = 2;
  const acMax = Math.min(env.length - 1, HARMONICS * maxLag + 1);
  let mean = 0;
  for (let i = 0; i < env.length; i++) mean += env[i];
  mean /= env.length;
  const centred = new Float64Array(env.length);
  for (let i = 0; i < env.length; i++) centred[i] = env[i] - mean;
  const ac = new Float64Array(acMax + 2);
  for (let lag = minLag - 1; lag <= acMax; lag++) {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += centred[i] * centred[i - lag];
    ac[lag] = s / (env.length - lag);
  }
  let zero = 0;
  for (let i = 0; i < env.length; i++) zero += centred[i] * centred[i];
  zero /= env.length;
  const weight = (lag: number) => {
    const bpm = (60 * frameRate) / lag;
    const oct = Math.log2(bpm / 120);
    return Math.exp(-0.5 * (oct / 0.9) ** 2);
  };
  let best = minLag;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    // A real beat also repeats two beats later; count that in at half weight.
    let score = 0;
    let norm = 0;
    for (let h = 1; h <= HARMONICS; h++) {
      if (h * lag > acMax) break;
      score += ac[h * lag] / h;
      norm += 1 / h;
    }
    score = (score / norm) * weight(lag);
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  // Parabolic interpolation for a fractional period.
  const a = ac[best - 1];
  const b = ac[best];
  const c = ac[best + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  const periodFrames = best + shift;
  return { bpm: (60 * frameRate) / periodFrames, periodFrames, strength: zero > 0 ? b / zero : 0 };
}

/** Dynamic-programming beat tracker (Ellis 2007). Returns beat frame indices. */
export function trackBeats(env: Float32Array, periodFrames: number, tightness = 100): number[] {
  const n = env.length;
  if (n === 0 || periodFrames <= 1) return [];
  // Smooth the onset curve a little around each frame.
  const radius = Math.max(1, Math.round(periodFrames / 16));
  const sigma = Math.max(0.5, periodFrames / 32);
  const kernel: number[] = [];
  for (let k = -radius; k <= radius; k++) kernel.push(Math.exp(-0.5 * (k / sigma) ** 2));
  const local = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      if (j >= 0 && j < n) s += env[j] * kernel[k + radius];
    }
    local[i] = s;
  }
  const cum = new Float64Array(n);
  const link = new Int32Array(n).fill(-1);
  const from = Math.round(2 * periodFrames);
  const to = Math.max(1, Math.round(periodFrames / 2));
  for (let i = 0; i < n; i++) {
    let bestScore = -Infinity;
    let bestJ = -1;
    for (let gap = to; gap <= from; gap++) {
      const j = i - gap;
      if (j < 0) break;
      const penalty = -tightness * Math.log(gap / periodFrames) ** 2;
      const s = cum[j] + penalty;
      if (s > bestScore) {
        bestScore = s;
        bestJ = j;
      }
    }
    if (bestJ >= 0 && bestScore > 0) {
      cum[i] = local[i] + bestScore;
      link[i] = bestJ;
    } else {
      cum[i] = local[i];
    }
  }
  // Last beat: the best-scoring frame within the final period.
  let last = n - 1;
  let lastScore = -Infinity;
  for (let i = Math.max(0, n - Math.ceil(periodFrames)); i < n; i++) {
    if (cum[i] > lastScore) {
      lastScore = cum[i];
      last = i;
    }
  }
  const beats: number[] = [];
  for (let i = last; i >= 0; i = link[i]) beats.push(i);
  beats.reverse();
  // Drop beats in silent lead-in/tail (their onset is far below the typical beat).
  const strengths = beats.map((b) => local[b]);
  const rms = Math.sqrt(strengths.reduce((s, v) => s + v * v, 0) / Math.max(1, strengths.length));
  const keep = (i: number) => local[beats[i]] >= 0.5 * rms;
  let startIdx = 0;
  let endIdx = beats.length - 1;
  while (startIdx <= endIdx && !keep(startIdx)) startIdx++;
  while (endIdx >= startIdx && !keep(endIdx)) endIdx--;
  return beats.slice(startIdx, endIdx + 1).map((b) => {
    // Sub-frame position from the peak shape.
    if (b <= 0 || b >= n - 1) return b;
    const a = local[b - 1];
    const c = local[b + 1];
    const d = a - 2 * local[b] + c;
    return d < 0 ? b + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : b;
  });
}

/** Where a frame's onset lands in time. Calibrated against synthetic clicks (see tests). */
const ONSET_TIME_OFFSET_SEC = 0.009;

/** Finds the tempo and beat times of mono audio. */
export function detectBeats(samples: Float32Array, sampleRate: number): BeatAnalysis {
  const { data, rate } = downsampleForBeats(samples, sampleRate);
  const { env, frameRate } = onsetEnvelope(data, rate);
  const tempo = estimateTempo(env, frameRate);
  if (!tempo.periodFrames) return { bpm: 0, times: [], confidence: 0 };
  const frames = trackBeats(env, tempo.periodFrames);
  // Confidence: how far the beats stand out above the loudest 10% of the onset curve.
  // Measured: noise and steady pads 1.1-1.3, music with drums 10+.
  let onBeats = 0;
  for (const f of frames) onBeats += env[Math.round(f)] ?? 0;
  onBeats /= Math.max(1, frames.length);
  const sorted = Array.from(env).sort((x, y) => x - y);
  const p90 = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  const standOut = p90 > 1e-6 ? onBeats / p90 : onBeats > 0 ? Infinity : 0;
  const confidence = Math.max(0, Math.min(1, (standOut - 1.5) / 3));
  if (confidence < BEAT_MIN_CONFIDENCE || frames.length < 4) {
    return { bpm: Math.round(tempo.bpm * 10) / 10, times: [], confidence };
  }
  const toSec = (f: number) => (f * HOP + WIN / 2) / rate + ONSET_TIME_OFFSET_SEC;
  const times = frames.map((f) => Math.max(0, Math.round(toSec(f) * 1000) / 1000));
  // Report the tempo the beats actually follow (median gap), which is steadier than the estimate.
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((x, y) => x - y);
  const median = gaps[Math.floor(gaps.length / 2)];
  return { bpm: Math.round((60 / median) * 10) / 10, times, confidence: Math.round(confidence * 100) / 100 };
}

/**
 * Moves every beat half a beat later (for songs where the detector picked the off-beats,
 * e.g. kicks placed between the beats). Each beat goes to the midpoint of its gap; the last
 * one uses the previous gap.
 */
export function shiftBeatsHalf(times: number[]): number[] {
  if (times.length < 2) return times.slice();
  return times.map((t, i) => {
    const gap = i + 1 < times.length ? times[i + 1] - t : t - times[i - 1];
    return Math.round((t + gap / 2) * 1000) / 1000;
  });
}
