/**
 * Per-clip sound effects: EQ, low/high cut, voice clarity (compressor) and reverb.
 *
 * One Web Audio chain builder is shared by live playback (audioEngine) and export
 * (offlineAudioMixer), so what you hear while editing is what ends up in the file.
 *
 * Chain: input → low cut → high cut → low shelf → mid bell → high shelf
 *        → [compressor → make-up gain] → dry + [convolver → wet] → output
 * Parts in brackets exist only when that effect is turned on.
 *
 * The clip's volume and fades are applied before the chain, so a reverb tail keeps ringing
 * for a moment after the clip ends, in playback and export alike.
 */
import type { AudioClipEffects } from '../types/editor';
import { seededRandom } from './colorFinish';

export const EQ_LOW_HZ = 200;
export const EQ_MID_HZ = 1200;
export const EQ_MID_Q = 0.9;
export const EQ_HIGH_HZ = 4000;
export const EQ_DB_RANGE = 12;
export const LOW_CUT_OFF_HZ = 20;
export const LOW_CUT_MAX_HZ = 800;
export const HIGH_CUT_MIN_HZ = 2000;
export const HIGH_CUT_OFF_HZ = 20000;

export const DEFAULT_AUDIO_FX: AudioClipEffects = {
  eqLow: 0,
  eqMid: 0,
  eqHigh: 0,
  lowCut: LOW_CUT_OFF_HZ,
  highCut: HIGH_CUT_OFF_HZ,
  clarity: 0,
  reverb: 0,
  reverbSize: 40,
};

export interface AudioFxPreset {
  id: string;
  label: string;
  hint: string;
  /** null = remove all effects. */
  fx: AudioClipEffects | null;
}

export const AUDIO_FX_PRESETS: AudioFxPreset[] = [
  { id: 'none', label: 'None', hint: 'Original sound', fx: null },
  {
    id: 'voice_boost',
    label: 'Voice boost',
    hint: 'Clearer, brighter speech',
    fx: { ...DEFAULT_AUDIO_FX, eqLow: -2, eqMid: 3, eqHigh: 4, lowCut: 90, clarity: 45 },
  },
  {
    id: 'podcast',
    label: 'Podcast',
    hint: 'Warm, even, close voice',
    fx: { ...DEFAULT_AUDIO_FX, eqLow: 2, eqMid: 1, eqHigh: 3, lowCut: 80, highCut: 16000, clarity: 70 },
  },
  {
    id: 'phone',
    label: 'Phone call',
    hint: 'Thin telephone sound',
    fx: { ...DEFAULT_AUDIO_FX, eqMid: 6, lowCut: 400, highCut: 3400, clarity: 50 },
  },
  {
    id: 'bass_boost',
    label: 'Bass boost',
    hint: 'Heavier low end',
    fx: { ...DEFAULT_AUDIO_FX, eqLow: 8, eqHigh: 1 },
  },
  {
    id: 'muffled',
    label: 'Muffled',
    hint: 'Behind a wall / underwater',
    fx: { ...DEFAULT_AUDIO_FX, eqLow: 4, highCut: 2000 },
  },
  {
    id: 'small_room',
    label: 'Small room',
    hint: 'Short natural echo',
    fx: { ...DEFAULT_AUDIO_FX, reverb: 25, reverbSize: 20 },
  },
  {
    id: 'big_hall',
    label: 'Big hall',
    hint: 'Long concert-hall echo',
    fx: { ...DEFAULT_AUDIO_FX, reverb: 45, reverbSize: 85 },
  },
];

function clamp(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(hi, Math.max(lo, n));
}

/** Fills missing fields and clamps everything into range (safe for old or hand-edited projects). */
export function normalizeAudioFx(fx: Partial<AudioClipEffects> | undefined | null): AudioClipEffects {
  const d = DEFAULT_AUDIO_FX;
  const f = fx ?? {};
  return {
    eqLow: clamp(f.eqLow, -EQ_DB_RANGE, EQ_DB_RANGE, d.eqLow),
    eqMid: clamp(f.eqMid, -EQ_DB_RANGE, EQ_DB_RANGE, d.eqMid),
    eqHigh: clamp(f.eqHigh, -EQ_DB_RANGE, EQ_DB_RANGE, d.eqHigh),
    lowCut: clamp(f.lowCut, LOW_CUT_OFF_HZ, LOW_CUT_MAX_HZ, d.lowCut),
    highCut: clamp(f.highCut, HIGH_CUT_MIN_HZ, HIGH_CUT_OFF_HZ, d.highCut),
    clarity: clamp(f.clarity, 0, 100, d.clarity),
    reverb: clamp(f.reverb, 0, 100, d.reverb),
    reverbSize: clamp(f.reverbSize, 0, 100, d.reverbSize),
  };
}

