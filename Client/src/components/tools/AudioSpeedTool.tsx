import { useState } from 'react';
import { Gauge } from 'lucide-react';
import { buildAtempoChain, formatTimeSeconds } from '@/lib/audioUtils';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

const AudioSpeedTool = () => {
  const [speed, setSpeed] = useState(1.25);

  return (
    <SingleAudioFilterWorkspace
      actionLabel={`Apply ${speed.toFixed(2)}x Speed`}
      actionIcon={<Gauge className="w-4 h-4 mr-1.5" />}
      outputSuffix={`speed_${speed.toFixed(2)}x`}
      settingsKey={speed.toFixed(2)}
      getExpectedDurationSec={(meta) => meta.duration / speed}
      buildFFmpegArgs={({ inputName }) => [
        '-i',
        inputName,
        '-vn',
        '-af',
        buildAtempoChain(speed),
      ]}
      renderControls={({ meta, processing }) => (
        <div className="space-y-3 p-4 rounded-md bg-background border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <label htmlFor="speed-range" className="text-muted-foreground">
              Playback speed (pitch preserved)
            </label>
            <span className="font-bold text-foreground">
              {speed.toFixed(2)}x · {formatTimeSeconds(meta.duration)} → {formatTimeSeconds(meta.duration / speed)}
            </span>
          </div>
          <input
            id="speed-range"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={speed}
            disabled={processing}
            onChange={(e) => setSpeed(parseFloat(e.target.value))}
            className="w-full accent-lime-600"
          />
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={Math.abs(speed - preset) < 0.01}
                disabled={processing}
                onClick={() => setSpeed(preset)}
                className={`min-h-[40px] px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                  Math.abs(speed - preset) < 0.01
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {preset}x
              </button>
            ))}
          </div>
        </div>
      )}
    />
  );
};

export default AudioSpeedTool;
