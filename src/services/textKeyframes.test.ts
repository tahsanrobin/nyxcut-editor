import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasTextKeyframes,
  neighbourTextKeyframes,
  removeTextKeyframe,
  setTextKeyframeEasing,
  textKeyframeAt,
  textKeyframeValuesAt,
  textLocalTime,
  upsertTextKeyframe,
} from './textKeyframes.ts';
import { evaluateTextAnimation } from './textAnimation.ts';
import type { TextOverlay } from '../types/editor.ts';

const text = (patch: Partial<TextOverlay> = {}): TextOverlay => ({
  id: 't1',
  text: 'CLUTCH',
  startTime: 2,
  duration: 4,
  stylePreset: 'subtitle',
  color: '#ffffff',
  fontSize: 40,
  positionY: 'center',
  ...patch,
});

let n = 0;
const id = () => `k${++n}`;

test('a text without keyframes keeps its look', () => {
  const t = text();
  assert.equal(hasTextKeyframes(t), false);
  assert.deepEqual(textKeyframeValuesAt(t, 1), { positionX: 0, positionY: 0, scale: 100, rotation: 0, opacity: 100 });
  const s = evaluateTextAnimation(t, 3);
  assert.equal(s.offsetPctX, 0);
  assert.equal(s.scale, 1);
  assert.equal(s.alpha, 1);
});

test('first keyframe starts from the current look, so nothing jumps', () => {
  const t = text();
  const list = upsertTextKeyframe(t, 1, {}, id);
  assert.equal(list.length, 1);
  assert.equal(list[0].time, 1);
  assert.equal(list[0].positionX, 0);
  assert.equal(list[0].scale, 100);
  assert.equal(list[0].opacity, 100);
  assert.equal(list[0].easing, 'ease_out');
});

test('adding at a new time uses the in-between look; at the same time it updates', () => {
  let t = text();
  t = { ...t, keyframes: upsertTextKeyframe(t, 0, { positionX: -40 }, id) };
  t = { ...t, keyframes: upsertTextKeyframe(t, 2, { positionX: 40, easing: 'linear' }, id) };
  // Halfway between, linear: 0. A new keyframe there keeps that value.
  t = { ...t, keyframes: upsertTextKeyframe(t, 1, {}, id) };
  assert.equal(t.keyframes!.length, 3);
  assert.equal(textKeyframeAt(t, 1)!.positionX, 0);
  // Same time (within the snap) changes that keyframe instead of adding one.
  const before = textKeyframeAt(t, 1)!.id;
  t = { ...t, keyframes: upsertTextKeyframe(t, 1.03, { scale: 150 }, id) };
  assert.equal(t.keyframes!.length, 3);
  assert.equal(textKeyframeAt(t, 1)!.id, before);
  assert.equal(textKeyframeAt(t, 1)!.scale, 150);
  assert.equal(textKeyframeAt(t, 1)!.positionX, 0);
});

test('values and times are kept inside their ranges', () => {
  const t = text();
  const [k] = upsertTextKeyframe(t, 99, { positionX: 500, scale: 5, rotation: -999, opacity: 120 }, id);
  assert.equal(k.time, 4);
  assert.equal(k.positionX, 100);
  assert.equal(k.scale, 20);
  assert.equal(k.rotation, -180);
  assert.equal(k.opacity, 100);
});

test('keyframes drive the drawing state used by preview and export', () => {
  let t = text();
  t = { ...t, keyframes: upsertTextKeyframe(t, 0, { scale: 100, opacity: 100 }, id) };
  t = { ...t, keyframes: upsertTextKeyframe(t, 2, { scale: 200, opacity: 50, rotation: 90, easing: 'linear' }, id) };
  const mid = evaluateTextAnimation(t, 2 + 1); // 1 s into the text
  assert.ok(Math.abs(mid.scale - 1.5) < 1e-9);
  assert.ok(Math.abs(mid.alpha - 0.75) < 1e-9);
  assert.ok(Math.abs(mid.rotationDeg - 45) < 1e-9);
  const end = evaluateTextAnimation(t, 2 + 3.5);
  assert.equal(end.scale, 2);
});

test('easing, delete and neighbours', () => {
  let t = text();
  for (const time of [0.5, 1.5, 3]) t = { ...t, keyframes: upsertTextKeyframe(t, time, {}, id) };
  const middle = textKeyframeAt(t, 1.5)!;
  t = { ...t, keyframes: setTextKeyframeEasing(t, middle.id, 'ease_in_out') };
  assert.equal(textKeyframeAt(t, 1.5)!.easing, 'ease_in_out');

  const around = neighbourTextKeyframes(t, 1.5);
  assert.equal(around.previous!.time, 0.5);
  assert.equal(around.next!.time, 3);
  assert.equal(neighbourTextKeyframes(t, -1).next!.time, 0.5);
  assert.equal(neighbourTextKeyframes(t, 10).previous!.time, 3);

  t = { ...t, keyframes: removeTextKeyframe(t, middle.id) };
  assert.equal(t.keyframes!.length, 2);
  assert.equal(textKeyframeAt(t, 1.5), undefined);
});

test('playhead outside the text gives no local time', () => {
  const t = text();
  assert.equal(textLocalTime(t, 1), null);
  assert.equal(textLocalTime(t, 7), null);
  assert.equal(textLocalTime(t, 3.25), 1.25);
  assert.equal(textLocalTime(t, 6), 4);
});