/** True when the effects would change the sound at all. */
export function hasAudibleFx(fx: Partial<AudioClipEffects> | undefined | null): boolean {
  if (!fx) return false;
  const n = normalizeAudioFx(fx);
  return (
    Math.abs(n.eqLow) > 0.05 ||
    Math.abs(n.eqMid) > 0.05 ||
    Math.abs(n.eqHigh) > 0.05 ||
    n.lowCut > LOW_CUT_OFF_HZ + 0.5 ||
    n.highCut < HIGH_CUT_OFF_HZ - 0.5 ||
    n.clarity > 0.5 ||
    n.reverb > 0.5
  );
}

/** Which preset (if any) the effects exactly match. */
export function matchAudioFxPreset(fx: AudioClipEffects | undefined): string | null {
  if (!hasAudibleFx(fx)) return 'none';
  const n = normalizeAudioFx(fx);
  for (const p of AUDIO_FX_PRESETS) {
    if (!p.fx) continue;
    const keys = Object.keys(p.fx) as (keyof AudioClipEffects)[];
    if (keys.every((k) => Math.abs(p.fx![k] - n[k]) < 0.01)) return p.id;
  }
  return null;
}

export interface ClarityParams {
  threshold: number; // dB
  ratio: number;
  knee: number; // dB
  attack: number; // s
  release: number; // s
  makeupDb: number;
}

/** Compressor settings for a clarity amount. More clarity = lower threshold, higher ratio. */
export function clarityParams(clarity: number): ClarityParams {
  const c = clamp(clarity, 0, 100, 0) / 100;
  const threshold = -10 - 20 * c;
  const ratio = 1.5 + 3 * c;
  // The browser's compressor already adds its own make-up gain (measured in Chrome: at 50,
  // a -33 dB voice comes up ~6 dB and a -7 dB one stays within 1 dB). Only a small top-up
  // here, so loud parts don't end up much quieter at high clarity.
  return { threshold, ratio, knee: 10, attack: 0.005, release: 0.2, makeupDb: 3 * c };
}

export interface ReverbMix {
  dry: number;
  wet: number;
}

export function reverbMix(reverb: number): ReverbMix {
  const r = clamp(reverb, 0, 100, 0) / 100;
  return { dry: 1 - 0.35 * r, wet: 0.9 * r };
}

/** Reverb length (to -60 dB) for a room size, seconds. */
export function reverbDecaySec(size: number): number {
  return 0.5 + 3.5 * (clamp(size, 0, 100, 40) / 100);
}

/** Gap before the first echo, seconds. */
export function reverbPreDelaySec(size: number): number {
  return 0.008 + 0.03 * (clamp(size, 0, 100, 40) / 100);
}

/** How long the clip keeps sounding after it ends (reverb tail), seconds. 0 without reverb. */
export function audioFxTailSec(fx: AudioClipEffects | undefined | null): number {
  if (!fx || !hasAudibleFx(fx)) return 0;
  const n = normalizeAudioFx(fx);
  return n.reverb > 0.5 ? reverbDecaySec(n.reverbSize) + reverbPreDelaySec(n.reverbSize) : 0;
}

/**
 * Stereo reverb impulse response: seeded noise with an exponential decay that gets darker
 * as it fades (like a real room). Same seed and size → the same samples on every device.
 * Each channel is scaled to unit energy, so the wet level does not jump with room size.
 */
export function buildReverbImpulse(sampleRate: number, size: number): Float32Array<ArrayBuffer>[] {
  const decay = reverbDecaySec(size);
  const preDelay = Math.round(reverbPreDelaySec(size) * sampleRate);
  const length = preDelay + Math.round(decay * sampleRate);
  const fadeIn = Math.max(1, Math.round(0.004 * sampleRate));
  return [0, 1].map((ch) => {
    const rand = seededRandom(0x5eed + ch * 7919 + Math.round(size * 10));
    const data = new Float32Array(new ArrayBuffer(length * 4));
    let smoothed = 0;
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / sampleRate;
      const env = Math.exp((-6.9 * t) / decay); // -60 dB at `decay`
      const damping = Math.min(0.85, (t / decay) * 0.9); // high end dies first
      smoothed = damping * smoothed + (1 - damping) * (rand() * 2 - 1);
      const ramp = Math.min(1, (i - preDelay) / fadeIn);
      data[i] = smoothed * env * ramp;
    }
    let energy = 0;
    for (let i = 0; i < length; i++) energy += data[i] * data[i];
    const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0;
    for (let i = 0; i < length; i++) data[i] *= scale;
    return data;
  });
}

