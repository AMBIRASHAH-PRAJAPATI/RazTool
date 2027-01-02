import { useState } from 'react';
import { AlertTriangle, VolumeX } from 'lucide-react';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import SingleAudioFilterWorkspace, { type LoadedAudioMeta } from './SingleAudioFilterWorkspace';
import WaveformEditor from './WaveformEditor';

const MIN_REMAINING_SEC = 0.25;

const SilenceSectionsTool = () => {
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [mode, setMode] = useState<'mute' | 'remove'>('mute');

  return (
    <SingleAudioFilterWorkspace
      actionLabel={mode === 'mute' ? 'Mute Range' : 'Remove Range'}
      actionIcon={<VolumeX className="size-4" />}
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
      renderCustomize={({ meta, processing }) => (
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3">
          <div className="space-y-1 sm:w-[172px]">
            <span className="text-xs font-semibold text-foreground block">Start</span>
            <NumberField
              ariaLabel="Start time in seconds"
              value={Number(startSec.toFixed(1))}
              min={0}
              max={Number(Math.max(0, endSec - 0.2).toFixed(1))}
              step={0.1}
              unit="s"
              disabled={processing}
              onValueChange={(val) => {
                if (!Number.isFinite(val)) return;
                setStartSec(Number(Math.max(0, Math.min(endSec - 0.2, val)).toFixed(1)));
              }}
            />
          </div>
          <div className="space-y-1 sm:w-[172px]">
            <span className="text-xs font-semibold text-foreground block">End</span>
            <NumberField
              ariaLabel="End time in seconds"
              value={Number(endSec.toFixed(1))}
              min={Number(Math.min(meta.duration, startSec + 0.2).toFixed(1))}
              max={Number(meta.duration.toFixed(1))}
              step={0.1}
              unit="s"
              disabled={processing}
              onValueChange={(val) => {
                if (!Number.isFinite(val)) return;
                setEndSec(Number(Math.min(meta.duration, Math.max(startSec + 0.2, val)).toFixed(1)));
              }}
            />
          </div>
        </div>
      )}
      renderControls={({ meta, processing }) => (
        <div className="space-y-4">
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

          <SegmentedControl
            value={mode}
            ariaLabel="Section action"
            onValueChange={(v) => setMode(v as 'mute' | 'remove')}
            options={[
              { value: 'mute', label: 'Mute (keep timing)', disabled: processing },
              { value: 'remove', label: 'Remove (shorten)', disabled: processing },
            ]}
          />

          {mode === 'remove' && meta.duration - Math.max(0, endSec - startSec) < MIN_REMAINING_SEC && (
            <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-destructive-ink">
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
              <span>
                Selected range removes nearly the entire track (under {MIN_REMAINING_SEC.toFixed(2)}s left). Shorten the range or use Mute instead.
              </span>
            </p>
          )}
        </div>
      )}
    />
  );
};

export default SilenceSectionsTool;
