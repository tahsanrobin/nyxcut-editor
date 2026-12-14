import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeMicError,
  downmixToMono,
  encodeWavMono16,
  formatRecordTime,
  meterLevel,
  nextVoiceName,
  pickRecorderMimeType,
} from './voiceRecorder.ts';

test('WAV header and samples are written correctly', () => {
  const samples = new Float32Array([0, 1, -1, 0.5, -0.5, 2, -2]);
  const buf = encodeWavMono16(samples, 48000);
  const v = new DataView(buf);
  const str = (o: number, n: number) => String.fromCharCode(...new Uint8Array(buf, o, n));
  assert.equal(str(0, 4), 'RIFF');
  assert.equal(str(8, 4), 'WAVE');
  assert.equal(str(12, 4), 'fmt ');
  assert.equal(str(36, 4), 'data');
  assert.equal(v.getUint32(4, true), buf.byteLength - 8);
  assert.equal(v.getUint16(20, true), 1, 'PCM');
  assert.equal(v.getUint16(22, true), 1, 'mono');
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(28, true), 96000, 'byte rate');
  assert.equal(v.getUint16(34, true), 16, 'bits');
  assert.equal(v.getUint32(40, true), samples.length * 2);
  const read = (i: number) => v.getInt16(44 + i * 2, true);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(read), [0, 32767, -32768, 16384, -16384, 32767, -32768], 'clipped to range');
});

test('downmix averages channels and keeps mono as is', () => {
  const l = new Float32Array([1, 0.5, 0]);
  const r = new Float32Array([0, 0.5, -1]);
  assert.deepEqual(Array.from(downmixToMono([l, r])), [0.5, 0.5, -0.5]);
  assert.equal(downmixToMono([l]), l);
  assert.equal(downmixToMono([]).length, 0);
});

test('level meter maps -60..0 dB onto 0..1', () => {
  assert.equal(meterLevel(new Float32Array(64)), 0);
  assert.equal(meterLevel([1]), 1);
  assert.ok(Math.abs(meterLevel([0.1]) - 2 / 3) < 1e-9, '-20 dB is two thirds up');
  assert.ok(Math.abs(meterLevel([0.001, -0.0011]) - 0.0138) < 0.01, 'near silence is near zero');
});

test('microphone errors become plain messages', () => {
  assert.equal(describeMicError({ name: 'NotAllowedError' }).kind, 'denied');
  assert.equal(describeMicError({ name: 'NotFoundError' }).kind, 'no_device');
  assert.equal(describeMicError({ name: 'NotReadableError' }).kind, 'busy');
  assert.equal(describeMicError({ name: 'unsupported' }).kind, 'unsupported');
  assert.equal(describeMicError(new Error('x')).kind, 'unknown');
  assert.equal(describeMicError(null).kind, 'unknown');
  for (const k of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'x']) {
    assert.ok(describeMicError({ name: k }).message.length > 10);
  }
});

test('recording format: first supported one, or browser default', () => {
  assert.equal(pickRecorderMimeType((t) => t === 'audio/mp4'), 'audio/mp4');
  assert.equal(pickRecorderMimeType(() => true), 'audio/webm;codecs=opus');
  assert.equal(pickRecorderMimeType(() => false), '');
  assert.equal(pickRecorderMimeType(() => { throw new Error('x'); }), '');
});

test('voice clip names count up; time reads m:ss', () => {
  assert.equal(nextVoiceName([]), 'Voice 1');
  assert.equal(nextVoiceName(['Phonk Drift 808', 'Voice 1', 'Voice 4', 'Voice 2 copy']), 'Voice 5');
  assert.equal(formatRecordTime(0), '0:00');
  assert.equal(formatRecordTime(65.9), '1:05');
  assert.equal(formatRecordTime(-3), '0:00');
});
