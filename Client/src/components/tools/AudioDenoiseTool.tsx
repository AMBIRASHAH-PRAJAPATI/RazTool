import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { HelpTooltip } from '@/components/ui/tooltip';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

type DenoisePresetId = 'speech' | 'gentle' | 'strong' | 'custom';

const PRESETS: Record<
  DenoisePresetId,
  { label: string; hint: string; noiseFloorDb: number; highpassHz: number; lowpassHz: number }
> = {
  speech: {
    label: 'Podcast / Voice Clean',
    hint: 'Removes rumble (<90 Hz) & room hiss',
    noiseFloorDb: -22,
    highpassHz: 90,
    lowpassHz: 12000,
  },
  gentle: {
    label: 'Gentle Hum Filter',
    hint: 'Light hiss cleanup preserving crisp highs',
    noiseFloorDb: -16,
    highpassHz: 75,
    lowpassHz: 0,
  },
  strong: {
    label: 'Strong Fan / AC Clean',
    hint: 'Aggressive background reduction for noisy rooms',
    noiseFloorDb: -28,
    highpassHz: 120,
    lowpassHz: 10000,
  },
  custom: {
    label: 'Custom Sliders',
    hint: 'Dial exact noise floor & low-rumble cut',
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
      actionLabel="Clean Audio & Export"
      actionIcon={<Sparkles className="w-4 h-4 mr-1.5" />}
      outputSuffix="denoised"
      settingsKey={`${preset}:${noiseFloorDb}:${highpassHz}:${lowpassHz}`}
      buildFFmpegArgs={({ inputName }) => ['-i', inputName, '-vn', '-af', buildFilterChain()]}
      renderControls={({ processing }) => (
        <div className="space-y-4 p-4 rounded-md bg-background border border-border">
          <div className="space-y-1.5">
            <span className="text-xs font-mono text-muted-foreground block">Noise reduction preset</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(['speech', 'gentle', 'strong', 'custom'] as DenoisePresetId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={processing}
                  aria-pressed={preset === id}
                  onClick={() => selectPreset(id)}
                  className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                    preset === id
                      ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  <span className="block font-semibold text-foreground">{PRESETS[id].label}</span>
                  <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                    {PRESETS[id].hint}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="space-y-1">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <span>Noise reduction</span>
                  <HelpTooltip
                    label="About noise reduction"
                    text="Controls how strongly steady background noise is reduced. High settings remove more noise but can make voices sound slightly hollow."
                  />
                </span>
                <span className="font-semibold">{Math.abs(noiseFloorDb)} dB</span>
              </div>
              <input
                type="range"
                min={10}
                max={35}
                value={Math.abs(noiseFloorDb)}
                disabled={processing}
                onChange={(e) => {
                  setPreset('custom');
                  setNoiseFloorDb(-parseInt(e.target.value, 10));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <span>Low rumble cut</span>
                  <HelpTooltip
                    label="About low rumble cut"
                    text="Trims deep bass rumble from wind, traffic, mic bumps, and air conditioning below this frequency."
                  />
                </span>
                <span className="font-semibold">{highpassHz} Hz</span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                step={10}
                value={highpassHz}
                disabled={processing}
                onChange={(e) => {
                  setPreset('custom');
                  setHighpassHz(parseInt(e.target.value, 10));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <span>High hiss roll-off</span>
                  <HelpTooltip
                    label="About high hiss roll-off"
                    text="Softens sharp high-pitched hiss above this limit. Set to Off if you want full vocal brightness."
                  />
                </span>
                <span className="font-semibold">{lowpassHz > 0 ? `${(lowpassHz / 1000).toFixed(1)} kHz` : 'Off'}</span>
              </div>
              <input
                type="range"
                min={0}
                max={16000}
                step={1000}
                value={lowpassHz}
                disabled={processing}
                onChange={(e) => {
                  setPreset('custom');
                  setLowpassHz(parseInt(e.target.value, 10));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    />
  );
};

export default AudioDenoiseTool;
