import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';
import { WarningBanner } from './ToolWorkspaceShell';

const AudioReverseTool = () => {
  const [fadeEnds, setFadeEnds] = useState(false);

  return (
    <SingleAudioFilterWorkspace
      actionLabel="Reverse Audio & Export"
      actionIcon={<RotateCcw className="w-4 h-4 mr-1.5" />}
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
        <div className="space-y-3 p-4 rounded-md bg-background border border-border">
          <label className="inline-flex items-center gap-2 text-xs font-mono text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={fadeEnds}
              disabled={processing}
              onChange={(e) => setFadeEnds(e.target.checked)}
              className="w-4 h-4 accent-lime-600"
            />
            <span>Add micro edge fade (50 ms) to prevent click/pop at ends</span>
          </label>
          {meta.duration > 180 && (
            <WarningBanner message="Long audio files (>3 min) buffer decoded samples in RAM while reversing. Trim shorter clips first if browser memory is tight." />
          )}
        </div>
      )}
    />
  );
};

export default AudioReverseTool;
