import { useState } from 'react';
import { AudioWaveform } from 'lucide-react';
import { HelpTooltip } from '@/components/ui/tooltip';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';
import { EstimatePanel } from './ToolWorkspaceShell';

interface LoudnessPreset {
  id: string;
  label: string;
  hint: string;
  targetLufs: number;
}

const LOUDNESS_PRESETS: LoudnessPreset[] = [
  { id: 'streaming', label: '-14 LUFS · Streaming', hint: 'Streaming platforms & web audio', targetLufs: -14 },
  { id: 'podcast', label: '-16 LUFS · Podcasts', hint: 'Apple Podcasts & spoken word', targetLufs: -16 },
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
      actionLabel={`Normalize to ${activePreset.targetLufs} LUFS`}
      actionIcon={<AudioWaveform className="w-4 h-4 mr-1.5" />}
      outputSuffix={`norm_${Math.abs(activePreset.targetLufs)}lufs`}
      settingsKey={`${activePreset.targetLufs}:${truePeak}`}
      buildFFmpegArgs={({ inputName }) => [
        '-i',
        inputName,
        '-vn',
        '-af',
        `loudnorm=I=${activePreset.targetLufs}:TP=${truePeak}:LRA=11`,
        '-ar',
        '44100',
      ]}
      renderControls={({ meta, processing }) => {
        const peakAmp = meta.peaks.length > 0 ? Math.max(...meta.peaks) : 0;
        const estPeakDb = peakAmp > 0.0001 ? `${(20 * Math.log10(peakAmp)).toFixed(1)} dB` : '< -60 dB';

        return (
          <div className="space-y-3 p-4 rounded-md bg-background border border-border">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">
                  Target loudness preset
                </span>
                <HelpTooltip
                  label="What loudness presets mean"
                  text="Matches standard LUFS volume targets used by streaming apps and podcast players. -14 is great for YouTube and music; -16 works well for podcasts."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {LOUDNESS_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={presetId === preset.id}
                    disabled={processing}
                    onClick={() => setPresetId(preset.id)}
                    className={`min-h-[48px] px-3 py-2 text-left rounded border transition-colors ${
                      presetId === preset.id
                        ? 'bg-primary text-primary-foreground border-foreground/20'
                        : 'bg-card text-foreground border-border hover:border-foreground/40'
                    }`}
                  >
                    <div className="text-xs font-mono font-semibold">{preset.label}</div>
                    <div
                      className={`text-[11px] ${
                        presetId === preset.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                      }`}
                    >
                      {preset.hint}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">
                  True-peak ceiling
                </span>
                <HelpTooltip
                  label="About true-peak ceiling"
                  text="Keeps the loudest peaks safely below zero so audio does not crackle or clip after exporting."
                />
              </div>
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-card p-1">
                {TRUE_PEAK_CEILINGS.map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    aria-pressed={truePeak === tp}
                    disabled={processing}
                    onClick={() => setTruePeak(tp)}
                    className={`min-h-[38px] px-3 text-xs font-mono rounded-sm transition-colors ${
                      truePeak === tp
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tp.toFixed(1)} dBTP
                  </button>
                ))}
              </div>
            </div>

            <EstimatePanel
              items={[
                { label: 'Target loudness', value: `${activePreset.targetLufs} LUFS` },
                { label: 'Peak ceiling', value: `${truePeak.toFixed(1)} dBTP` },
                { label: 'Detected peak', value: estPeakDb },
                { label: 'Sample rate', value: '44.1 kHz' },
              ]}
            />
          </div>
        );
      }}
    />
  );
};

export default AudioNormalizerTool;
