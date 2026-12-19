import { useState } from 'react';
import { Volume2 } from 'lucide-react';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const DB_PRESETS = [-6, -3, 0, 3, 6, 10];

const AudioVolumeTool = () => {
  const [gainDb, setGainDb] = useState(3);

  return (
    <SingleAudioFilterWorkspace
      actionLabel={`Export (${gainDb >= 0 ? `+${gainDb}` : gainDb} dB)`}
      actionIcon={<Volume2 className="w-4 h-4 mr-1.5" />}
      outputSuffix={`vol_${gainDb >= 0 ? `plus${gainDb}` : `minus${Math.abs(gainDb)}`}db`}
      settingsKey={String(gainDb)}
      buildFFmpegArgs={({ inputName }) => [
        '-i',
        inputName,
        '-vn',
        '-af',
        `volume=${gainDb}dB`,
      ]}
      renderControls={({ processing }) => (
        <div className="space-y-3 p-4 rounded-md bg-background border border-border">
          <div className="flex items-center justify-between text-xs font-mono">
            <label htmlFor="volume-db" className="text-muted-foreground">
              Gain adjustment (dB)
            </label>
            <span className="font-bold text-foreground">
              {gainDb >= 0 ? `+${gainDb}` : gainDb} dB
            </span>
          </div>
          <input
            id="volume-db"
            type="range"
            min={-15}
            max={15}
            step={1}
            value={gainDb}
            disabled={processing}
            onChange={(e) => setGainDb(parseInt(e.target.value, 10))}
            className="w-full accent-lime-600"
          />
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {DB_PRESETS.map((db) => (
              <button
                key={db}
                type="button"
                aria-pressed={gainDb === db}
                disabled={processing}
                onClick={() => setGainDb(db)}
                className={`min-h-[40px] px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                  gainDb === db
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {db >= 0 ? `+${db}` : db} dB
              </button>
            ))}
          </div>
          {gainDb >= 6 && (
            <p className="text-xs font-mono text-amber-800 dark:text-amber-300">
              Warning: High positive gain (+{gainDb} dB) may cause audio clipping or distortion on loud recordings.
            </p>
          )}
        </div>
      )}
    />
  );
};

export default AudioVolumeTool;
