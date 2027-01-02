import { useState } from 'react';
import { Gauge } from 'lucide-react';
import { SliderField } from '@/components/ui/slider';
import { HelpTooltip } from '@/components/ui/tooltip';
import { buildAtempoChain, formatTimeSeconds } from '@/lib/audioUtils';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

const AudioSpeedTool = () => {
  const [speed, setSpeed] = useState(1.25);

  return (
    <SingleAudioFilterWorkspace
      actionLabel={`Apply ${speed.toFixed(2)}×`}
      actionIcon={<Gauge className="size-4" />}
      outputSuffix={`speed_${speed.toFixed(2)}x`}
      settingsKey={speed.toFixed(2)}
      previewPlaybackRate={speed}
      customizeModifiedCount={Math.abs(speed - 1.25) >= 0.01 ? 1 : 0}
      getExpectedDurationSec={(meta) => meta.duration / speed}
      buildFFmpegArgs={({ inputName }) => [
        '-i',
        inputName,
        '-vn',
        '-af',
        buildAtempoChain(speed),
      ]}
      renderControls={({ meta, processing }) => (
        <SliderField
          id="speed-range"
          label={
            <span className="inline-flex items-center gap-1.5">
              Playback speed (pitch preserved)
              <HelpTooltip
                label="About live speed preview"
                text="Changing the speed immediately updates the preview player above so you can hear the tempo before exporting."
              />
            </span>
          }
          value={speed}
          min={0.5}
          max={2.0}
          step={0.05}
          disabled={processing}
          formatValue={(val) =>
            `${val.toFixed(2)}× · ${formatTimeSeconds(meta.duration)} → ${formatTimeSeconds(meta.duration / val)}`
          }
          onValueChange={setSpeed}
        />
      )}
      renderCustomize={({ processing }) => (
        <div className="space-y-2">
          <span className="text-xs font-semibold text-foreground block">Speed presets</span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {PRESETS.map((preset) => {
              const active = Math.abs(speed - preset) < 0.01;
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={active}
                  disabled={processing}
                  onClick={() => setSpeed(preset)}
                  className={`min-h-[40px] px-2.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'border-primary bg-primary-soft text-primary-ink'
                      : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset}×
                </button>
              );
            })}
          </div>
        </div>
      )}
    />
  );
};

export default AudioSpeedTool;
