/**
 * Voice recording for the A3 voice track.
 *
 * The microphone is recorded with MediaRecorder (light on the CPU and supported by Android
 * WebView), then decoded and saved as a mono 16-bit WAV. WAV is used instead of the recorder's
 * own WebM/MP4 because those files often have no duration or seek index, which makes seeking
 * in playback unreliable; a WAV seeks exactly, in playback and export alike.
 */

/** Longest single recording (keeps the WAV well under the 120 MB media limit: ~55 MB). */
export const MAX_RECORDING_SEC = 600;

export type MicErrorKind = 'unsupported' | 'denied' | 'no_device' | 'busy' | 'unknown';

/** Plain-language message for a microphone error. */
export function describeMicError(err: unknown): { kind: MicErrorKind; message: string } {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return {
      kind: 'denied',
      message: 'Microphone access was blocked. Allow the microphone for Nyxcut Editor in your phone or browser settings, then try again.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return { kind: 'no_device', message: 'No microphone was found on this device.' };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return { kind: 'busy', message: 'The microphone is being used by another app. Close it and try again.' };
  }
  if (name === 'unsupported') {
    return { kind: 'unsupported', message: 'Voice recording is not supported in this browser.' };
  }
  return { kind: 'unknown', message: 'Could not start the microphone. Please try again.' };
}

/** Picks a recording format this device supports ('' = let the browser choose). */
export function pickRecorderMimeType(isSupported: (t: string) => boolean): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/aac'];
  for (const t of candidates) {
    try {
      if (isSupported(t)) return t;
    } catch {
      // ignore
    }
  }
  return '';
}

/** Averages all channels into one (voice is mono). */
export function downmixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const len = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(len);
  for (const ch of channels) for (let i = 0; i < len; i++) out[i] += ch[i];
  for (let i = 0; i < len; i++) out[i] /= channels.length;
  return out;
}

/** Encodes mono samples (-1..1) as a 16-bit PCM WAV file. */
export function encodeWavMono16(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits
  str(36, 'data');
  v.setUint32(40, dataBytes, true);
  let off = 44;
  for (let i = 0; i < samples.length; i++, off += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(off, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
  }
  return buf;
}

/** Peak of a block of samples, as a 0..1 meter position (-60 dB → 0, 0 dB → 1). */
export function meterLevel(samples: Float32Array | number[]): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  if (peak <= 0.001) return 0;
  const db = 20 * Math.log10(peak);
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

/** "Voice 3" — the next free number among existing clip names. */
export function nextVoiceName(existingNames: string[]): string {
  let max = 0;
  for (const n of existingNames) {
    const m = /^Voice (\d+)$/.exec(n.trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `Voice ${max + 1}`;
}

export function formatRecordTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Decodes a recorded blob and returns it as a mono WAV file. */
export async function recordingToWavFile(blob: Blob, name: string): Promise<{ file: File; duration: number }> {
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const mono = downmixToMono(Array.from({ length: decoded.numberOfChannels }, (_, ch) => decoded.getChannelData(ch)));
    const wav = encodeWavMono16(mono, decoded.sampleRate);
    return {
      file: new File([wav], `${name}.wav`, { type: 'audio/wav' }),
      duration: mono.length / decoded.sampleRate,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

export interface MicSession {
  stream: MediaStream;
  /** 0..1 level of the last ~40 ms of sound. */
  readLevel: () => number;
  start: () => Promise<void>;
  /** Stops and returns what was recorded. */
  stop: () => Promise<Blob>;
  /** Releases the microphone without keeping anything. */
  release: () => void;
}

/** Asks for the microphone and prepares a recorder (not started yet). */
export async function openMicSession(): Promise<MicSession> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw Object.assign(new Error('unsupported'), { name: 'unsupported' });
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const meterCtx = new AudioCtx();
  const analyser = meterCtx.createAnalyser();
  analyser.fftSize = 2048;
  meterCtx.createMediaStreamSource(stream).connect(analyser);
  meterCtx.resume().catch(() => {});
  const meterBuf = new Float32Array(analyser.fftSize);

  const mimeType = pickRecorderMimeType((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => t.stop());
    meterCtx.close().catch(() => {});
  };

  return {
    stream,
    readLevel: () => {
      analyser.getFloatTimeDomainData(meterBuf);
      return meterLevel(meterBuf);
    },
    start: () =>
      new Promise<void>((resolve, reject) => {
        recorder.onstart = () => resolve();
        recorder.onerror = () => reject(new Error('recorder error'));
        recorder.start(1000);
      }),
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
          release();
          resolve(blob);
        };
        if (recorder.state === 'inactive') recorder.onstop(new Event('stop'));
        else recorder.stop();
      }),
    release,
  };
}
