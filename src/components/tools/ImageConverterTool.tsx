import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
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
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const ImageConverterTool = () => {
  const {
    sourceFile,
    previewUrl,
    dims,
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

  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/jpeg');
  const [quality, setQuality] = useState(0.9);

  const isBatch = batch.items.length > 0;
  const settingsHash = `${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`;
  const settingsKey = isBatch
    ? `batch:${batch.items.map((i) => `${i.id}:${i.file.size}`).join('|')}:${settingsHash}`
    : sourceFile
      ? `${sourceFile.name}:${sourceFile.size}:${settingsHash}`
      : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
    batch.syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey, batch.syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/png' : 'image/jpeg');
    });

  const handleFilesSelected = (files: File[]) => {
    reset();
    batch.addFiles(files);
  };

  const promoteToBatch = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    if (sourceFile) {
      reset();
      batch.addFiles([sourceFile, ...picked]);
    } else {
      batch.addFiles(picked);
    }
  };

  const convertDraw = (
    img: HTMLImageElement,
    { createCanvas }: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }
  ) => {
    const w = img.naturalWidth || dims.w;
    const h = img.naturalHeight || dims.h;
    const { canvas, ctx } = createCanvas(w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  };

  const ext = formatExtForMime(outputMime);

  const handleConvert = () => {
    if (isBatch) {
      return batch.runBatch({
        settingsKey,
        outputMime,
        quality,
        zipName: `razwebtools_converted_${ext}_${batch.items.length}.zip`,
        filenameFor: (file) => `${stripExtension(file.name)}.${ext}`,
        draw: convertDraw,
      });
    }
    return exportImage(outputMime, quality, convertDraw, 'Conversion failed.', settingsKey);
  };

  const handleReset = () => {
    batch.clearAll();
    reset();
  };

  const lossyToPng = isBatch
    ? outputMime === 'image/png' &&
      batch.items.some((i) => i.file.type === 'image/jpeg' || i.file.type === 'image/webp')
    : Boolean(
        sourceFile &&
          outputMime === 'image/png' &&
          (sourceFile.type === 'image/jpeg' || sourceFile.type === 'image/webp')
      );
  const outputIsLarger = Boolean(
    sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size * 1.1
  );
  const activeError = isBatch ? batch.error : error;
  const busy = isBatch ? batch.processing : isProcessing;
  const hasFreshResult = Boolean(!isBatch && resultBlob && resultUrl && resultSnapshot && !isResultStale);

  return (
    <div className="space-y-4">
      <input
        ref={promoteInputRef}
        type="file"
        multiple
        accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
        className="hidden"
        onChange={(e) => {
          promoteToBatch(e.target.files);
          e.target.value = '';
        }}
      />

      {!sourceFile && !isBatch && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            multiple
            accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
            title="Drop 1 or multiple images to convert"
            formatsHint="PNG, JPG, WebP, SVG, GIF, BMP"
            limitHint="Max 50 MB each · up to 30 batch"
            onFiles={(files) => {
              if (files.length === 1) void handleFileSelected(files[0]);
              else if (files.length > 1) handleFilesSelected(files);
            }}
          />
          {activeError && (
            <ToolErrorBanner
              message={activeError}
              onRetry={() => (isBatch ? batch.setError('') : setError(''))}
            />
          )}
        </div>
      )}

      {(isBatch || (sourceFile && previewUrl)) && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={busy || undefined}
            aria-hidden={busy || undefined}
            className="divide-y divide-border-subtle"
          >
            {isBatch ? (
              <div className="p-4 sm:p-5 space-y-4">
                <BatchImagePanel
                  items={batch.items}
                  results={batch.results}
                  zipBlob={batch.zipBlob}
                  zipFilename={batch.zipFilename}
                  processing={batch.processing}
                  progress={batch.progress}
                  isStale={batch.isStale}
                  accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
                  onAddFiles={batch.addFiles}
                  onRemoveItem={batch.removeItem}
                  onReorderItem={batch.reorderItem}
                  onClearAll={handleReset}
                />
              </div>
            ) : (
              sourceFile &&
              previewUrl && (
                <>
                  {/* Unified flat single-row toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1 sm:flex-initial">
                      <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                        {sourceFile.name}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatBytes(sourceFile.size)} · {dims.w}×{dims.h} → {ext.toUpperCase()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                      <div className="flex items-center gap-1">
                        <ActionTooltip label="Add images for batch">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label="Add images for batch ZIP"
                            disabled={busy}
                            onClick={() => promoteInputRef.current?.click()}
                          >
                            <FilePlus2 className="size-4" />
                          </Button>
                        </ActionTooltip>
                        <ActionTooltip label="Start over">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label="Start over"
                            disabled={busy}
                            onClick={handleReset}
                            className="text-muted-foreground hover:text-destructive-ink"
                          >
                            <RotateCcw className="size-4" />
                          </Button>
                        </ActionTooltip>
                      </div>

                      {hasFreshResult && resultBlob && resultSnapshot ? (
                        <Button
                          type="button"
                          onClick={() => {
                            downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}.${resultSnapshot.ext}`);
                            toast.success('Download started');
                          }}
                          className="w-full sm:w-auto sm:min-w-[144px]"
                        >
                          <CheckCircle2 className="size-4" />
                          Download {resultSnapshot.ext.toUpperCase()}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          loading={busy}
                          disabled={busy}
                          onClick={handleConvert}
                          className="w-full sm:w-auto sm:min-w-[144px]"
                        >
                          {!busy && <ArrowRightLeft className="size-4" />}
                          Convert to {ext.toUpperCase()}
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 bg-surface-sunken/55 flex justify-center">
                    <img
                      src={previewUrl}
                      alt="Source preview"
                      className="max-h-[260px] w-auto rounded border border-border-subtle bg-white shadow-sm object-contain"
                    />
                  </div>
                </>
              )
            )}

            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-foreground block">Target format</span>
                  <SegmentedControl
                    value={outputMime}
                    onValueChange={setOutputMime}
                    ariaLabel="Target format"
                    size="sm"
                    options={[
                      { value: 'image/jpeg', label: 'JPG', disabled: busy },
                      { value: 'image/png', label: 'PNG', disabled: busy },
                      { value: 'image/webp', label: 'WEBP', disabled: busy },
                    ]}
                  />
                </div>

                <SliderField
                  label="Quality"
                  value={Math.round(quality * 100)}
                  formatValue={(v) => (outputMime === 'image/png' ? 'Lossless' : `${v}%`)}
                  min={20}
                  max={100}
                  step={5}
                  disabled={outputMime === 'image/png' || busy}
                  onValueChange={(v) => setQuality(v / 100)}
                />
              </div>

              {lossyToPng && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Converting JPG/WebP to lossless PNG usually increases file size without recovering lost detail.</span>
                </p>
              )}

              {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Format or quality changed. Convert again to update the download.
                </p>
              )}

              {activeError && (
                <ToolErrorBanner
                  message={activeError}
                  onRetry={() => (isBatch ? batch.setError('') : setError(''))}
                />
              )}

              {isBatch && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    loading={busy}
                    disabled={busy}
                    onClick={handleConvert}
                    className="w-full sm:w-auto sm:min-w-[180px]"
                  >
                    {!busy && <ArrowRightLeft className="size-4" />}
                    Convert {batch.items.length} to {ext.toUpperCase()} (ZIP)
                  </Button>
                </div>
              )}
            </div>
          </div>

          {hasFreshResult && resultBlob && resultUrl && resultSnapshot && sourceFile && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {stripExtension(sourceFile.name)}.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${resultSnapshot.ext.toUpperCase()}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${resultSnapshot.ext.toUpperCase()}`}
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {outputIsLarger && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    Output ({formatBytes(resultSnapshot.size)}) is larger than original ({formatBytes(sourceFile.size)}). Try WebP or lower quality.
                  </span>
                </p>
              )}
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Converted preview" className="max-h-[260px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={busy}
            title={isBatch ? 'Converting images…' : `Converting to ${ext.toUpperCase()}…`}
            progress={isBatch && batch.progress.total > 0 ? Math.round((batch.progress.done / batch.progress.total) * 100) : null}
            stage="process"
            detail={isBatch ? `${batch.progress.done} of ${batch.progress.total} done` : 'Encoding locally in browser'}
          />
        </div>
      )}
    </div>
  );
};

export default ImageConverterTool;
