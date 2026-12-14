/**
 * Beats and markers on the timeline.
 *
 * Beats are stored in source-file seconds on the audio clip, so they stay on the music when
 * the clip is moved, trimmed, split or sped up; this module maps them to timeline seconds.
 * Built-in music has a known tempo, so its beats are exact (step 0 of the synth pattern is a
 * beat, then every 60/BPM seconds), matching how playback and export schedule the notes.
 */
import type { AudioClip, TimelineMarker } from '../types/editor';
import { BUILTIN_AUDIO_TRACKS } from '../data/presets';
import { getAudioEffectiveDuration, getAudioSpeed, getAudioTrimStart } from './audioWaveform';

/** A marker counts as "at" a time within this many seconds. */
export const MARKER_TOLERANCE_SEC = 0.05;

function isBuiltinMusic(clip: AudioClip): boolean {
  return clip.sourceType === 'builtin' && !!clip.builtinTrackId && !clip.builtinTrackId.startsWith('sfx_');
}

/** Tempo of a clip's music, or null when unknown / no steady beat. */
export function clipBpm(clip: AudioClip): number | null {
  if (isBuiltinMusic(clip)) {
    const meta = BUILTIN_AUDIO_TRACKS.find((t) => t.id === clip.builtinTrackId);
    return meta?.bpm ?? 128;
  }
  const a = clip.beatAnalysis;
  return a && a.times.length > 0 && a.bpm > 0 ? a.bpm : null;
}

/** Whether beats can be shown for this clip right now (known tempo or a finished analysis). */
export function clipHasBeats(clip: AudioClip): boolean {
  return clipBpm(clip) !== null;
}

/** Beat times of the part of the source that plays, in source seconds. */
export function clipBeatSourceTimes(clip: AudioClip): number[] {
  const speed = getAudioSpeed(clip);
  const from = getAudioTrimStart(clip);
  const to = from + getAudioEffectiveDuration(clip) * speed;
  if (isBuiltinMusic(clip)) {
    const period = 60 / (clipBpm(clip) ?? 128);
    const out: number[] = [];
    for (let k = Math.ceil(from / period - 1e-9); k * period < to - 1e-9; k++) out.push(k * period);
    return out;
  }
  return (clip.beatAnalysis?.times ?? []).filter((t) => t >= from - 1e-9 && t < to - 1e-9);
}

/** Where this clip's beats fall on the timeline (empty unless "Show beats" is on). */
export function clipBeatTimelineTimes(clip: AudioClip): number[] {
  if (!clip.showBeats) return [];
  const speed = getAudioSpeed(clip);
  const from = getAudioTrimStart(clip);
  return clipBeatSourceTimes(clip).map((m) => Number((clip.startTime + (m - from) / speed).toFixed(4)));
}

/** All shown beats of the given clips, sorted (for snapping). */
export function collectBeatTimes(clips: AudioClip[], excludeIds?: Set<string>): number[] {
  const out: number[] = [];
  for (const c of clips) {
    if (excludeIds?.has(c.id)) continue;
    out.push(...clipBeatTimelineTimes(c));
  }
  return out.sort((a, b) => a - b);
}

export function markerAt(markers: TimelineMarker[] | undefined, time: number): TimelineMarker | null {
  let best: TimelineMarker | null = null;
  for (const m of markers ?? []) {
    if (Math.abs(m.time - time) <= MARKER_TOLERANCE_SEC && (!best || Math.abs(m.time - time) < Math.abs(best.time - time))) {
      best = m;
    }
  }
  return best;
}

/** Adds a marker at `time`, or removes the one already there. Kept sorted by time. */
export function toggleMarkerAt(markers: TimelineMarker[] | undefined, time: number, id: string): TimelineMarker[] {
  const list = markers ?? [];
  const existing = markerAt(list, time);
  if (existing) return list.filter((m) => m.id !== existing.id);
  return [...list, { id, time: Number(Math.max(0, time).toFixed(3)) }].sort((a, b) => a.time - b.time);
}

/** Shows only every Nth beat when beats would be closer than `minPx` on screen. */
export function beatDisplayStride(bpm: number, pxPerSec: number, speed = 1, minPx = 6): number {
  const px = (60 / bpm / speed) * pxPerSec;
  if (px >= minPx) return 1;
  let stride = 2;
  while (px * stride < minPx && stride < 64) stride *= 2;
  return stride;
}
