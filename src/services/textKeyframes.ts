/**
 * Editing helpers for text keyframes (Phase 2B, step 1).
 *
 * The drawing side already exists: evaluateTextKeyframes in textAnimation.ts works out where a
 * keyframed text is at any moment, and preview and export both draw through it. This file only
 * adds, changes and removes keyframes in a text's `keyframes` list.
 *
 * Times are seconds from the text's start, so moving the text on the timeline keeps its
 * animation with it. A text without keyframes is drawn exactly as before.
 */
import type { KeyframeEasing, TextKeyframe, TextOverlay } from '../types/editor';
import { evaluateTextKeyframes, sanitizeTextKeyframe } from './textAnimation';

/** Two keyframes closer than this (seconds) are treated as the same one. */
export const TEXT_KEYFRAME_SNAP = 0.05;

/** Easing given to a new keyframe. Matches what the drawing code uses when none is saved. */
export const TEXT_KEYFRAME_DEFAULT_EASING: KeyframeEasing = 'ease_out';

export type TextKeyframeValues = Pick<TextKeyframe, 'positionX' | 'positionY' | 'scale' | 'rotation' | 'opacity'>;

/** Allowed range of each value (same as clip keyframes). */
export const TEXT_KEYFRAME_RANGES: Record<keyof TextKeyframeValues, { min: number; max: number }> = {
  positionX: { min: -100, max: 100 },
  positionY: { min: -100, max: 100 },
  scale: { min: 20, max: 250 },
  rotation: { min: -180, max: 180 },
  opacity: { min: 0, max: 100 },
};

const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

export function sortedTextKeyframes(text: Pick<TextOverlay, 'keyframes'>): TextKeyframe[] {
  return [...(text.keyframes ?? [])].sort((a, b) => a.time - b.time);
}

export function hasTextKeyframes(text: Pick<TextOverlay, 'keyframes'>): boolean {
  return (text.keyframes?.length ?? 0) > 0;
}

/** Time from the text's start for a timeline time, or null when the playhead is outside the text. */
export function textLocalTime(text: Pick<TextOverlay, 'startTime' | 'duration'>, timelineTime: number): number | null {
  const local = timelineTime - text.startTime;
  if (local < -0.001 || local > text.duration + 0.001) return null;
  return clamp(local, 0, Math.max(0, text.duration));
}

/** The values the keyframes give at this moment (no keyframes: no change, 0 / 0 / 100 / 0 / 100). */
export function textKeyframeValuesAt(text: Pick<TextOverlay, 'keyframes'>, localTime: number): TextKeyframeValues {
  const v = evaluateTextKeyframes(text.keyframes, localTime);
  return { positionX: v.positionX, positionY: v.positionY, scale: v.scale, rotation: v.rotation, opacity: v.opacity };
}

/** The keyframe sitting at this time, if any. */
export function textKeyframeAt(text: Pick<TextOverlay, 'keyframes'>, localTime: number): TextKeyframe | undefined {
  return sortedTextKeyframes(text).find((k) => Math.abs(k.time - localTime) < TEXT_KEYFRAME_SNAP);
}

/**
 * Adds a keyframe at `localTime`, or updates the one already there. Values not given are taken
 * from what the text looks like at that moment, so adding a keyframe never makes the text jump.
 */
export function upsertTextKeyframe(
  text: Pick<TextOverlay, 'duration' | 'keyframes'>,
  localTime: number,
  values: Partial<TextKeyframeValues> & { easing?: KeyframeEasing } = {},
  makeId: () => string = () => `tkf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
): TextKeyframe[] {
  const time = round2(clamp(localTime, 0, Math.max(0, text.duration)));
  const list = sortedTextKeyframes(text);
  const idx = list.findIndex((k) => Math.abs(k.time - time) < TEXT_KEYFRAME_SNAP);
  const now = idx >= 0 ? list[idx] : { ...textKeyframeValuesAt(text, time) };
  const pick = (key: keyof TextKeyframeValues) => {
    const r = TEXT_KEYFRAME_RANGES[key];
    return round2(clamp(values[key] ?? now[key], r.min, r.max));
  };
  const next: TextKeyframe = sanitizeTextKeyframe({
    id: idx >= 0 ? list[idx].id : makeId(),
    time: idx >= 0 ? list[idx].time : time,
    positionX: pick('positionX'),
    positionY: pick('positionY'),
    scale: pick('scale'),
    rotation: pick('rotation'),
    opacity: pick('opacity'),
    easing: values.easing ?? (idx >= 0 ? list[idx].easing : undefined) ?? TEXT_KEYFRAME_DEFAULT_EASING,
  });
  if (idx >= 0) list[idx] = next;
  else list.push(next);
  return list.sort((a, b) => a.time - b.time);
}

export function removeTextKeyframe(text: Pick<TextOverlay, 'keyframes'>, id: string): TextKeyframe[] {
  return sortedTextKeyframes(text).filter((k) => k.id !== id);
}

export function setTextKeyframeEasing(
  text: Pick<TextOverlay, 'keyframes'>,
  id: string,
  easing: KeyframeEasing
): TextKeyframe[] {
  return sortedTextKeyframes(text).map((k) => (k.id === id ? { ...k, easing } : k));
}

/** Nearest keyframe before / after the playhead (ignoring one sitting on it). */
export function neighbourTextKeyframes(
  text: Pick<TextOverlay, 'keyframes'>,
  localTime: number
): { previous?: TextKeyframe; next?: TextKeyframe } {
  const list = sortedTextKeyframes(text);
  const previous = [...list].reverse().find((k) => k.time < localTime - TEXT_KEYFRAME_SNAP);
  const next = list.find((k) => k.time > localTime + TEXT_KEYFRAME_SNAP);
  return { previous, next };
}
