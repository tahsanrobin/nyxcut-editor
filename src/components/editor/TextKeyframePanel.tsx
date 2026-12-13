import React from 'react';
import { ChevronLeft, ChevronRight, Diamond, Minus, Plus, Trash2 } from 'lucide-react';
import type { KeyframeEasing, TextOverlay } from '../../types/editor';
import {
  TEXT_KEYFRAME_RANGES,
  neighbourTextKeyframes,
  removeTextKeyframe,
  setTextKeyframeEasing,
  sortedTextKeyframes,
  textKeyframeAt,
  textKeyframeValuesAt,
  textLocalTime,
  upsertTextKeyframe,
  type TextKeyframeValues,
} from '../../services/textKeyframes';

interface TextKeyframePanelProps {
  text: TextOverlay;
  currentTime: number;
  onSeek: (time: number) => void;
  onUpdate: (patch: Partial<TextOverlay>) => void;
}

const EASING_OPTIONS: Array<{ value: KeyframeEasing; label: string }> = [
  { value: 'linear', label: 'Linear' },
  { value: 'ease_in', label: 'Ease in' },
  { value: 'ease_out', label: 'Ease out' },
  { value: 'ease_in_out', label: 'Smooth' },
];

const FIELDS: Array<{ key: keyof TextKeyframeValues; label: string; unit: string; step: number }> = [
  { key: 'positionX', label: 'Left / right', unit: '%', step: 1 },
  { key: 'positionY', label: 'Up / down', unit: '%', step: 1 },
  { key: 'scale', label: 'Size', unit: '%', step: 5 },
  { key: 'rotation', label: 'Rotation', unit: '°', step: 5 },
  { key: 'opacity', label: 'Opacity', unit: '%', step: 5 },
];

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();

/**
 * Keyframes for a text: its position, size, rotation and opacity can change over its length.
 * Moving any slider sets a keyframe at the playhead. Preview and export draw from the same values.
 */
