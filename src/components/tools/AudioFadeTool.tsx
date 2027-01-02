import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import SingleAudioFilterWorkspace from './SingleAudioFilterWorkspace';

const AudioFadeTool = () => {
  const [fadeIn, setFadeIn] = useState(1.5);
  const [fadeOut, setFadeOut] = useState(2.0);
  const [curve, setCurve] = useState<'tri' | 'qsin' | 'exp'>('qsin');

  return (
    <SingleAudioFilterWorkspace
      actionLabel="Apply Fades"
      actionIcon={<SlidersHorizontal className="size-4" />}
      outputSuffix="faded"
      settingsKey={`${fadeIn.toFixed(1)}:${fadeOut.toFixed(1)}:${curve}`}
      customizeModifiedCount={curve !== 'qsin' ? 1 : 0}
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
            className="absolute inset-0 w-full h-full rounded-lg pointer-events-none"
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
      renderCustomize={({ processing }) => (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-foreground">Fade curve</span>
          <SegmentedControl
            value={curve}
            ariaLabel="Fade curve"
            size="sm"
            onValueChange={(v) => setCurve(v as 'tri' | 'qsin' | 'exp')}
            options={[
              { value: 'qsin', label: 'Smooth', disabled: processing },
              { value: 'tri', label: 'Linear', disabled: processing },
              { value: 'exp', label: 'Exponential', disabled: processing },
            ]}
          />
        </div>
      )}
      renderControls={({ meta, processing }) => (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SliderField
            id="fade-in-sec"
            label="Fade in"
            value={fadeIn}
            min={0}
            max={Math.min(10, Number((meta.duration / 2).toFixed(1)))}
            step={0.5}
            disabled={processing}
            formatValue={(val) => `${val.toFixed(1)}s`}
            onValueChange={setFadeIn}
          />
          <SliderField
            id="fade-out-sec"
            label="Fade out"
            value={fadeOut}
            min={0}
            max={Math.min(10, Number((meta.duration / 2).toFixed(1)))}
            step={0.5}
            disabled={processing}
            formatValue={(val) => `${val.toFixed(1)}s`}
            onValueChange={setFadeOut}
          />
        </div>
      )}
    />
  );
};

export default AudioFadeTool;
