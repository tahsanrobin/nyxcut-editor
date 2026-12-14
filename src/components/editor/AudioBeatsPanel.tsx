import { Activity, Loader2 } from 'lucide-react';
import type { AudioBeatAnalysis, AudioClip } from '../../types/editor';
import { clipBeatSourceTimes, clipBpm } from '../../services/beatMarkers';
import { shiftBeatsHalf } from '../../services/beatDetection';

interface AudioBeatsPanelProps {
  clip: AudioClip;
  /** True while this clip is being analysed. */
  detecting: boolean;
  onDetect: () => void;
  onToggleShow: (show: boolean) => void;
  /** Replace the detected beats (used by "Shift beats ½ beat"). */
  onChangeAnalysis: (analysis: AudioBeatAnalysis) => void;
}

/** Beats card in the audio clip inspector: find beats, show them on the timeline, snap to them. */
export default function AudioBeatsPanel({ clip, detecting, onDetect, onToggleShow, onChangeAnalysis }: AudioBeatsPanelProps) {
  if (clip.sourceType === 'builtin' && clip.builtinTrackId?.startsWith('sfx_')) return null;
  const isFile = clip.sourceType === 'file';
  const bpm = clipBpm(clip);
  const analysed = !!clip.beatAnalysis;
  const noBeat = isFile && analysed && (clip.beatAnalysis?.times.length ?? 0) === 0;
  const count = bpm ? clipBeatSourceTimes(clip).length : 0;

  return (
    <div className="space-y-2 rounded-xl bg-[#110c1f] border border-white/8 p-2.5" data-testid="audio-beats-panel">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#d8d0f2] flex items-center gap-1.5">
          <Activity className="w-3.5 h-3.5 text-amber-300" />
          Beats
        </span>
        {bpm !== null && (
          <span className="font-mono-tabular text-[11px] text-amber-200" aria-label="Tempo and beat count">
            {bpm.toFixed(bpm % 1 === 0 ? 0 : 1)} BPM · {count} beats
          </span>
        )}
      </div>

      {isFile && (!analysed || detecting) && (
        <button
          type="button"
          onClick={onDetect}
          disabled={detecting || !clip.srcUrl}
          className="w-full min-h-[36px] rounded-xl bg-amber-400/15 border border-amber-300/40 text-[11.5px] font-semibold text-amber-100 hover:bg-amber-400/25 disabled:opacity-60 flex items-center justify-center gap-1.5"
        >
          {detecting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Finding beats…
            </>
          ) : (
            'Find beats'
          )}
        </button>
      )}

      {noBeat && !detecting && (
        <p className="text-[11px] text-[#9d94ba]" role="status">
          No steady beat found in this clip (for example speech or ambient sound).
        </p>
      )}

      {bpm !== null && !detecting && (
        <button
          type="button"
          onClick={() => onToggleShow(!clip.showBeats)}
          aria-pressed={Boolean(clip.showBeats)}
          className={`w-full min-h-[36px] px-3 rounded-xl border text-[11px] font-semibold flex items-center justify-between transition-colors ${
            clip.showBeats
              ? 'bg-amber-400/20 border-amber-300 text-amber-50'
              : 'bg-[#08070d] border-white/10 text-[#9d94ba] hover:text-white'
          }`}
        >
          <span>Show beats on timeline</span>
          <span className="font-mono-tabular text-[10px]">{clip.showBeats ? 'ON' : 'OFF'}</span>
        </button>
      )}

      {isFile && analysed && !detecting && (
        <div className="flex items-center justify-between gap-2">
          {!noBeat && clip.beatAnalysis && (
            <button
              type="button"
              onClick={() =>
                onChangeAnalysis({ ...clip.beatAnalysis!, times: shiftBeatsHalf(clip.beatAnalysis!.times) })
              }
              title="Use this if the dots sit between the beats you hear"
              className="min-h-[30px] px-2.5 rounded-lg bg-[#08070d] border border-white/10 text-[10.5px] font-semibold text-[#d8d0f2] hover:text-white"
            >
              Shift beats ½ beat
            </button>
          )}
          <button
            type="button"
            onClick={onDetect}
            disabled={!clip.srcUrl}
            className="text-[10.5px] font-semibold text-[#9d94ba] hover:text-white underline underline-offset-2 disabled:opacity-50"
          >
            Find beats again
          </button>
        </div>
      )}

      <p className="text-[10px] text-[#7d7499]">
        With Snap on, clips, cuts and the playhead snap to shown beats and to markers.
      </p>
    </div>
  );
}
