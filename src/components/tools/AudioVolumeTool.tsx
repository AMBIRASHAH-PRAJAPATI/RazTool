import { useState } from 'react';
import { AlertTriangle, Volume2 } from 'lucide-react';
import { SliderField } from '@/components/ui/slider';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const DB_PRESETS = [-6, -3, 0, 3, 6, 10];

const AudioVolumeTool = () => {
  const [gainDb, setGainDb] = useState(3);

  return (
    <SingleAudioFilterWorkspace
      actionLabel={`Export (${gainDb >= 0 ? `+${gainDb}` : gainDb} dB)`}
      actionIcon={<Volume2 className="size-4" />}
      outputSuffix={`vol_${gainDb >= 0 ? `plus${gainDb}` : `minus${Math.abs(gainDb)}`}db`}
      settingsKey={String(gainDb)}
      customizeModifiedCount={gainDb !== 3 ? 1 : 0}
      buildFFmpegArgs={({ inputName }) => [
        '-i',
        inputName,
        '-vn',
        '-af',
        `volume=${gainDb}dB`,
      ]}
      renderControls={({ processing }) => (
        <div className="space-y-3">
          <SliderField
            id="volume-db"
            label="Gain adjustment"
            value={gainDb}
            min={-15}
            max={15}
            step={1}
            disabled={processing}
            formatValue={(val) => `${val >= 0 ? `+${val}` : val} dB`}
            onValueChange={setGainDb}
          />
          {gainDb >= 6 && (
            <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
              <span>
                High positive gain (+{gainDb} dB) may cause clipping or distortion on loud recordings.
              </span>
            </p>
          )}
        </div>
      )}
      renderCustomize={({ processing }) => (
        <div className="space-y-2">
          <span className="text-xs font-semibold text-foreground block">Gain presets</span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {DB_PRESETS.map((db) => {
              const active = gainDb === db;
              return (
                <button
                  key={db}
                  type="button"
                  aria-pressed={active}
                  disabled={processing}
                  onClick={() => setGainDb(db)}
                  className={`min-h-[40px] px-2.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'border-primary bg-primary-soft text-primary-ink'
                      : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {db >= 0 ? `+${db}` : db} dB
                </button>
              );
            })}
          </div>
        </div>
      )}
    />
  );
};

export default AudioVolumeTool;