const TextKeyframePanel: React.FC<TextKeyframePanelProps> = ({ text, currentTime, onSeek, onUpdate }) => {
  const rawLocal = currentTime - text.startTime;
  const local = textLocalTime(text, currentTime);
  const inRange = local !== null;
  const keyframes = sortedTextKeyframes(text);
  const atPlayhead = local !== null ? textKeyframeAt(text, local) : undefined;
  const now = textKeyframeValuesAt(text, local !== null ? local : Math.max(0, Math.min(text.duration, rawLocal)));
  const { previous, next } = neighbourTextKeyframes(text, rawLocal);

  const setValue = (key: keyof TextKeyframeValues, value: number) => {
    if (local === null) return;
    onUpdate({ keyframes: upsertTextKeyframe(text, local, { ...now, [key]: value }) });
  };

  const toggleAtPlayhead = () => {
    if (local === null) return;
    if (atPlayhead) onUpdate({ keyframes: removeTextKeyframe(text, atPlayhead.id) });
    else onUpdate({ keyframes: upsertTextKeyframe(text, local, now) });
  };

  const navButton =
    'w-10 h-10 rounded-lg flex items-center justify-center border border-white/10 bg-white/[0.04] text-violet-200 disabled:text-[#4f4868] disabled:bg-transparent';

  return (
    <div className="rounded-xl bg-[#0d0a16] border border-white/10 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-white inline-flex items-center gap-1.5">
          <Diamond className="w-3.5 h-3.5 text-violet-300" />
          Keyframes
        </span>
        <span className="text-[11px] font-mono-tabular text-[#9d94ba]">{keyframes.length}</span>
      </div>

      {/* Previous · add/remove at playhead · next */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={navButton}
          disabled={!previous}
          onClick={() => previous && onSeek(text.startTime + previous.time)}
          aria-label="Go to previous keyframe"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          disabled={!inRange}
          onClick={toggleAtPlayhead}
          aria-pressed={!!atPlayhead}
          className={`flex-1 min-h-[40px] rounded-lg inline-flex items-center justify-center gap-2 text-[12px] font-semibold disabled:bg-white/[0.06] disabled:text-[#7d7499] ${
            atPlayhead
              ? 'bg-violet-500/20 border border-violet-400 text-violet-100'
              : 'bg-violet-600 hover:bg-violet-500 text-white'
          }`}
        >
          <Diamond className={`w-4 h-4 ${atPlayhead ? 'fill-violet-300 text-violet-300' : ''}`} />
          {atPlayhead ? 'Remove keyframe here' : 'Add keyframe here'}
        </button>
        <button
          type="button"
          className={navButton}
          disabled={!next}
          onClick={() => next && onSeek(text.startTime + next.time)}
          aria-label="Go to next keyframe"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      <p className="text-[10.5px] text-[#8f86ad] leading-snug">
        {!inRange
          ? `Move the playhead inside this text (${text.startTime.toFixed(1)}s – ${(text.startTime + text.duration).toFixed(1)}s) to add keyframes.`
          : keyframes.length > 0
            ? 'Moving a slider sets a keyframe at the playhead. The text moves smoothly between keyframes.'
            : 'Add two or more keyframes with different values to make the text move, grow, turn or fade.'}
      </p>

      <div className="space-y-2.5">
        {FIELDS.map((f) => {
          const r = TEXT_KEYFRAME_RANGES[f.key];
          const value = now[f.key];
          return (
            <div key={f.key} className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-[#b5add1]">{f.label}</span>
                <span className="font-mono-tabular text-violet-300">
                  {fmt(value)}
                  {f.unit}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!inRange || value <= r.min}
                  onClick={() => setValue(f.key, Math.max(r.min, Math.round(value) - f.step))}
                  aria-label={`Lower ${f.label}`}
                  className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center border border-white/10 text-[#c7bfe3] disabled:text-[#4f4868]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  type="range"
                  min={r.min}
                  max={r.max}
                  step={1}
                  value={Math.round(value)}
                  disabled={!inRange}
                  aria-label={f.label}
                  onChange={(e) => setValue(f.key, Number(e.target.value))}
                  className="w-full neon-range disabled:opacity-40"
                />
                <button
                  type="button"
                  disabled={!inRange || value >= r.max}
                  onClick={() => setValue(f.key, Math.min(r.max, Math.round(value) + f.step))}
                  aria-label={`Raise ${f.label}`}
                  className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center border border-white/10 text-[#c7bfe3] disabled:text-[#4f4868]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {keyframes.length > 0 && (
        <>
          <ul className="space-y-1.5">
            {keyframes.map((k, i) => {
              const current = atPlayhead?.id === k.id;
              return (
                <li
                  key={k.id}
                  className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 border ${
                    current ? 'border-violet-400 bg-violet-500/15' : 'border-white/[0.06] bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSeek(text.startTime + k.time)}
                    aria-label={`Go to keyframe at ${k.time.toFixed(2)} seconds`}
                    className="min-h-[32px] px-1.5 rounded-md text-[11px] font-mono-tabular text-violet-200 hover:bg-white/[0.08]"
                  >
                    {k.time.toFixed(2)}s
                  </button>
                  <span className="flex-1 min-w-0 text-[10.5px] font-mono-tabular text-[#c7bfe3] truncate">
                    {fmt(k.positionX)},{fmt(k.positionY)} · {fmt(k.scale)}% · {fmt(k.rotation)}° · {fmt(k.opacity)}%
                  </span>
                  {i > 0 && (
                    <select
                      aria-label={`Curve into keyframe at ${k.time.toFixed(2)} seconds`}
                      value={k.easing ?? 'ease_out'}
                      onChange={(e) => onUpdate({ keyframes: setTextKeyframeEasing(text, k.id, e.target.value as KeyframeEasing) })}
                      className="min-h-[30px] rounded-md bg-[#161126] border border-white/10 text-[10.5px] text-white px-1"
                    >
                      {EASING_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => onUpdate({ keyframes: removeTextKeyframe(text, k.id) })}
                    aria-label={`Delete keyframe at ${k.time.toFixed(2)} seconds`}
                    className="w-8 h-8 shrink-0 rounded-md flex items-center justify-center text-[#9d94ba] hover:text-rose-300 hover:bg-white/[0.06]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => onUpdate({ keyframes: [] })}
            className="text-[11px] font-semibold text-rose-300 hover:text-rose-200"
          >
            Remove all keyframes
          </button>
        </>
      )}
    </div>
  );
};

export default TextKeyframePanel;
