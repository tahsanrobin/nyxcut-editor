/// <reference lib="webworker" />
/** Runs beat detection off the main thread so the editor stays responsive on long songs. */
import { detectBeats } from './beatDetection';

self.onmessage = (e: MessageEvent<{ samples: Float32Array; sampleRate: number }>) => {
  try {
    const result = detectBeats(e.data.samples, e.data.sampleRate);
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
