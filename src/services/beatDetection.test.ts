import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBeats, shiftBeatsHalf } from './beatDetection.ts';
import { seededRandom } from './colorFinish.ts';

const SR = 48000;

/** Synthetic music: a kick drum on each beat, optional off-beat hi-hats, a steady pad and hiss. */
function song(beats: number[], dur: number, opts: { hats?: boolean; pad?: boolean; noise?: number } = {}) {
  const rand = seededRandom(7);
  const d = new Float32Array(Math.round(dur * SR));
  const add = (t: number, len: number, fn: (x: number) => number) => {
    const s = Math.round(t * SR);
    for (let i = 0; i < len * SR && s + i < d.length; i++) d[s + i] += fn(i / SR);
  };
  beats.forEach((t, k) => {
    add(t, 0.3, (x) => 0.6 * Math.sin(2 * Math.PI * (60 + 90 * Math.exp(-x * 30)) * x) * Math.exp(-x * 9));
    if (opts.hats && k + 1 < beats.length) add((t + beats[k + 1]) / 2, 0.03, () => 0.12 * (rand() * 2 - 1));
  });
  for (let i = 0; i < d.length; i++) {
    if (opts.pad) d[i] += 0.08 * Math.sin((2 * Math.PI * 220 * i) / SR) + 0.05 * Math.sin((2 * Math.PI * 277 * i) / SR);
    if (opts.noise) d[i] += opts.noise * (rand() * 2 - 1);
  }
  return d;
}

const grid = (bpm: number, start: number, dur: number) => {
  const out: number[] = [];
  for (let t = start; t < dur - 0.3; t += 60 / bpm) out.push(t);
  return out;
};

/** Every true beat must have a detected beat within `tolSec`, with no extra beats. */
function assertBeatsMatch(found: number[], truth: number[], tolSec: number) {
  assert.equal(found.length, truth.length, `beat count ${found.length} vs ${truth.length}`);
  truth.forEach((t, i) => {
    assert.ok(Math.abs(found[i] - t) <= tolSec, `beat ${i}: ${found[i]} vs ${t.toFixed(3)}`);
  });
}

test('steady 120 BPM: exact tempo and beats within 5 ms', () => {
  const truth = grid(120, 0.5, 12);
  const r = detectBeats(song(truth, 12), SR);
  assert.equal(r.bpm, 120);
  assertBeatsMatch(r.times, truth, 0.005);
  assert.ok(r.confidence >= 0.9);
});

test('kick + off-beat hi-hats + pad: locks to the kick, not the hats or double speed', () => {
  const truth = grid(95, 0.3, 15);
  const r = detectBeats(song(truth, 15, { hats: true, pad: true, noise: 0.02 }), SR);
  assert.ok(Math.abs(r.bpm - 95) < 0.5, `bpm ${r.bpm}`);
  assertBeatsMatch(r.times, truth, 0.005);
});

test('fast 140 BPM with hats', () => {
  const truth = grid(140, 0.2, 12);
  const r = detectBeats(song(truth, 12, { hats: true, noise: 0.03 }), SR);
  assert.ok(Math.abs(r.bpm - 140) < 0.5, `bpm ${r.bpm}`);
  assertBeatsMatch(r.times, truth, 0.005);
});

test('silent intro: no beats before the music starts', () => {
  const truth = grid(110, 3, 14);
  const r = detectBeats(song(truth, 14), SR);
  assertBeatsMatch(r.times, truth, 0.005);
});

test('tempo drifting 116 → 124 BPM: beats follow the music', () => {
  const truth: number[] = [];
  for (let t = 0.4; t < 20; t += 60 / (116 + 8 * (t / 20))) truth.push(t);
  const r = detectBeats(song(truth, 20.5, { hats: true }), SR);
  assertBeatsMatch(r.times, truth, 0.006);
});

test('noise and steady pads: no beat reported', () => {
  for (const d of [song([], 10, { noise: 0.2 }), song([], 10, { pad: true })]) {
    const r = detectBeats(d, SR);
    assert.equal(r.times.length, 0);
    assert.ok(r.confidence < 0.15);
  }
});

test('silence and very short audio do not crash', () => {
  assert.equal(detectBeats(new Float32Array(SR * 3), SR).times.length, 0);
  assert.equal(detectBeats(new Float32Array(100), SR).times.length, 0);
  // 44.1 kHz input works the same.
  const truth = grid(120, 0.5, 8).map((t) => t);
  const d48 = song(truth, 8);
  const d44 = new Float32Array(Math.floor((d48.length * 44100) / 48000));
  for (let i = 0; i < d44.length; i++) d44[i] = d48[Math.floor((i * 48000) / 44100)];
  const r = detectBeats(d44, 44100);
  assert.equal(r.bpm, 120);
  assertBeatsMatch(r.times, truth, 0.006);
});

test('shift half a beat moves each beat to the middle of its gap', () => {
  assert.deepEqual(shiftBeatsHalf([1, 1.5, 2, 2.6]), [1.25, 1.75, 2.3, 2.9]);
  assert.deepEqual(shiftBeatsHalf([3]), [3]);
  assert.deepEqual(shiftBeatsHalf([]), []);
});