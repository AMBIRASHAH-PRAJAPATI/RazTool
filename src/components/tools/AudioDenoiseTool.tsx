import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { SliderField } from '@/components/ui/slider';
import { HelpTooltip } from '@/components/ui/tooltip';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

type DenoisePresetId = 'speech' | 'gentle' | 'strong' | 'custom';

const PRESETS: Record<
  DenoisePresetId,
  { label: string; hint: string; noiseFloorDb: number; highpassHz: number; lowpassHz: number }
> = {
  speech: {
    label: 'Podcast / Voice',
    hint: 'Removes rumble (<90 Hz) & room hiss',
    noiseFloorDb: -22,
    highpassHz: 90,
    lowpassHz: 12000,
  },
  gentle: {
    label: 'Gentle Hum',
    hint: 'Light hiss cleanup keeping crisp highs',
    noiseFloorDb: -16,
    highpassHz: 75,
    lowpassHz: 0,
  },
  strong: {
    label: 'Strong Fan / AC',
    hint: 'Aggressive reduction for noisy rooms',
    noiseFloorDb: -28,
    highpassHz: 120,
    lowpassHz: 10000,
  },
  custom: {
    label: 'Custom',
    hint: 'Dial exact noise floor & cutoffs',
    noiseFloorDb: -22,
    highpassHz: 90,
    lowpassHz: 12000,
  },
};

const AudioDenoiseTool = () => {
  const [preset, setPreset] = useState<DenoisePresetId>('speech');
  const [noiseFloorDb, setNoiseFloorDb] = useState(-22);
  const [highpassHz, setHighpassHz] = useState(90);
  const [lowpassHz, setLowpassHz] = useState(12000);

  const selectPreset = (id: DenoisePresetId) => {
    setPreset(id);
    if (id !== 'custom') {
      setNoiseFloorDb(PRESETS[id].noiseFloorDb);
      setHighpassHz(PRESETS[id].highpassHz);
      setLowpassHz(PRESETS[id].lowpassHz);
    }
  };

  const buildFilterChain = () => {
    const chain: string[] = [];
    if (highpassHz > 0) chain.push(`highpass=f=${highpassHz}`);
    const nr = Math.max(0.01, Math.min(97, Math.abs(noiseFloorDb)));
    const nf = Math.min(-20, Math.max(-80, noiseFloorDb - 10));
    chain.push(`afftdn=nr=${nr}:nf=${nf}:tn=1`);
    if (lowpassHz > 0) chain.push(`lowpass=f=${lowpassHz}`);
    return chain.join(',');
  };

  return (
    <SingleAudioFilterWorkspace
      actionLabel="Clean Audio"
      actionIcon={<Sparkles className="size-4" />}
      outputSuffix="denoised"
      settingsKey={`${preset}:${noiseFloorDb}:${highpassHz}:${lowpassHz}`}
      customizeModifiedCount={preset !== 'speech' ? 1 : 0}
      buildFFmpegArgs={({ inputName }) => ['-i', inputName, '-vn', '-af', buildFilterChain()]}
      renderCustomize={({ processing }) => (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-foreground block">Noise reduction preset</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(['speech', 'gentle', 'strong', 'custom'] as DenoisePresetId[]).map((id) => {
                const active = preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={processing}
                    aria-pressed={active}
                    onClick={() => selectPreset(id)}
                    className={`min-h-[48px] text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-foreground hover:border-border-strong'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{PRESETS[id].label}</span>
                    <span className="block text-[11px] text-muted-foreground mt-0.5">
                      {PRESETS[id].hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-border-subtle">
            <SliderField
              label={
                <span className="inline-flex items-center gap-1">
                  Noise reduction
                  <HelpTooltip
                    label="About noise reduction"
                    text="Controls how strongly steady background noise is reduced. High settings remove more noise but can make voices sound slightly hollow."
                  />
                </span>
              }
              value={Math.abs(noiseFloorDb)}
              min={10}
              max={35}
              unit=" dB"
              disabled={processing}
              onValueChange={(val) => {
                setPreset('custom');
                setNoiseFloorDb(-val);
              }}
            />

            <SliderField
              label={
                <span className="inline-flex items-center gap-1">
                  Low rumble cut
                  <HelpTooltip
                    label="About low rumble cut"
                    text="Trims deep bass rumble from wind, traffic, mic bumps, and air conditioning below this frequency."
                  />
                </span>
              }
              value={highpassHz}
              min={0}
              max={200}
              step={10}
              unit=" Hz"
              disabled={processing}
              onValueChange={(val) => {
                setPreset('custom');
                setHighpassHz(val);
              }}
            />

            <SliderField
              label={
                <span className="inline-flex items-center gap-1">
                  High hiss roll-off
                  <HelpTooltip
                    label="About high hiss roll-off"
                    text="Softens sharp high-pitched hiss above this limit. Set to Off if you want full vocal brightness."
                  />
                </span>
              }
              value={lowpassHz}
              min={0}
              max={16000}
              step={1000}
              disabled={processing}
              formatValue={(val) => (val > 0 ? `${(val / 1000).toFixed(1)} kHz` : 'Off')}
              onValueChange={(val) => {
                setPreset('custom');
                setLowpassHz(val);
              }}
            />
          </div>
        </div>
      )}
      renderControls={() => (
        <p className="font-mono text-xs text-muted-foreground tabular-nums">
          Preset: <strong className="text-foreground">{PRESETS[preset].label}</strong> · {Math.abs(noiseFloorDb)} dB reduction · {highpassHz} Hz cut
          {lowpassHz > 0 ? ` · ${(lowpassHz / 1000).toFixed(1)} kHz roll-off` : ' · Roll-off off'}
        </p>
      )}
    />
  );
};

export default AudioDenoiseTool;
