import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AudioClip, Project } from '../types/editor.ts';
import {
  beatDisplayStride,
  clipBeatSourceTimes,
  clipBeatTimelineTimes,
  clipBpm,
  clipHasBeats,
  collectBeatTimes,
  markerAt,
  toggleMarkerAt,
} from './beatMarkers.ts';
import { collectSnapTargets, computeMagneticSnap } from './timelineEngine.ts';
import { BUILTIN_AUDIO_TRACKS } from '../data/presets.ts';

const fileClip = (over: Partial<AudioClip> = {}): AudioClip => ({
  id: 'f',
  name: 'Song',
  sourceType: 'file',
  srcUrl: 'blob:x',
  startTime: 2,
  duration: 4,
  originalDuration: 10,
  trimStart: 1,
  trimEnd: 5,
  volume: 100,
  beatAnalysis: { bpm: 120, times: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5], confidence: 1 },
  showBeats: true,
  ...over,
});

test('file beats map from the source to the timeline through trim, move and speed', () => {
  const c = fileClip();
  assert.deepEqual(clipBeatSourceTimes(c), [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5], 'only the trimmed part plays');
  assert.deepEqual(clipBeatTimelineTimes(c), [2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
  // Moving the clip moves the beats with it.
  assert.deepEqual(clipBeatTimelineTimes({ ...c, startTime: 10 }).slice(0, 2), [10, 10.5]);
  // Double speed: the same 4 s of source plays in 2 s, beats twice as close.
  const fast = { ...c, speed: 2, duration: 2 };
  assert.deepEqual(clipBeatTimelineTimes(fast), [2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75]);
  // Hidden or not analysed: nothing on the timeline.
  assert.deepEqual(clipBeatTimelineTimes({ ...c, showBeats: false }), []);
  assert.equal(clipHasBeats({ ...c, beatAnalysis: undefined }), false);
  assert.equal(clipHasBeats({ ...c, beatAnalysis: { bpm: 0, times: [], confidence: 0.05 } }), false, 'no steady beat');
});

test('built-in music beats come from its known tempo; sound effects have none', () => {
  const music = BUILTIN_AUDIO_TRACKS.find((t) => !t.id.startsWith('sfx_'))!;
  const sfx = BUILTIN_AUDIO_TRACKS.find((t) => t.id.startsWith('sfx_'))!;
  const clip: AudioClip = {
    id: 'b',
    name: music.title,
    sourceType: 'builtin',
    builtinTrackId: music.id,
    startTime: 1,
    duration: 3,
    trimStart: 0,
    trimEnd: 3,
    volume: 80,
    showBeats: true,
  };
  const period = 60 / music.bpm!;
  assert.equal(clipBpm(clip), music.bpm);
  const times = clipBeatTimelineTimes(clip);
  assert.equal(times[0], 1, 'first beat at the clip start');
  assert.ok(Math.abs(times[1] - times[0] - period) < 1e-3);
  assert.equal(times.length, Math.ceil(3 / period - 1e-9));
  // Trimmed into the song: the first beat is the next whole beat after the trim point.
  const trimmed = clipBeatTimelineTimes({ ...clip, trimStart: period * 0.5, trimEnd: 3 + period * 0.5 });
  assert.ok(Math.abs(trimmed[0] - (1 + period * 0.5)) < 1e-3);
  assert.equal(clipBpm({ ...clip, builtinTrackId: sfx.id }), null);
});

test('markers: add, find, remove, stay sorted', () => {
  let m = toggleMarkerAt(undefined, 3.21, 'a');
  m = toggleMarkerAt(m, 1.5, 'b');
  assert.deepEqual(m.map((x) => x.time), [1.5, 3.21]);
  assert.equal(markerAt(m, 3.24)?.id, 'a', 'within tolerance');
  assert.equal(markerAt(m, 3.3), null);
  m = toggleMarkerAt(m, 3.2, 'c');
  assert.deepEqual(m.map((x) => x.id), ['b'], 'tapping again at the same spot removes it');
});

test('snapping includes shown beats and markers', () => {
  const project = {
    id: 'p', title: 'p', updatedAt: 0, aspectRatio: '9:16', coverImage: '', category: 'custom',
    videoClips: [], textOverlays: [], audioClips: [fileClip()],
    markers: [{ id: 'm', time: 7.77 }],
  } as unknown as Project;
  const targets = collectSnapTargets(project);
  for (const t of [2.5, 3.5, 5.5, 7.77]) assert.ok(targets.includes(t), `has ${t}`);
  assert.equal(computeMagneticSnap(3.53, targets, 48, true).snappedTime, 3.5);
  assert.equal(computeMagneticSnap(7.8, targets, 48, true).snappedTime, 7.77);
  // The clip being dragged doesn't snap to its own beats.
  const without = collectSnapTargets(project, { excludeIds: new Set(['f']) });
  assert.ok(!without.includes(2.5));
  assert.deepEqual(collectBeatTimes([fileClip({ showBeats: false })]), []);
});

test('dense beats are thinned on screen when zoomed out', () => {
  assert.equal(beatDisplayStride(120, 48), 1, '24 px apart: all shown');
  assert.equal(beatDisplayStride(120, 8), 2, '4 px apart: every 2nd');
  assert.equal(beatDisplayStride(180, 4), 8, '1.3 px apart: every 8th keeps dots 6+ px apart');
});
