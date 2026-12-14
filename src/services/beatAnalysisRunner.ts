/**
 * Decodes an audio clip's file and finds its beats (in a background worker when possible).
 */
import type { AudioBeatAnalysis } from '../types/editor';
import { detectBeats, type BeatAnalysis } from './beatDetection';
import { downmixToMono } from './voiceRecorder';
import { decodeWithWebAudio } from './export/offlineAudioMixer';

function runInWorker(samples: Float32Array, sampleRate: number): Promise<BeatAnalysis> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./beatWorker.ts', import.meta.url), { type: 'module' });
    } catch (err) {
      reject(err);
      return;
    }
    const timer = window.setTimeout(() => {
      worker.terminate();
      reject(new Error('timeout'));
    }, 60000);
    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: BeatAnalysis; error?: string }>) => {
      window.clearTimeout(timer);
      worker.terminate();
      if (e.data.ok && e.data.result) resolve(e.data.result);
      else reject(new Error(e.data.error ?? 'failed'));
    };
    worker.onerror = (e) => {
      window.clearTimeout(timer);
      worker.terminate();
      reject(new Error(e.message || 'worker error'));
    };
    worker.postMessage({ samples, sampleRate }, [samples.buffer]);
  });
}

/** Returns null when the file can't be decoded. */
export async function analyzeAudioUrlBeats(url: string): Promise<AudioBeatAnalysis | null> {
  const buf = await decodeWithWebAudio(url);
  if (!buf) return null;
  const channels = Array.from({ length: buf.numberOfChannels }, (_, ch) => buf.getChannelData(ch));
  const mono = downmixToMono(channels);
  // The worker takes ownership of the samples, so give it a copy it can keep.
  const copy = new Float32Array(mono);
  let result: BeatAnalysis;
  try {
    result = await runInWorker(copy, buf.sampleRate);
  } catch {
    result = detectBeats(mono, buf.sampleRate); // no worker support: do it here
  }
  return { bpm: result.bpm, times: result.times, confidence: result.confidence };
}
