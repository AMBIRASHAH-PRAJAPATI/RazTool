import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { AppSelect } from '@/components/ui/select';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const AudioFadeTool = () => {
  const [fadeIn, setFadeIn] = useState(1.5);
  const [fadeOut, setFadeOut] = useState(2.0);
  const [curve, setCurve] = useState<'tri' | 'qsin' | 'exp'>('qsin');

  return (
    <SingleAudioFilterWorkspace
      actionLabel="Apply Fades & Export"
      actionIcon={<SlidersHorizontal className="w-4 h-4 mr-1.5" />}
      outputSuffix="faded"
      settingsKey={`${fadeIn.toFixed(1)}:${fadeOut.toFixed(1)}:${curve}`}
      buildFFmpegArgs={({ inputName, meta }) => {
        const filters: string[] = [];
        const safeIn = Math.min(fadeIn, Math.max(0.1, meta.duration / 2));
        const safeOut = Math.min(fadeOut, Math.max(0.1, meta.duration / 2));
        if (fadeIn > 0) {
          filters.push(`afade=t=in:st=0:d=${safeIn.toFixed(2)}:curve=${curve}`);
        }
        if (fadeOut > 0) {
          const outStart = Math.max(0, meta.duration - safeOut).toFixed(2);
          filters.push(`afade=t=out:st=${outStart}:d=${safeOut.toFixed(2)}:curve=${curve}`);
        }
        return [
          '-i',
          inputName,
          '-vn',
          ...(filters.length > 0 ? ['-af', filters.join(',')] : []),
        ];
      }}
      renderWaveformOverlay={({ duration }) => {
        const dur = Math.max(0.2, duration);
        const safeIn = Math.min(fadeIn, dur / 2);
        const safeOut = Math.min(fadeOut, dur / 2);
        const inPct = Math.min(50, (safeIn / dur) * 100);
        const outPct = Math.min(50, (safeOut / dur) * 100);
        return (
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {inPct > 0 && (
              <>
                <polygon
                  points={`0,0 ${inPct},0 0,100`}
                  fill="currentColor"
                  className="text-background/75"
                />
                <line
                  x1={0}
                  y1={100}
                  x2={inPct}
                  y2={0}
                  stroke="currentColor"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  className="text-foreground/70"
                />
              </>
            )}
            {outPct > 0 && (
              <>
                <polygon
                  points={`${100 - outPct},0 100,0 100,100`}
                  fill="currentColor"
                  className="text-background/75"
                />
                <line
                  x1={100 - outPct}
                  y1={0}
                  x2={100}
                  y2={100}
                  stroke="currentColor"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  className="text-foreground/70"
                />
              </>
            )}
          </svg>
        );
      }}
      renderControls={({ meta, processing }) => (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-md bg-background border border-border">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono">
              <label htmlFor="fade-in-sec" className="text-muted-foreground">Fade In</label>
              <span className="font-semibold text-foreground">{fadeIn.toFixed(1)}s</span>
            </div>
            <input
              id="fade-in-sec"
              type="range"
              min={0}
              max={Math.min(10, Number((meta.duration / 2).toFixed(1)))}
              step={0.5}
              value={fadeIn}
              disabled={processing}
              onChange={(e) => setFadeIn(parseFloat(e.target.value))}
              className="w-full accent-lime-600"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono">
              <label htmlFor="fade-out-sec" className="text-muted-foreground">Fade Out</label>
              <span className="font-semibold text-foreground">{fadeOut.toFixed(1)}s</span>
            </div>
            <input
              id="fade-out-sec"
              type="range"
              min={0}
              max={Math.min(10, Number((meta.duration / 2).toFixed(1)))}
              step={0.5}
              value={fadeOut}
              disabled={processing}
              onChange={(e) => setFadeOut(parseFloat(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="fade-curve" className="text-xs font-mono text-muted-foreground block">
              Fade curve
            </label>
            <AppSelect
              id="fade-curve"
              ariaLabel="Fade curve"
              value={curve}
              disabled={processing}
              mono
              className="w-full"
              onValueChange={(v) => setCurve(v as 'tri' | 'qsin' | 'exp')}
              options={[
                { value: 'qsin', label: 'Smooth (Quarter Sine)' },
                { value: 'tri', label: 'Linear' },
                { value: 'exp', label: 'Exponential' },
              ]}
            />
          </div>
        </div>
      )}
    />
  );
};

export default AudioFadeTool;
