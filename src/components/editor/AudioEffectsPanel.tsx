import type { AudioClipEffects } from '../../types/editor';
import {
  AUDIO_FX_PRESETS,
  DEFAULT_AUDIO_FX,
  EQ_DB_RANGE,
  HIGH_CUT_MIN_HZ,
  HIGH_CUT_OFF_HZ,
  LOW_CUT_MAX_HZ,
  LOW_CUT_OFF_HZ,
  hasAudibleFx,
  matchAudioFxPreset,
  normalizeAudioFx,
} from '../../services/audioEffects';

interface AudioEffectsPanelProps {
  fx: AudioClipEffects | undefined;
  /** undefined = remove all effects. */
  onChange: (fx: AudioClipEffects | undefined) => void;
}

/** Slider position 0..1000 ↔ frequency on a log scale, so low frequencies get room. */
const logToSlider = (hz: number, lo: number, hi: number) =>
  Math.round((Math.log(hz / lo) / Math.log(hi / lo)) * 1000);
const sliderToLog = (v: number, lo: number, hi: number) => lo * Math.pow(hi / lo, v / 1000);

const formatHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)} kHz` : `${Math.round(hz)} Hz`);
const formatDb = (db: number) => `${db > 0 ? '+' : ''}${db.toFixed(0)} dB`;

interface RowProps {
  label: string;
  value: string;
  min: number;
  max: number;
  step?: number;
  current: number;
  onInput: (v: number) => void;
  ariaLabel: string;
  disabled?: boolean;
}

function SliderRow({ label, value, min, max, step = 1, current, onInput, ariaLabel, disabled }: RowProps) {
  return (
    <div className={`space-y-1 ${disabled ? 'opacity-40' : ''}`}>
      <div className="flex justify-between text-[11px]">
        <span className="text-[#b5add1]">{label}</span>
        <span className="font-mono-tabular text-violet-300">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        aria-label={ariaLabel}
        disabled={disabled}
        onChange={(e) => onInput(Number(e.target.value))}
        className="w-full neon-range"
      />
    </div>
  );
}

export default function AudioEffectsPanel({ fx, onChange }: AudioEffectsPanelProps) {
  const active = hasAudibleFx(fx);
  const n = normalizeAudioFx(fx ?? DEFAULT_AUDIO_FX);
  const presetId = matchAudioFxPreset(fx);

  const set = (patch: Partial<AudioClipEffects>) => {
    const next = normalizeAudioFx({ ...n, ...patch });
    onChange(hasAudibleFx(next) ? next : undefined);
  };

  return (
    <div className="space-y-2.5 rounded-xl bg-[#110c1f] border border-white/8 p-2.5" data-testid="audio-effects-panel">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#d8d0f2]">Sound effects</span>
        {active && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="min-h-[26px] px-2 rounded-lg bg-[#08070d] border border-white/10 text-[10px] font-semibold text-[#9d94ba] hover:text-white"
          >
            Reset
          </button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Sound effect presets">
        {AUDIO_FX_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.hint}
            aria-pressed={presetId === p.id}
            onClick={() => onChange(p.fx ? { ...p.fx } : undefined)}
            className={`min-h-[34px] px-1 rounded-lg text-[10px] font-semibold leading-tight ${
              presetId === p.id
                ? 'bg-violet-600 text-white'
                : 'bg-[#08070d] text-[#9d94ba] hover:text-white border border-white/8'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#7d7499] pt-1">Equalizer</div>
      <div className="grid grid-cols-3 gap-2">
        <SliderRow label="Low" value={formatDb(n.eqLow)} min={-EQ_DB_RANGE} max={EQ_DB_RANGE} current={n.eqLow} onInput={(v) => set({ eqLow: v })} ariaLabel="Bass (low EQ)" />
        <SliderRow label="Mid" value={formatDb(n.eqMid)} min={-EQ_DB_RANGE} max={EQ_DB_RANGE} current={n.eqMid} onInput={(v) => set({ eqMid: v })} ariaLabel="Mids (mid EQ)" />
        <SliderRow label="High" value={formatDb(n.eqHigh)} min={-EQ_DB_RANGE} max={EQ_DB_RANGE} current={n.eqHigh} onInput={(v) => set({ eqHigh: v })} ariaLabel="Treble (high EQ)" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <SliderRow
          label="Low cut"
          value={n.lowCut <= LOW_CUT_OFF_HZ + 0.5 ? 'Off' : formatHz(n.lowCut)}
          min={0}
          max={1000}
          current={logToSlider(n.lowCut, LOW_CUT_OFF_HZ, LOW_CUT_MAX_HZ)}
          onInput={(v) => set({ lowCut: v <= 5 ? LOW_CUT_OFF_HZ : Math.round(sliderToLog(v, LOW_CUT_OFF_HZ, LOW_CUT_MAX_HZ)) })}
          ariaLabel="Low cut (removes rumble)"
        />
        <SliderRow
          label="High cut"
          value={n.highCut >= HIGH_CUT_OFF_HZ - 0.5 ? 'Off' : formatHz(n.highCut)}
          min={0}
          max={1000}
          current={logToSlider(n.highCut, HIGH_CUT_MIN_HZ, HIGH_CUT_OFF_HZ)}
          onInput={(v) => set({ highCut: v >= 995 ? HIGH_CUT_OFF_HZ : Math.round(sliderToLog(v, HIGH_CUT_MIN_HZ, HIGH_CUT_OFF_HZ) / 10) * 10 })}
          ariaLabel="High cut (removes hiss)"
        />
      </div>

      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#7d7499] pt-1">Voice &amp; space</div>
      <SliderRow label="Voice clarity" value={n.clarity <= 0.5 ? 'Off' : `${Math.round(n.clarity)}`} min={0} max={100} current={n.clarity} onInput={(v) => set({ clarity: v })} ariaLabel="Voice clarity (evens out loud and quiet parts)" />
      <div className="grid grid-cols-2 gap-2">
        <SliderRow label="Reverb" value={n.reverb <= 0.5 ? 'Off' : `${Math.round(n.reverb)}`} min={0} max={100} current={n.reverb} onInput={(v) => set({ reverb: v })} ariaLabel="Reverb amount" />
        <SliderRow
          label="Room size"
          value={n.reverbSize < 34 ? 'Small' : n.reverbSize < 67 ? 'Medium' : 'Large'}
          min={0}
          max={100}
          current={n.reverbSize}
          onInput={(v) => set({ reverbSize: v })}
          ariaLabel="Reverb room size"
          disabled={n.reverb <= 0.5}
        />
      </div>
      {!active && <p className="text-[10px] text-[#7d7499]">Pick a preset or move a slider. Effects play live and are kept in the export.</p>}
    </div>
  );
}
