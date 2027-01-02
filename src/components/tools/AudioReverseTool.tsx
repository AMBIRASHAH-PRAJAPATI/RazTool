import { useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const AudioReverseTool = () => {
  const [fadeEnds, setFadeEnds] = useState(false);

  return (
    <SingleAudioFilterWorkspace
      actionLabel="Reverse Audio"
      actionIcon={<RotateCcw className="size-4" />}
      outputSuffix="reversed"
      settingsKey={`reverse:${fadeEnds}`}
      buildFFmpegArgs={({ inputName, meta }) => {
        const filters = ['areverse'];
        if (fadeEnds && meta.duration > 0.5) {
          filters.push('afade=t=in:st=0:d=0.05');
          filters.push(`afade=t=out:st=${Math.max(0.05, meta.duration - 0.05).toFixed(2)}:d=0.05`);
        }
        return ['-i', inputName, '-vn', '-af', filters.join(',')];
      }}
      renderControls={({ meta, processing }) => (
        <div className="space-y-2.5">
          <label className="inline-flex items-center gap-2.5 min-h-[40px] text-xs font-medium text-foreground cursor-pointer">
            <Checkbox
              checked={fadeEnds}
              disabled={processing}
              onCheckedChange={(checked) => setFadeEnds(checked === true)}
            />
            <span>Add micro edge fade (50 ms) to prevent click or pop at ends</span>
          </label>
          {meta.duration > 180 && (
            <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
              <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
              <span>
                Long audio files (&gt;3 min) buffer decoded samples in RAM while reversing. Trim shorter clips first if browser memory is tight.
              </span>
            </p>
          )}
        </div>
      )}
    />
  );
};

export default AudioReverseTool;
