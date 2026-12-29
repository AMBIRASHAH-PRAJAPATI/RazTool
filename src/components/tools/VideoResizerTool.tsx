import { useState } from 'react';
import { Lock, Maximize2, Unlock } from 'lucide-react';
import { HelpTooltip } from '@/components/ui/tooltip';
import { formatTimeSeconds } from '@/lib/audioUtils';
import { getVideoCodecArgs, makeEven } from '@/lib/videoUtils';
import SingleVideoWorkspace, { type LoadedVideoMeta } from './SingleVideoWorkspace';
import { EstimatePanel, WarningBanner } from './ToolWorkspaceShell';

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
  const [widthDraft, setWidthDraft] = useState('1280');
  const [heightDraft, setHeightDraft] = useState('720');
  const [dimNotice, setDimNotice] = useState('');
  const [lockAspect, setLockAspect] = useState(true);
  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [aspectRatio, setAspectRatio] = useState(16 / 9);

  const handleLoaded = (meta: LoadedVideoMeta) => {
    const evenW = makeEven(meta.width);
    const evenH = makeEven(meta.height);
    setTargetWidth(evenW);
    setTargetHeight(evenH);
    setWidthDraft(String(evenW));
    setHeightDraft(String(evenH));
    setDimNotice('');
    setAspectRatio(evenW / evenH);
  };

  const commitDimension = (axis: 'w' | 'h', rawText: string) => {
    const parsed = parseInt(rawText.trim(), 10);
    if (!Number.isFinite(parsed)) {
      setWidthDraft(String(targetWidth));
      setHeightDraft(String(targetHeight));
      setDimNotice(`Enter a whole pixel value between ${MIN_DIM} and ${MAX_DIM}.`);
      return;
    }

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
      setWidthDraft(String(evenPrimary));
      if (lockAspect) {
        const linkedH = makeEven(Math.max(MIN_DIM, Math.min(MAX_DIM, evenPrimary / aspectRatio)));
        setTargetHeight(linkedH);
        setHeightDraft(String(linkedH));
      }
    } else {
      setTargetHeight(evenPrimary);
      setHeightDraft(String(evenPrimary));
      if (lockAspect) {
        const linkedW = makeEven(Math.max(MIN_DIM, Math.min(MAX_DIM, evenPrimary * aspectRatio)));
        setTargetWidth(linkedW);
        setWidthDraft(String(linkedW));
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

  return (
    <SingleVideoWorkspace
      actionLabel={`Resize to ${outW}×${outH}`}
      actionIcon={<Maximize2 className="w-4 h-4 mr-1.5" />}
      outputSuffix={`${outW}x${outH}`}
      formats={['mp4', 'webm']}
      settingsKey={`${outW}x${outH}:${fitMode}`}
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
      renderControls={({ meta, processing }) => {
        const isUpscaling = outW > meta.width || outH > meta.height;
        const srcRatio = meta.width / Math.max(1, meta.height);
        const outRatio = outW / Math.max(1, outH);
        const ratioMismatch = Math.abs(srcRatio - outRatio) > 0.04;

        return (
          <div className="p-4 rounded-md bg-background border border-border space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="text-muted-foreground">
                Original: <strong className="text-foreground">{meta.width}×{meta.height}</strong> → Export:{' '}
                <strong className="text-foreground">{outW}×{outH}</strong>
              </span>
              <button
                type="button"
                aria-pressed={lockAspect}
                disabled={processing}
                onClick={() => setLockAspect((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded border text-xs font-mono ${
                  lockAspect
                    ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                    : 'bg-card text-muted-foreground border-border'
                }`}
              >
                {lockAspect ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{lockAspect ? 'Aspect locked' : 'Free ratio'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-mono space-y-1">
                <span className="text-muted-foreground block">Width (px)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_DIM}
                  max={MAX_DIM}
                  step={2}
                  value={widthDraft}
                  disabled={processing}
                  onChange={(e) => setWidthDraft(e.target.value)}
                  onBlur={(e) => commitDimension('w', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitDimension('w', e.currentTarget.value);
                    }
                  }}
                  className="w-full h-11 px-3 rounded-md border border-border bg-card text-xs font-mono"
                />
              </label>
              <label className="text-xs font-mono space-y-1">
                <span className="text-muted-foreground block">Height (px)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_DIM}
                  max={MAX_DIM}
                  step={2}
                  value={heightDraft}
                  disabled={processing}
                  onChange={(e) => setHeightDraft(e.target.value)}
                  onBlur={(e) => commitDimension('h', e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitDimension('h', e.currentTarget.value);
                    }
                  }}
                  className="w-full h-11 px-3 rounded-md border border-border bg-card text-xs font-mono"
                />
              </label>
            </div>

            {dimNotice && (
              <p className="text-xs font-mono text-amber-800 dark:text-amber-300">{dimNotice}</p>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">Aspect fit behavior</span>
                <HelpTooltip
                  label="Compare aspect fit modes"
                  text="Fit adds black bars so nothing is cut off. Fill zooms in to cover the frame and crops extra edges. Stretch reshapes the video to fill the new size."
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { id: 'contain', label: 'Fit (Pad)' },
                  { id: 'cover', label: 'Fill (Crop)' },
                  { id: 'stretch', label: 'Stretch' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={fitMode === opt.id}
                    disabled={processing}
                    onClick={() => setFitMode(opt.id)}
                    className={`min-h-[40px] px-2 text-xs font-mono rounded border transition-colors ${
                      fitMode === opt.id
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {DIMENSION_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  disabled={processing}
                  onClick={() => {
                    setLockAspect(false);
                    setTargetWidth(p.w);
                    setTargetHeight(p.h);
                    setWidthDraft(String(p.w));
                    setHeightDraft(String(p.h));
                    setDimNotice('');
                  }}
                  className="min-h-[40px] px-2.5 py-1 text-xs font-mono rounded border border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <EstimatePanel
              items={[
                { label: 'Target size', value: `${targetWidth}×${targetHeight}` },
                {
                  label: 'Fit mode',
                  value: fitMode === 'contain' ? 'Fit (Pad)' : fitMode === 'cover' ? 'Fill (Crop)' : 'Stretch',
                },
                { label: 'Container', value: 'MP4 / WEBM' },
                { label: 'Duration', value: formatTimeSeconds(meta.duration) },
              ]}
            />

            {(isUpscaling || (ratioMismatch && fitMode === 'stretch')) && (
              <WarningBanner
                message={
                  <>
                    {isUpscaling && `Upscaling above ${meta.width}×${meta.height} increases file size without adding real detail. `}
                    {ratioMismatch && fitMode === 'stretch' && 'Stretch mode will distort the image because the aspect ratio differs.'}
                  </>
                }
              />
            )}
          </div>
        );
      }}
    />
  );
};

export default VideoResizerTool;
