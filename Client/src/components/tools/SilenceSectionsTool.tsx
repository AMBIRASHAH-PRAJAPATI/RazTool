import { useState } from 'react';
import { VolumeX } from 'lucide-react';
import SingleAudioFilterWorkspace, { type LoadedAudioMeta } from './SingleAudioFilterWorkspace';
import WaveformEditor from './WaveformEditor';

const MIN_REMAINING_SEC = 0.25;

const SilenceSectionsTool = () => {
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [mode, setMode] = useState<'mute' | 'remove'>('mute');

  return (
    <SingleAudioFilterWorkspace
      actionLabel={mode === 'mute' ? 'Mute Selected Range' : 'Remove Selected Range'}
      actionIcon={<VolumeX className="w-4 h-4 mr-1.5" />}
      outputSuffix={mode === 'mute' ? 'silenced' : 'cut_range'}
      settingsKey={`${mode}:${startSec.toFixed(2)}:${endSec.toFixed(2)}`}
      getExpectedDurationSec={(meta) =>
        mode === 'remove' ? Math.max(0.1, meta.duration - Math.max(0, endSec - startSec)) : meta.duration
      }
      validateBeforeProcess={(meta) => {
        if (mode === 'remove') {
          const remaining = meta.duration - Math.max(0, endSec - startSec);
          if (remaining < MIN_REMAINING_SEC) {
            return `Cannot remove the entire track. Leave at least ${MIN_REMAINING_SEC.toFixed(2)}s of audio, or switch to Mute section.`;
          }
        }
        return null;
      }}
      onAudioLoaded={(meta: LoadedAudioMeta) => {
        setStartSec(Number((meta.duration * 0.2).toFixed(1)));
        setEndSec(Number((meta.duration * 0.5).toFixed(1)));
      }}
      buildFFmpegArgs={({ inputName, meta }) => {
        const s = Math.max(0, startSec).toFixed(2);
        const e = Math.min(meta.duration, endSec).toFixed(2);

        if (mode === 'mute') {
          return ['-i', inputName, '-vn', '-af', `volume=enable='between(t,${s},${e})':volume=0`];
        }

        if (startSec <= 0.05) {
          return ['-ss', e, '-i', inputName, '-vn'];
        }
        if (endSec >= meta.duration - 0.05) {
          return ['-t', s, '-i', inputName, '-vn'];
        }
        return [
          '-i',
          inputName,
          '-vn',
          '-filter_complex',
          `[0:a]atrim=0:${s},asetpts=PTS-STARTPTS[a0];[0:a]atrim=${e}:${meta.duration.toFixed(2)},asetpts=PTS-STARTPTS[a1];[a0][a1]concat=n=2:v=0:a=1[outa]`,
          '-map',
          '[outa]',
        ];
      }}
      renderControls={({ meta, processing }) => (
        <div className="space-y-4 p-4 rounded-md bg-background border border-border">
          <WaveformEditor
            peaks={meta.peaks}
            duration={meta.duration}
            startSec={startSec}
            endSec={endSec}
            minGapSec={0.2}
            disabled={processing}
            tone="danger"
            selectionLabel={mode === 'mute' ? 'Section to silence' : 'Section to cut out'}
            onChange={(nextStart, nextEnd) => {
              setStartSec(nextStart);
              setEndSec(nextEnd);
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {([
              { id: 'mute', label: 'Mute section (keep timing)' },
              { id: 'remove', label: 'Remove section (shorten track)' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={mode === opt.id}
                disabled={processing}
                onClick={() => setMode(opt.id)}
                className={`min-h-[44px] px-3 py-2 text-xs font-mono rounded border transition-colors ${
                  mode === opt.id
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {mode === 'remove' && meta.duration - Math.max(0, endSec - startSec) < MIN_REMAINING_SEC && (
            <p className="text-xs font-medium text-destructive">
              Selected range removes nearly the entire track (under {MIN_REMAINING_SEC.toFixed(2)}s left). Shorten the range or use Mute section instead.
            </p>
          )}
        </div>
      )}
    />
  );
};

export default SilenceSectionsTool;
