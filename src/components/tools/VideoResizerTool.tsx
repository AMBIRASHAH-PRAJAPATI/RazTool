import { useState } from 'react';
import { AlertTriangle, Lock, Maximize2, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getVideoCodecArgs, makeEven } from '@/lib/videoUtils';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';

const MIN_DIM = 64;
const MAX_DIM = 3840;

type FitMode = 'contain' | 'cover' | 'stretch';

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
  const [dimNotice, setDimNotice] = useState('');
  const [lockAspect, setLockAspect] = useState(true);
  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [aspectRatio, setAspectRatio] = useState(16 / 9);

  const handleLoaded = (meta: LoadedVideoMeta) => {
    const evenW = makeEven(meta.width);
    const evenH = makeEven(meta.height);
    setTargetWidth(evenW);
    setTargetHeight(evenH);
    setDimNotice('');
    setAspectRatio(evenW / evenH);
  };

  const commitDimension = (axis: 'w' | 'h', parsed: number) => {
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(MIN_DIM, Math.min(MAX_DIM, parsed));
    const evenPrimary = makeEven(clamped);
    const notes: string[] = [];
    if (clamped !== parsed) {
      notes.push(`Adjusted ${parsed}px to stay within ${MIN_DIM}–${MAX_DIM}px.`);
    } else if (evenPrimary !== parsed) {
      notes.push(`Rounded ${parsed}px to even ${evenPrimary}px for video codec compatibility.`);
    }

    if (axis === 'w') {
      setTargetWidth(evenPrimary);
      if (lockAspect) {
        const linkedH = makeEven(Math.max(MIN_DIM, Math.min(MAX_DIM, evenPrimary / aspectRatio)));
        setTargetHeight(linkedH);
      }
    } else {
      setTargetHeight(evenPrimary);
      if (lockAspect) {
        const linkedW = makeEven(Math.max(MIN_DIM, Math.min(MAX_DIM, evenPrimary * aspectRatio)));
        setTargetWidth(linkedW);
      }
    }
    setDimNotice(notes.join(' '));
  };

  const outW = makeEven(targetWidth);
  const outH = makeEven(targetHeight);

  const buildFilter = () => {
    if (fitMode === 'stretch') {
      return `scale=${outW}:${outH}`;
    }
    if (fitMode === 'cover') {
      return `scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH}`;
    }
    return `scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:black`;
  };

  const modifiedCount = fitMode !== 'contain' ? 1 : 0;

  return (
    <SingleVideoWorkspace
      actionLabel={`Resize ${outW}×${outH}`}
      actionIcon={<Maximize2 className="size-4" />}
      outputSuffix={`${outW}x${outH}`}
      formats={['mp4', 'webm']}
      settingsKey={`${outW}x${outH}:${fitMode}`}
      customizeModifiedCount={modifiedCount}
      customizeTitle="Customize resize export"
      customizeDescription="Choose dimension presets, fit behavior, and container format."
      onVideoLoaded={handleLoaded}
      onResetSettings={(meta) => {
        handleLoaded(meta);
        setLockAspect(true);
        setFitMode('contain');
      }}
      buildFFmpegArgs={({ inputName, outputName, outputFormat }) => [
        '-i',
        inputName,
        '-vf',
        buildFilter(),
        ...getVideoCodecArgs(outputFormat, 23),
        outputName,
      ]}
      renderCustomize={({ processing }) => (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-foreground block">Dimension presets</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {DIMENSION_PRESETS.map((p) => {
                const active = outW === p.w && outH === p.h;
                return (
                  <button
                    key={p.label}
                    type="button"
                    aria-pressed={active}
                    disabled={processing}
                    onClick={() => {
                      setLockAspect(false);
                      setTargetWidth(p.w);
                      setTargetHeight(p.h);
                      setDimNotice('');
                    }}
                    className={`min-h-[40px] px-2.5 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-foreground">Aspect fit behavior</span>
              <HelpTooltip
                label="Compare aspect fit modes"
                text="Fit adds black bars so nothing is cut off. Fill zooms in to cover the frame and crops extra edges. Stretch reshapes the video to fill the new size."
              />
            </div>
            <SegmentedControl
              value={fitMode}
              ariaLabel="Aspect fit behavior"
              size="sm"
              onValueChange={(val) => setFitMode(val as FitMode)}
              options={[
                { value: 'contain', label: 'Fit (Pad)', disabled: processing },
                { value: 'cover', label: 'Fill (Crop)', disabled: processing },
                { value: 'stretch', label: 'Stretch', disabled: processing },
              ]}
            />
          </div>
        </div>
      )}
      renderControls={({ meta, processing }) => {
        const isUpscaling = outW > meta.width || outH > meta.height;
        const srcRatio = meta.width / Math.max(1, meta.height);
        const outRatio = outW / Math.max(1, outH);
        const ratioMismatch = Math.abs(srcRatio - outRatio) > 0.04;

        return (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-3">
              <div className="space-y-1.5 sm:w-[180px]">
                <span className="text-xs font-semibold text-foreground block">Width (px)</span>
                <NumberField
                  ariaLabel="Target width in pixels"
                  value={outW}
                  min={MIN_DIM}
                  max={MAX_DIM}
                  step={2}
                  unit="px"
                  disabled={processing}
                  className="w-full"
                  onValueChange={(val) => commitDimension('w', val)}
                />
              </div>

              <div className="space-y-1.5 sm:w-[180px]">
                <span className="text-xs font-semibold text-foreground block">Height (px)</span>
                <NumberField
                  ariaLabel="Target height in pixels"
                  value={outH}
                  min={MIN_DIM}
                  max={MAX_DIM}
                  step={2}
                  unit="px"
                  disabled={processing}
                  className="w-full"
                  onValueChange={(val) => commitDimension('h', val)}
                />
              </div>

              <Button
                type="button"
                variant={lockAspect ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={lockAspect}
                disabled={processing}
                onClick={() => setLockAspect((prev) => !prev)}
                className="col-span-2 sm:col-span-1 min-h-[40px] gap-1.5 sm:ml-auto"
              >
                {lockAspect ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                {lockAspect ? 'Aspect locked' : 'Free ratio'}
              </Button>
            </div>

            {dimNotice && (
              <p role="status" className="text-xs font-medium text-warning-ink">
                {dimNotice}
              </p>
            )}

            {(isUpscaling || (ratioMismatch && fitMode === 'stretch')) && (
              <p role="status" className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                <span>
                  {isUpscaling && `Upscaling above ${meta.width}×${meta.height} increases file size without adding real detail. `}
                  {ratioMismatch && fitMode === 'stretch' && 'Stretch mode will distort the image because the aspect ratio differs.'}
                </span>
              </p>
            )}
          </div>
        );
      }}
      renderSummary={({ meta }) => (
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-6 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
          <span>
            Source: <strong className="text-foreground">{meta.width}×{meta.height}</strong>
          </span>
          <span>
            Output: <strong className="text-foreground">{outW}×{outH}</strong>
          </span>
          <span>
            Fit: <strong className="text-foreground">{fitMode === 'contain' ? 'Fit (Pad)' : fitMode === 'cover' ? 'Fill (Crop)' : 'Stretch'}</strong>
          </span>
          <span>
            Duration: <strong className="text-foreground">{formatTimeSeconds(meta.duration)}</strong>
          </span>
        </div>
      )}
    />
  );
};

export default VideoResizerTool;
