import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Headphones, Mic, Square, X } from 'lucide-react';
import {
  MAX_RECORDING_SEC,
  describeMicError,
  formatRecordTime,
  openMicSession,
  recordingToWavFile,
  type MicSession,
} from '../../services/voiceRecorder';

interface VoiceRecorderSheetProps {
  /** Timeline second where the recording will be placed (the playhead when Record is pressed). */
  playheadTime: number;
  /** Name for the new clip, e.g. "Voice 2". */
  clipName: string;
  /** Start timeline playback from the playhead (to narrate over the video). */
  onBeginPlayback: () => void;
  onStopPlayback: () => void;
  /** Store the recording and add it to the timeline. */
  onSave: (file: File, startTime: number) => Promise<void>;
  onClose: () => void;
}

type Phase = 'opening' | 'ready' | 'recording' | 'saving' | 'error';

export default function VoiceRecorderSheet({
  playheadTime,
  clipName,
  onBeginPlayback,
  onStopPlayback,
  onSave,
  onClose,
}: VoiceRecorderSheetProps) {
  const [phase, setPhase] = useState<Phase>('opening');
  const [error, setError] = useState('');
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [playAlong, setPlayAlong] = useState(true);
  const sessionRef = useRef<MicSession | null>(null);
  const startedAtRef = useRef(0);
  const startTimeRef = useRef(playheadTime);
  const phaseRef = useRef<Phase>('opening');
  phaseRef.current = phase;

  // Ask for the microphone as soon as the sheet opens, so the level meter shows it works.
  useEffect(() => {
    let cancelled = false;
    openMicSession()
      .then((s) => {
        if (cancelled) {
          s.release();
          return;
        }
        sessionRef.current = s;
        setPhase('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(describeMicError(err).message);
        setPhase('error');
      });
    return () => {
      cancelled = true;
      sessionRef.current?.release();
      sessionRef.current = null;
    };
  }, []);

  // Level meter and timer.
  useEffect(() => {
    if (phase !== 'ready' && phase !== 'recording') return;
    let raf = 0;
    const tick = () => {
      const s = sessionRef.current;
      if (s) setLevel(s.readLevel());
      if (phaseRef.current === 'recording') {
        const sec = (performance.now() - startedAtRef.current) / 1000;
        setElapsed(sec);
        if (sec >= MAX_RECORDING_SEC) {
          void finish();
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const begin = async () => {
    const s = sessionRef.current;
    if (!s || phase !== 'ready') return;
    startTimeRef.current = playheadTime;
    try {
      await s.start();
    } catch {
      setError('Recording could not start. Please try again.');
      setPhase('error');
      return;
    }
    startedAtRef.current = performance.now();
    setElapsed(0);
    setPhase('recording');
    if (playAlong) onBeginPlayback();
  };

  const finish = async () => {
    const s = sessionRef.current;
    if (!s || phaseRef.current !== 'recording') return;
    phaseRef.current = 'saving';
    setPhase('saving');
    onStopPlayback();
    try {
      const blob = await s.stop();
      sessionRef.current = null;
      const { file, duration } = await recordingToWavFile(blob, clipName);
      if (duration < 0.3) {
        setError('That recording was too short. Hold on a little longer before stopping.');
        setPhase('error');
        return;
      }
      await onSave(file, startTimeRef.current);
      onClose();
    } catch {
      setError('The recording could not be saved. Please try again.');
      setPhase('error');
    }
  };

  const cancel = () => {
    if (phaseRef.current === 'recording') onStopPlayback();
    onClose();
  };

  const bars = 24;
  const lit = Math.round(level * bars);

  return (
    <motion.div
      role="dialog"
      aria-modal="false"
      aria-labelledby="voice-recorder-title"
      initial={{ y: 40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 40, opacity: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="fixed z-50 inset-x-0 bottom-0 rounded-t-[24px] lg:inset-auto lg:left-1/2 lg:bottom-6 lg:-translate-x-1/2 lg:w-[420px] lg:rounded-[24px] bg-[#0f0b1a] border border-white/10 text-[#f4f1ff] shadow-[0_-20px_60px_rgba(0,0,0,0.5)] px-4 pt-3 pb-[calc(1rem+var(--app-safe-bottom))]"
      data-testid="voice-recorder"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="voice-recorder-title" className="font-display text-lg font-bold text-white">
            Record voice
          </h2>
          <p className="text-[11.5px] text-[#8f86ad] truncate">
            Goes on A3 Voice at {formatRecordTime(phase === 'recording' || phase === 'saving' ? startTimeRef.current : playheadTime)}
            {' · '}
            {clipName}
          </p>
        </div>
        <button
          type="button"
          onClick={cancel}
          disabled={phase === 'saving'}
          aria-label={phase === 'recording' ? 'Cancel recording and discard it' : 'Close voice recorder'}
          className="w-10 h-10 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center disabled:opacity-40"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {phase === 'error' ? (
        <div className="mt-4 rounded-xl bg-rose-500/10 border border-rose-400/30 p-3 text-[12.5px] text-rose-100" role="alert">
          {error}
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-end justify-center gap-[3px] h-10" aria-hidden="true">
            {Array.from({ length: bars }, (_, i) => (
              <span
                key={i}
                className={`w-[7px] rounded-sm transition-colors ${
                  i < lit ? (i >= bars - 3 ? 'bg-rose-400' : i >= bars - 7 ? 'bg-amber-300' : 'bg-violet-400') : 'bg-white/10'
                }`}
                style={{ height: `${30 + (i / bars) * 70}%` }}
              />
            ))}
          </div>
          <p className="sr-only" aria-live="polite">
            {phase === 'opening' ? 'Opening microphone' : phase === 'recording' ? 'Recording' : phase === 'saving' ? 'Saving recording' : 'Microphone ready'}
          </p>

          <div className="mt-3 text-center font-mono-tabular text-2xl font-semibold text-white" aria-label="Recording time">
            {formatRecordTime(elapsed)}
          </div>

          <div className="mt-3 flex items-center justify-center">
            {phase === 'recording' ? (
              <button
                type="button"
                onClick={() => void finish()}
                aria-label="Stop and add recording"
                className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-400 flex items-center justify-center shadow-[0_0_0_6px_rgba(244,63,94,0.25)]"
              >
                <Square className="w-6 h-6 text-white fill-white" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void begin()}
                disabled={phase !== 'ready'}
                aria-label="Start recording"
                className="w-16 h-16 rounded-full bg-violet-600 hover:bg-violet-500 flex items-center justify-center disabled:opacity-40"
              >
                <Mic className="w-7 h-7 text-white" />
              </button>
            )}
          </div>
          <p className="mt-2 text-center text-[11.5px] text-[#8f86ad]">
            {phase === 'opening'
              ? 'Allow the microphone when asked…'
              : phase === 'saving'
                ? 'Saving…'
                : phase === 'recording'
                  ? 'Tap the square to stop and add it'
                  : 'Tap to start recording'}
          </p>

          <label className={`mt-3 flex items-center justify-between gap-3 rounded-xl bg-[#141022] border border-white/8 px-3 py-2 ${phase === 'recording' || phase === 'saving' ? 'opacity-50' : ''}`}>
            <span className="text-[12px] text-[#d8d0f2]">Play video while recording</span>
            <input
              type="checkbox"
              checked={playAlong}
              disabled={phase === 'recording' || phase === 'saving'}
              onChange={(e) => setPlayAlong(e.target.checked)}
              className="w-5 h-5 accent-violet-500"
            />
          </label>
          {playAlong && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[#8f86ad]">
              <Headphones className="w-3.5 h-3.5 shrink-0" />
              Use headphones so the video's sound isn't recorded too.
            </p>
          )}
        </>
      )}
    </motion.div>
  );
}
