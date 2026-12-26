import { useEffect, useRef, useState } from 'react';
import { Download, Lock, Maximize2, Plus, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  formatExtForMime,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageBatch } from '@/lib/useImageBatch';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { BatchImagePanel } from './BatchImagePanel';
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

  const batch = useImageBatch();
  const promoteInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'pixels' | 'percent'>('pixels');
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [widthDraft, setWidthDraft] = useState('800');
  const [heightDraft, setHeightDraft] = useState('600');
  const [dimNotice, setDimNotice] = useState('');
  const [percent, setPercent] = useState(50);
  const [lockAspect, setLockAspect] = useState(true);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');

  const isBatch = batch.items.length > 0;
  const targetW =
    mode === 'percent' ? Math.max(1, Math.round((origDims.w * percent) / 100)) : width;
  const targetH =
    mode === 'percent' ? Math.max(1, Math.round((origDims.h * percent) / 100)) : height;

  const modeKey =
    mode === 'percent'
      ? `pct:${percent}`
      : `px:${width}x${height}:lock${lockAspect}`;
  const settingsKey = isBatch
    ? `batch:${batch.items.map((i) => `${i.id}:${i.file.size}`).join('|')}:${modeKey}:${outputMime}`
    : sourceFile
      ? `${sourceFile.name}:${sourceFile.size}:${targetW}x${targetH}:${outputMime}`
      : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
    batch.syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey, batch.syncSettingsKey]);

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

  const handleFilesSelected = (files: File[]) => {
    reset(() => setDimNotice(''));
    batch.addFiles(files);
  };

  const promoteToBatch = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    if (sourceFile) {
      reset(() => setDimNotice(''));
      batch.addFiles([sourceFile, ...picked]);
    } else {
      batch.addFiles(picked);
    }
  };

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
      if (!isBatch && lockAspect && origDims.w > 0) {
        const linkedH = Math.max(1, Math.min(MAX_DIM, Math.round((clean * origDims.h) / origDims.w)));
        setHeight(linkedH);
        setHeightDraft(String(linkedH));
      }
    } else {
      setHeight(clean);
      setHeightDraft(String(clean));
      if (!isBatch && lockAspect && origDims.h > 0) {
        const linkedW = Math.max(1, Math.min(MAX_DIM, Math.round((clean * origDims.w) / origDims.h)));
        setWidth(linkedW);
        setWidthDraft(String(linkedW));
      }
    }
  };

  const resizeDraw = (
    img: HTMLImageElement,
    { createCanvas }: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }
  ) => {
    const iw = img.naturalWidth || origDims.w || 1;
    const ih = img.naturalHeight || origDims.h || 1;
    let outW: number;
    let outH: number;
    if (mode === 'percent') {
      outW = Math.max(1, Math.min(MAX_DIM, Math.round((iw * percent) / 100)));
      outH = Math.max(1, Math.min(MAX_DIM, Math.round((ih * percent) / 100)));
    } else if (isBatch && lockAspect) {
      outW = Math.max(1, Math.min(MAX_DIM, width));
      outH = Math.max(1, Math.min(MAX_DIM, Math.round((outW * ih) / iw)));
    } else {
      outW = targetW;
      outH = targetH;
    }
    const { canvas, ctx } = createCanvas(outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, outW, outH);
    return canvas;
  };

  const handleResize = () => {
    if (!isBatch && (targetW > MAX_DIM || targetH > MAX_DIM)) {
      setError(`Maximum supported dimension is ${MAX_DIM} px.`);
      return;
    }
    if (isBatch) {
      const ext = formatExtForMime(outputMime);
      return batch.runBatch({
        settingsKey,
        outputMime,
        quality: 0.92,
        zipName: `raztool_resized_${batch.items.length}.zip`,
        filenameFor: (file) => `${stripExtension(file.name)}_resized.${ext}`,
        draw: resizeDraw,
      });
    }
    return exportImage(outputMime, 0.92, resizeDraw, 'Resize failed.', settingsKey);
  };

  const handleReset = () => {
    batch.clearAll();
    reset(() => setDimNotice(''));
  };

  const handleResetSettings = () => {
    setMode('pixels');
    setWidth(origDims.w || 800);
    setHeight(origDims.h || 600);
    setWidthDraft(String(origDims.w || 800));
    setHeightDraft(String(origDims.h || 600));
    setPercent(50);
    setLockAspect(true);
    setDimNotice('');
  };

  const isUpscaling =
    !isBatch && origDims.w > 0 && origDims.h > 0 && (targetW > origDims.w || targetH > origDims.h);
  const outputIsLarger = Boolean(
    sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size * 1.1
  );
  const activeError = isBatch ? batch.error : error;
  const busy = isBatch ? batch.processing : isProcessing;

  return (
    <div className="space-y-5">
      {!sourceFile && !isBatch && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
          title="Drop 1 or multiple images to resize by pixel or percentage (supports batch ZIP)"
          formatsLabel="PNG, JPG, WebP, SVG, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB per image (up to 30 images in batch)"
          onFileSelected={handleFileSelected}
          onFilesSelected={handleFilesSelected}
        />
      )}

      {activeError && (
        <ToolErrorBanner
          message={activeError}
          onRetry={() => (isBatch ? batch.setError('') : setError(''))}
        />
      )}

      {(isBatch || (sourceFile && previewUrl)) && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          {isBatch ? (
            <BatchImagePanel
              items={batch.items}
              results={batch.results}
              zipBlob={batch.zipBlob}
              zipFilename={batch.zipFilename}
              processing={batch.processing}
              progress={batch.progress}
              isStale={batch.isStale}
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
              onAddFiles={batch.addFiles}
              onRemoveItem={batch.removeItem}
              onReorderItem={batch.reorderItem}
              onClearAll={handleReset}
            />
          ) : (
            sourceFile && (
              <ImageFileHeader
                fileName={sourceFile.name}
                metaText={`${formatBytes(sourceFile.size)} · Original ${origDims.w}×${origDims.h}`}
                onReset={handleReset}
                onResetSettings={handleResetSettings}
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
                onFileSelected={handleFileSelected}
              />
            )
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {(['pixels', 'percent'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  disabled={busy}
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
              Output:{' '}
              <strong className="text-foreground">
                {isBatch
                  ? mode === 'percent'
                    ? `${percent}% per image`
                    : lockAspect
                      ? `${width}px wide (proportional)`
                      : `${width}×${height} px`
                  : `${targetW}×${targetH} px`}
              </strong>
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
                    disabled={busy}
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
                    Height (px) {isBatch && lockAspect ? '(auto)' : ''}
                  </label>
                  <input
                    id="resize-h"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_DIM}
                    disabled={busy || (isBatch && lockAspect)}
                    value={heightDraft}
                    onChange={(e) => setHeightDraft(e.target.value)}
                    onBlur={(e) => commitDimension('h', e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDimension('h', e.currentTarget.value);
                      }
                    }}
                    className="w-full h-11 px-3 text-sm font-mono bg-background border border-border rounded-md disabled:opacity-50"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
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
                    disabled={busy}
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
                disabled={busy}
                value={percent}
                onChange={(e) => setPercent(parseInt(e.target.value, 10))}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          )}

          <EstimatePanel
            items={[
              {
                label: isBatch ? 'Target size' : 'Dimensions',
                value: isBatch
                  ? mode === 'percent'
                    ? `${percent}% each`
                    : lockAspect
                      ? `${width}px wide`
                      : `${width}×${height}`
                  : targetW > 0
                    ? `${targetW}×${targetH}`
                    : '—',
              },
              {
                label: 'Scale',
                value: isBatch
                  ? mode === 'percent'
                    ? `${percent}%`
                    : 'Custom'
                  : origDims.w > 0
                    ? `${Math.round((targetW / origDims.w) * 100)}%`
                    : '100%',
              },
              {
                label: 'Format',
                value: outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG',
              },
              {
                label: isBatch ? 'Batch count' : 'Aspect ratio',
                value: isBatch
                  ? `${batch.items.length} images`
                  : lockAspect || mode === 'percent'
                    ? 'Locked'
                    : 'Custom',
              },
            ]}
          />

          {isUpscaling && (
            <WarningBanner
              message={`Upscaling above ${origDims.w}×${origDims.h} increases file size without adding real detail.`}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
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
                  disabled={busy}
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

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto justify-end">
              {!isBatch && (
                <>
                  <input
                    ref={promoteInputRef}
                    type="file"
                    multiple
                    accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="sr-only"
                    onChange={(e) => {
                      promoteToBatch(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => promoteInputRef.current?.click()}
                    className="min-h-[40px]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Add more for Batch ZIP
                  </Button>
                </>
              )}

              <Button
                type="button"
                disabled={busy}
                onClick={handleResize}
                className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                <Maximize2 className="w-4 h-4 mr-1.5" />
                {busy
                  ? 'Resizing...'
                  : isBatch
                    ? `Resize ${batch.items.length} Images (ZIP)`
                    : 'Resize Image'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && <StaleResultNotice />}

      {!isBatch && resultBlob && resultUrl && resultSnapshot && sourceFile && (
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
