import { useEffect, useState } from 'react';
import { Download, Lock, Maximize2, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const MAX_DIM = 8192;
const PERCENT_PRESETS = [25, 50, 75, 150, 200];

const ImageResizerTool = () => {
  const {
    sourceFile,
    previewUrl,
    dims: origDims,
    error,
    setError,
    isProcessing,
    resultBlob,
    resultUrl,
    resultSnapshot,
    isResultStale,
    syncSettingsKey,
    selectFile,
    exportImage,
    reset,
  } = useImageWorkspace();

  const [mode, setMode] = useState<'pixels' | 'percent'>('pixels');
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [widthDraft, setWidthDraft] = useState('800');
  const [heightDraft, setHeightDraft] = useState('600');
  const [dimNotice, setDimNotice] = useState('');
  const [percent, setPercent] = useState(50);
  const [lockAspect, setLockAspect] = useState(true);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');

  const targetW =
    mode === 'percent' ? Math.max(1, Math.round((origDims.w * percent) / 100)) : width;
  const targetH =
    mode === 'percent' ? Math.max(1, Math.round((origDims.h * percent) / 100)) : height;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${targetW}x${targetH}:${outputMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded, width: w, height: h }) => {
      setWidth(w);
      setHeight(h);
      setWidthDraft(String(w));
      setHeightDraft(String(h));
      setDimNotice('');
      if (loaded.type === 'image/jpeg') setOutputMime('image/jpeg');
      else if (loaded.type === 'image/webp') setOutputMime('image/webp');
      else setOutputMime('image/png');
    });

  const commitDimension = (axis: 'w' | 'h', rawText: string) => {
    const parsed = parseInt(rawText.trim(), 10);
    if (!Number.isFinite(parsed)) {
      setWidthDraft(String(width));
      setHeightDraft(String(height));
      setDimNotice(`Enter a whole pixel value between 1 and ${MAX_DIM}.`);
      return;
    }
    const clean = Math.max(1, Math.min(MAX_DIM, parsed));
    setDimNotice(clean !== parsed ? `Adjusted ${parsed}px to stay within 1–${MAX_DIM}px.` : '');

    if (axis === 'w') {
      setWidth(clean);
      setWidthDraft(String(clean));
      if (lockAspect && origDims.w > 0) {
        const linkedH = Math.max(1, Math.min(MAX_DIM, Math.round((clean * origDims.h) / origDims.w)));
        setHeight(linkedH);
        setHeightDraft(String(linkedH));
      }
    } else {
      setHeight(clean);
      setHeightDraft(String(clean));
      if (lockAspect && origDims.h > 0) {
        const linkedW = Math.max(1, Math.min(MAX_DIM, Math.round((clean * origDims.w) / origDims.h)));
        setWidth(linkedW);
        setWidthDraft(String(linkedW));
      }
    }
  };

  const handleResize = () => {
    if (targetW > MAX_DIM || targetH > MAX_DIM) {
      setError(`Maximum supported dimension is ${MAX_DIM} px.`);
      return;
    }
    return exportImage(
      outputMime,
      0.92,
      (img, { createCanvas }) => {
        const { canvas, ctx } = createCanvas(targetW, targetH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);
        return canvas;
      },
      'Resize failed.',
      settingsKey
    );
  };

  const handleReset = () => reset(() => setDimNotice(''));

  const handleResetSettings = () => {
    setMode('pixels');
    setWidth(origDims.w);
    setHeight(origDims.h);
    setWidthDraft(String(origDims.w));
    setHeightDraft(String(origDims.h));
    setPercent(50);
    setLockAspect(true);
    setDimNotice('');
  };

  const isUpscaling = origDims.w > 0 && origDims.h > 0 && (targetW > origDims.w || targetH > origDims.h);
  const outputIsLarger = Boolean(
    sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size * 1.1
  );

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
          title="Drop an image to resize by pixel or percentage"
          formatsLabel="PNG, JPG, WebP, SVG, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · Original ${origDims.w}×${origDims.h}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {(['pixels', 'percent'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                  className={`min-h-[40px] px-3.5 text-xs font-mono rounded-sm transition-colors ${
                    mode === m
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {m === 'pixels' ? 'By Pixels' : 'By Percentage'}
                </button>
              ))}
            </div>

            <span className="text-xs font-mono text-muted-foreground">
              Output: <strong className="text-foreground">{targetW}×{targetH} px</strong>
            </span>
          </div>

          {mode === 'pixels' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1">
                  <label htmlFor="resize-w" className="text-xs font-mono text-muted-foreground block">
                    Width (px)
                  </label>
                  <input
                    id="resize-w"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_DIM}
                    value={widthDraft}
                    onChange={(e) => setWidthDraft(e.target.value)}
                    onBlur={(e) => commitDimension('w', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDimension('w', e.currentTarget.value);
                      }
                    }}
                    className="w-full h-11 px-3 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="resize-h" className="text-xs font-mono text-muted-foreground block">
                    Height (px)
                  </label>
                  <input
                    id="resize-h"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_DIM}
                    value={heightDraft}
                    onChange={(e) => setHeightDraft(e.target.value)}
                    onBlur={(e) => commitDimension('h', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDimension('h', e.currentTarget.value);
                      }
                    }}
                    className="w-full h-11 px-3 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setLockAspect((prev) => !prev)}
                  className="h-11 col-span-2 sm:col-span-1"
                >
                  {lockAspect ? <Lock className="w-3.5 h-3.5 mr-1.5" /> : <Unlock className="w-3.5 h-3.5 mr-1.5" />}
                  {lockAspect ? 'Aspect Locked' : 'Free Aspect'}
                </Button>
              </div>
              {dimNotice && (
                <p className="text-xs font-mono text-amber-800 dark:text-amber-300">{dimNotice}</p>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="grid grid-cols-5 gap-1.5">
                {PERCENT_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={percent === p}
                    onClick={() => setPercent(p)}
                    className={`min-h-[40px] px-2 text-xs font-mono rounded border transition-colors ${
                      percent === p
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
              <input
                type="range"
                min={10}
                max={300}
                step={5}
                value={percent}
                onChange={(e) => setPercent(parseInt(e.target.value, 10))}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          )}

          <EstimatePanel
            items={[
              { label: 'Dimensions', value: estW > 0 ? `${estW}×${estH}` : '—' },
              {
                label: 'Scale',
                value: origDims.w > 0 ? `${Math.round((estW / origDims.w) * 100)}%` : '100%',
              },
              {
                label: 'Format',
                value: outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG',
              },
              { label: 'Aspect ratio', value: lockAspect || mode === 'percent' ? 'Locked' : 'Custom' },
            ]}
          />

          {isUpscaling && (
            <WarningBanner
              message={`Upscaling above ${origDims.w}×${origDims.h} increases file size without adding real detail.`}
            />
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={outputMime === fmt.id}
                  onClick={() => setOutputMime(fmt.id)}
                  className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                    outputMime === fmt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleResize}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Maximize2 className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Resizing...' : 'Resize Image'}
            </Button>
          </div>
        </div>
      )}

      {isResultStale && <StaleResultNotice />}

      {resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          {outputIsLarger && (
            <WarningBanner
              message={`Resized ${resultSnapshot.ext.toUpperCase()} (${formatBytes(resultSnapshot.size)}) is larger than the original (${formatBytes(sourceFile.size)}). Try WebP or JPG for a smaller file.`}
            />
          )}
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Resized preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() =>
                downloadBlob(
                  resultBlob,
                  `${stripExtension(sourceFile.name)}_${resultSnapshot.width}x${resultSnapshot.height}.${resultSnapshot.ext}`
                )
              }
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {resultSnapshot.ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageResizerTool;
