import { useState } from 'react';
import { AudioWaveform } from 'lucide-react';
import { SegmentedControl } from '@/components/ui/segmented';
import { HelpTooltip } from '@/components/ui/tooltip';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

interface LoudnessPreset {
  id: string;
  label: string;
  hint: string;
  targetLufs: number;
}

const LOUDNESS_PRESETS: LoudnessPreset[] = [
  { id: 'streaming', label: '-14 LUFS · Streaming', hint: 'Streaming & web audio', targetLufs: -14 },
  { id: 'podcast', label: '-16 LUFS · Podcasts', hint: 'Spoken word & podcasts', targetLufs: -16 },
  { id: 'balanced', label: '-18 LUFS · Balanced', hint: 'Voiceovers & headroom', targetLufs: -18 },
  { id: 'broadcast', label: '-23 LUFS · Broadcast', hint: 'EBU R128 standard', targetLufs: -23 },
];

const TRUE_PEAK_CEILINGS = [-1.0, -1.5, -2.0] as const;

const AudioNormalizerTool = () => {
  const [presetId, setPresetId] = useState('streaming');
  const [truePeak, setTruePeak] = useState<number>(-1.5);

  const activePreset =
    LOUDNESS_PRESETS.find((p) => p.id === presetId) ?? LOUDNESS_PRESETS[0];

  return (
    <SingleAudioFilterWorkspace
      actionLabel={`Normalize (${activePreset.targetLufs} LUFS)`}
      actionIcon={<AudioWaveform className="size-4" />}
      outputSuffix={`norm_${Math.abs(activePreset.targetLufs)}lufs`}
      settingsKey={`${activePreset.targetLufs}:${truePeak}`}
      customizeModifiedCount={(presetId !== 'streaming' ? 1 : 0) + (truePeak !== -1.5 ? 1 : 0)}
      buildFFmpegArgs={({ inputName }) => [
        '-i',
        inputName,
        '-vn',
        '-af',
        `loudnorm=I=${activePreset.targetLufs}:TP=${truePeak}:LRA=11`,
        '-ar',
        '44100',
      ]}
      renderCustomize={({ processing }) => (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              Target loudness
              <HelpTooltip
                label="What loudness presets mean"
                text="Matches standard LUFS volume targets used by streaming apps and podcast players. -14 is great for music; -16 works well for podcasts."
              />
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {LOUDNESS_PRESETS.map((preset) => {
                const active = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    disabled={processing}
                    onClick={() => setPresetId(preset.id)}
                    className={`min-h-[48px] px-3 py-2 text-left rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-foreground hover:border-border-strong'
                    }`}
                  >
                    <div className="text-xs font-mono font-semibold">{preset.label}</div>
                    <div className="text-[11px] text-muted-foreground">{preset.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              True-peak ceiling
              <HelpTooltip
                label="About true-peak ceiling"
                text="Keeps the loudest peaks safely below zero so audio does not crackle or clip after exporting."
              />
            </span>
            <SegmentedControl
              value={String(truePeak)}
              ariaLabel="True-peak ceiling"
              size="sm"
              onValueChange={(v) => setTruePeak(Number(v))}
              options={TRUE_PEAK_CEILINGS.map((tp) => ({
                value: String(tp),
                label: `${tp.toFixed(1)} dBTP`,
                disabled: processing,
              }))}
            />
          </div>
        </div>
      )}
      renderControls={({ meta }) => {
        const peakAmp = meta.peaks.length > 0 ? Math.max(...meta.peaks) : 0;
        const estPeakDb = peakAmp > 0.0001 ? `${(20 * Math.log10(peakAmp)).toFixed(1)} dB` : '< -60 dB';
        return (
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            Target: <strong className="text-foreground">{activePreset.label}</strong> · Ceiling: <strong className="text-foreground">{truePeak.toFixed(1)} dBTP</strong> · Peak: <strong className="text-foreground">{estPeakDb}</strong>
          </p>
        );
      }}
    />
  );
};

export default AudioNormalizerTool;
