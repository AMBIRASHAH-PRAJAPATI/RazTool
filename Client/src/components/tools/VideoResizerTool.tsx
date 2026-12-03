import { useState } from 'react';
import { Lock, Maximize2, Unlock } from 'lucide-react';
import { getVideoCodecArgs, makeEven } from '@/lib/videoUtils';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';

const DIMENSION_PRESETS = [
  { label: '1080p HD', w: 1920, h: 1080 },
  { label: '720p HD', w: 1280, h: 720 },
  { label: '480p SD', w: 854, h: 480 },
  { label: '1080×1920 (9:16)', w: 1080, h: 1920 },
  { label: '1080×1080 (1:1)', w: 1080, h: 1080 },
];

const VideoResizerTool = () => {
  const [targetWidth, setTargetWidth] = useState(1280);
  const [targetHeight, setTargetHeight] = useState(720);
  const [lockAspect, setLockAspect] = useState(true);
  const [aspectRatio, setAspectRatio] = useState(16 / 9);

  const handleLoaded = (meta: LoadedVideoMeta) => {
    const evenW = makeEven(meta.width);
    const evenH = makeEven(meta.height);
    setTargetWidth(evenW);
    setTargetHeight(evenH);
    setAspectRatio(evenW / evenH);
  };

  const handleWidthChange = (raw: number) => {
    const w = Math.max(64, Math.min(3840, raw || 64));
    setTargetWidth(w);
    if (lockAspect) {
      setTargetHeight(makeEven(w / aspectRatio));
    }
  };

  const handleHeightChange = (raw: number) => {
    const h = Math.max(64, Math.min(3840, raw || 64));
    setTargetHeight(h);
    if (lockAspect) {
      setTargetWidth(makeEven(h * aspectRatio));
    }
  };

  const outW = makeEven(targetWidth);
  const outH = makeEven(targetHeight);

  return (
    <SingleVideoWorkspace
      actionLabel={`Resize to ${outW}×${outH}`}
      actionIcon={<Maximize2 className="w-4 h-4 mr-1.5" />}
      outputSuffix={`${outW}x${outH}`}
      formats={['mp4', 'webm']}
      onVideoLoaded={handleLoaded}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        '-vf',
        `scale=${outW}:${outH}`,
        ...getVideoCodecArgs(outputFormat, 23),
        outputName,
      ]}
      renderControls={({ meta, processing }) => (
        <div className="p-4 rounded-md bg-background border border-border space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="text-muted-foreground">
              Original: <strong className="text-foreground">{meta.width}×{meta.height}</strong> → Export:{' '}
              <strong className="text-foreground">{outW}×{outH}</strong>
            </span>
            <button
              type="button"
              disabled={processing}
              onClick={() => setLockAspect((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-mono ${
                lockAspect
                  ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                  : 'bg-card text-muted-foreground border-border'
              }`}
            >
              {lockAspect ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{lockAspect ? 'Aspect locked' : 'Free ratio'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">Width (px)</span>
              <input
                type="number"
                min={64}
                max={3840}
                step={2}
                value={targetWidth}
                disabled={processing}
                onChange={(e) => handleWidthChange(parseInt(e.target.value, 10))}
                className="w-full h-9 px-3 rounded-md border border-border bg-card text-xs font-mono"
              />
            </label>
            <label className="text-xs font-mono space-y-1">
              <span className="text-muted-foreground block">Height (px)</span>
              <input
                type="number"
                min={64}
                max={3840}
                step={2}
                value={targetHeight}
                disabled={processing}
                onChange={(e) => handleHeightChange(parseInt(e.target.value, 10))}
                className="w-full h-9 px-3 rounded-md border border-border bg-card text-xs font-mono"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {DIMENSION_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={processing}
                onClick={() => {
                  setLockAspect(false);
                  setTargetWidth(p.w);
                  setTargetHeight(p.h);
                }}
                className="px-2.5 py-1 text-xs font-mono rounded border border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
    />
  );
};

export default VideoResizerTool;
