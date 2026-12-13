import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_FX_PRESETS,
  DEFAULT_AUDIO_FX,
  audioFxStructureKey,
  audioFxTailSec,
  buildReverbImpulse,
  clarityParams,
  hasAudibleFx,
  matchAudioFxPreset,
  normalizeAudioFx,
  reverbDecaySec,
  reverbMix,
} from './audioEffects.ts';

test('neutral or missing effects change nothing; any real setting does', () => {
  assert.equal(hasAudibleFx(undefined), false);
  assert.equal(hasAudibleFx(DEFAULT_AUDIO_FX), false);
  assert.equal(hasAudibleFx({ ...DEFAULT_AUDIO_FX, eqLow: 3 }), true);
  assert.equal(hasAudibleFx({ ...DEFAULT_AUDIO_FX, lowCut: 100 }), true);
  assert.equal(hasAudibleFx({ ...DEFAULT_AUDIO_FX, highCut: 8000 }), true);
  assert.equal(hasAudibleFx({ ...DEFAULT_AUDIO_FX, clarity: 10 }), true);
  assert.equal(hasAudibleFx({ ...DEFAULT_AUDIO_FX, reverb: 10 }), true);
  // Room size alone does nothing while reverb is off.
  assert.equal(hasAudibleFx({ ...DEFAULT_AUDIO_FX, reverbSize: 90 }), false);
});

test('normalize fills gaps and clamps bad values from old or edited projects', () => {
  const n = normalizeAudioFx({ eqLow: 40, eqHigh: Number.NaN, lowCut: 5, highCut: 99999, reverb: -3 } as never);
  assert.equal(n.eqLow, 12);
  assert.equal(n.eqHigh, 0);
  assert.equal(n.eqMid, 0);
  assert.equal(n.lowCut, 20);
  assert.equal(n.highCut, 20000);
  assert.equal(n.reverb, 0);
  assert.equal(n.reverbSize, DEFAULT_AUDIO_FX.reverbSize);
});

test('every preset is valid, audible (except None) and recognised back', () => {
  const ids = new Set<string>();
  for (const p of AUDIO_FX_PRESETS) {
    assert.ok(!ids.has(p.id), `unique id ${p.id}`);
    ids.add(p.id);
    if (!p.fx) {
      assert.equal(matchAudioFxPreset(undefined), p.id);
      continue;
    }
    assert.deepEqual(normalizeAudioFx(p.fx), p.fx, `${p.id} already in range`);
    assert.ok(hasAudibleFx(p.fx), `${p.id} changes the sound`);
    assert.equal(matchAudioFxPreset(p.fx), p.id);
  }
  assert.equal(matchAudioFxPreset({ ...DEFAULT_AUDIO_FX, eqLow: 5 }), null, 'custom settings match no preset');
});

test('clarity compresses harder as it rises and gives back part of the lost level', () => {
  const off = clarityParams(0);
  const half = clarityParams(50);
  const full = clarityParams(100);
  assert.equal(off.makeupDb, 0);
  assert.ok(half.threshold < off.threshold && full.threshold < half.threshold);
  assert.ok(half.ratio > off.ratio && full.ratio > half.ratio);
  // The browser compressor adds its own make-up gain; ours is only a small top-up.
  assert.ok(full.makeupDb > half.makeupDb && full.makeupDb <= 3);
});

test('reverb mix: dry stays dominant, wet grows with the amount', () => {
  assert.deepEqual(reverbMix(0), { dry: 1, wet: 0 });
  const m = reverbMix(100);
  assert.ok(m.wet > 0.5 && m.dry >= 0.6);
});

test('reverb impulse is repeatable, decays, has unit energy and a pre-delay', () => {
  const sr = 48000;
  const a = buildReverbImpulse(sr, 50);
  const b = buildReverbImpulse(sr, 50);
  assert.equal(a.length, 2);
  assert.deepEqual(a[0], b[0], 'same size → same samples');
  assert.notDeepEqual(a[0].subarray(2000, 2100), a[1].subarray(2000, 2100), 'left and right differ (stereo)');
  for (const ch of a) {
    let energy = 0;
    for (const v of ch) energy += v * v;
    assert.ok(Math.abs(energy - 1) < 1e-3, `unit energy, got ${energy}`);
    assert.equal(ch[0], 0, 'silent pre-delay');
    const rms = (from: number, to: number) => {
      let s = 0;
      for (let i = from; i < to; i++) s += ch[i] * ch[i];
      return Math.sqrt(s / (to - from));
    };
    const early = rms(2000, 6000);
    const late = rms(ch.length - 6000, ch.length - 2000);
    assert.ok(late < early / 100, `tail is ~40 dB+ quieter (${early} vs ${late})`);
  }
  assert.ok(buildReverbImpulse(sr, 100)[0].length > buildReverbImpulse(sr, 0)[0].length, 'bigger room, longer tail');
  assert.ok(reverbDecaySec(0) >= 0.5 && reverbDecaySec(100) <= 4.01);
});

test('tail length and chain shape key', () => {
  assert.equal(audioFxTailSec(undefined), 0);
  assert.equal(audioFxTailSec({ ...DEFAULT_AUDIO_FX, eqLow: 4 }), 0, 'EQ alone has no tail');
  assert.ok(audioFxTailSec({ ...DEFAULT_AUDIO_FX, reverb: 30, reverbSize: 100 }) > 4);
  const base = { ...DEFAULT_AUDIO_FX, eqLow: 2 };
  assert.equal(audioFxStructureKey(base), audioFxStructureKey({ ...base, eqLow: -6, lowCut: 200 }), 'sliders keep the shape');
  assert.notEqual(audioFxStructureKey(base), audioFxStructureKey({ ...base, clarity: 20 }));
  assert.notEqual(audioFxStructureKey({ ...base, reverb: 20 }), audioFxStructureKey({ ...base, reverb: 20, reverbSize: 80 }));
});