const impulseCache = new Map<string, AudioBuffer>();

function reverbBuffer(ctx: BaseAudioContext, size: number): AudioBuffer {
  const rounded = Math.round(clamp(size, 0, 100, 40));
  const key = `${ctx.sampleRate}:${rounded}`;
  let buf = impulseCache.get(key);
  if (!buf) {
    const chans = buildReverbImpulse(ctx.sampleRate, rounded);
    buf = new AudioBuffer({ length: chans[0].length, numberOfChannels: 2, sampleRate: ctx.sampleRate });
    chans.forEach((d, ch) => buf!.copyToChannel(d, ch));
    if (impulseCache.size > 24) impulseCache.clear();
    impulseCache.set(key, buf);
  }
  return buf;
}

/**
 * What decides the chain's shape. Moving a slider within the same shape only changes
 * parameters; turning clarity or reverb on/off, or changing room size, rebuilds the chain.
 */
export function audioFxStructureKey(fx: AudioClipEffects): string {
  const n = normalizeAudioFx(fx);
  return `c${n.clarity > 0.5 ? 1 : 0}|r${n.reverb > 0.5 ? Math.round(n.reverbSize) : 'x'}`;
}

export interface AudioFxChain {
  input: AudioNode;
  output: AudioNode;
  key: string;
  /** Smoothly moves parameters to `fx` (same structure key only). */
  update: (fx: AudioClipEffects, smoothing?: number) => void;
  dispose: () => void;
}

const dbToGain = (db: number) => Math.pow(10, db / 20);

/** Builds the effect chain for `fx` inside `ctx` (live AudioContext or OfflineAudioContext). */
export function buildAudioFxChain(ctx: BaseAudioContext, fxIn: AudioClipEffects): AudioFxChain {
  const fx = normalizeAudioFx(fxIn);
  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.Q.value = Math.SQRT1_2;
  const highCut = ctx.createBiquadFilter();
  highCut.type = 'lowpass';
  highCut.Q.value = Math.SQRT1_2;
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = EQ_LOW_HZ;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = EQ_MID_HZ;
  mid.Q.value = EQ_MID_Q;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = EQ_HIGH_HZ;
  lowCut.connect(highCut);
  highCut.connect(low);
  low.connect(mid);
  mid.connect(high);
  const nodes: AudioNode[] = [lowCut, highCut, low, mid, high];
  let tail: AudioNode = high;

  let comp: DynamicsCompressorNode | null = null;
  let makeup: GainNode | null = null;
  if (fx.clarity > 0.5) {
    comp = ctx.createDynamicsCompressor();
    makeup = ctx.createGain();
    tail.connect(comp);
    comp.connect(makeup);
    tail = makeup;
    nodes.push(comp, makeup);
  }

  const output = ctx.createGain();
  nodes.push(output);
  let dry: GainNode | null = null;
  let wet: GainNode | null = null;
  if (fx.reverb > 0.5) {
    dry = ctx.createGain();
    wet = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.normalize = false;
    conv.buffer = reverbBuffer(ctx, fx.reverbSize);
    tail.connect(dry);
    tail.connect(conv);
    conv.connect(wet);
    dry.connect(output);
    wet.connect(output);
    nodes.push(dry, wet, conv);
  } else {
    tail.connect(output);
  }

  const set = (param: AudioParam, value: number, smoothing: number) => {
    if (smoothing > 0) param.setTargetAtTime(value, ctx.currentTime, smoothing);
    else param.value = value;
  };
  const update = (next: AudioClipEffects, smoothing = 0.02) => {
    const n = normalizeAudioFx(next);
    set(lowCut.frequency, n.lowCut, smoothing);
    set(highCut.frequency, Math.min(n.highCut, ctx.sampleRate / 2 - 100), smoothing);
    set(low.gain, n.eqLow, smoothing);
    set(mid.gain, n.eqMid, smoothing);
    set(high.gain, n.eqHigh, smoothing);
    if (comp && makeup) {
      const p = clarityParams(n.clarity);
      set(comp.threshold, p.threshold, smoothing);
      set(comp.ratio, p.ratio, smoothing);
      comp.knee.value = p.knee;
      comp.attack.value = p.attack;
      comp.release.value = p.release;
      set(makeup.gain, dbToGain(p.makeupDb), smoothing);
    }
    if (dry && wet) {
      const m = reverbMix(n.reverb);
      set(dry.gain, m.dry, smoothing);
      set(wet.gain, m.wet, smoothing);
    }
  };
  update(fx, 0);

  return {
    input: lowCut,
    output,
    key: audioFxStructureKey(fx),
    update,
    dispose: () => {
      for (const node of nodes) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
    },
  };
}
