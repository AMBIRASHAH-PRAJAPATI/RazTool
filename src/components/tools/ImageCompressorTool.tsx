import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  downloadBlob,
  formatExtForMime,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useIsMobile } from '@/lib/useIsMobile';
import { useImageBatch } from '@/lib/useImageBatch';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { BatchImagePanel } from './BatchImagePanel';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const MAX_WIDTH_OPTIONS = [
  { label: 'Original', value: 0 },
  { label: '1920 px', value: 1920 },
  { label: '1280 px', value: 1280 },
  { label: '800 px', value: 800 },
];

const TARGET_KB_PRESETS = [50, 100, 200, 500];

const ImageCompressorTool = () => {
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

  const [compressMode, setCompressMode] = useState<'quality' | 'target'>('quality');
  const [quality, setQuality] = useState(0.75);
  const [targetKb, setTargetKb] = useState(200);
  const [maxWidth, setMaxWidth] = useState(0);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/webp');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

  const isBatch = batch.items.length > 0;
  const activeSettingsHash = `${compressMode}:${outputMime}:${
    compressMode === 'target'
      ? `${targetKb}kb`
      : outputMime === 'image/png'
        ? 'lossless'
        : quality.toFixed(2)
  }:${maxWidth}`;

  const settingsKey = isBatch
    ? `batch:${batch.items.map((i) => `${i.id}:${i.file.size}`).join('|')}:${activeSettingsHash}`
    : sourceFile
      ? `${sourceFile.name}:${sourceFile.size}:${activeSettingsHash}`
      : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
    batch.syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey, batch.syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp');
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

  const compressDraw = (
    img: HTMLImageElement,
    { createCanvas }: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }
  ) => {
    const scale = maxWidth > 0 && img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
    const { canvas, ctx } = createCanvas(targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas;
  };

  const effectiveTargetBytes =
    compressMode === 'target' && outputMime !== 'image/png' ? targetKb * 1024 : undefined;

  const handleCompress = () => {
    if (isBatch) {
      const ext = formatExtForMime(outputMime);
      return batch.runBatch({
        settingsKey,
        outputMime,
        quality,
        targetBytes: effectiveTargetBytes,
        zipName: `razwebtools_compressed_${batch.items.length}.zip`,
        filenameFor: (file) => `${stripExtension(file.name)}_compressed.${ext}`,
        draw: compressDraw,
      });
    }
    return exportImage(
      outputMime,
      quality,
      compressDraw,
      'Compression failed.',
      settingsKey,
      effectiveTargetBytes
    );
  };

  const handleResetSettings = () => {
    setCompressMode('quality');
    setQuality(0.75);
    setTargetKb(200);
    setMaxWidth(0);
    setOutputMime(sourceFile?.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp');
  };

  const handleReset = () => {
    batch.clearAll();
    reset();
  };

  const targetScale = maxWidth > 0 && dims.w > maxWidth ? maxWidth / dims.w : 1;
  const estW = dims.w > 0 ? Math.max(1, Math.round(dims.w * targetScale)) : 0;
  const estH = dims.h > 0 ? Math.max(1, Math.round(dims.h * targetScale)) : 0;
  const outputIsLarger = Boolean(sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size);
  const missedTarget = Boolean(
    effectiveTargetBytes && resultSnapshot && resultSnapshot.size > effectiveTargetBytes
  );
  const deltaPct =
    sourceFile && resultSnapshot
      ? Math.round(((sourceFile.size - resultSnapshot.size) / sourceFile.size) * 100)
      : 0;
  const activeError = isBatch ? batch.error : error;
  const busy = isBatch ? batch.processing : isProcessing;
  const hasFreshResult = Boolean(!isBatch && resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (compressMode !== 'quality' ? 1 : 0) +
    (maxWidth !== 0 ? 1 : 0) +
    (outputMime !== (sourceFile?.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp') ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">Max width</span>
            <HelpTooltip
              label="About max width"
              text="Scales down oversized photos before compressing them, making a big difference for phone camera shots."
            />
          </div>
          <SegmentedControl
            value={String(maxWidth)}
            onValueChange={(v) => setMaxWidth(Number(v))}
            ariaLabel="Max width"
            size="sm"
            options={MAX_WIDTH_OPTIONS.map((opt) => ({
              value: String(opt.value),
              label: opt.value === 0 ? 'Orig' : String(opt.value),
              disabled: busy,
            }))}
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Output format</span>
          <SegmentedControl
            value={outputMime}
            onValueChange={setOutputMime}
            ariaLabel="Output format"
            size="sm"
            options={[
              { value: 'image/webp', label: 'WEBP', disabled: busy },
              { value: 'image/jpeg', label: 'JPG', disabled: busy },
              { value: 'image/png', label: 'PNG', disabled: busy || compressMode === 'target' },
            ]}
          />
        </div>
      </div>

      {compressMode === 'target' && (
        <div className="space-y-2.5 pt-3 border-t border-border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="target-kb-input" className="text-xs font-semibold text-foreground">
              Target max KB
            </label>
            <NumberField
              id="target-kb-input"
              value={targetKb}
              onValueChange={setTargetKb}
              min={10}
              max={10240}
              step={25}
              unit="KB"
              ariaLabel="Target maximum KB"
              disabled={busy}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TARGET_KB_PRESETS.map((kb) => (
              <button
                key={kb}
                type="button"
                aria-pressed={targetKb === kb}
                disabled={busy}
                onClick={() => setTargetKb(kb)}
                className={`min-h-[36px] px-3 text-xs font-mono rounded-md border transition-colors ${
                  targetKb === kb
                    ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                    : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {kb} KB
              </button>
            ))}
          </div>
        </div>
      )}

      {modifiedCount > 0 && (
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={promoteInputRef}
        type="file"
        multiple
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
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
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            title="Drop 1 or multiple images to compress"
            formatsHint="JPG, PNG, WebP, GIF, BMP · quality or target KB"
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
              <div className="p-4 sm:p-5">
                <BatchImagePanel
                  items={batch.items}
                  results={batch.results}
                  zipBlob={batch.zipBlob}
                  zipFilename={batch.zipFilename}
                  processing={batch.processing}
                  progress={batch.progress}
                  isStale={batch.isStale}
                  accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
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
                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1 sm:flex-initial">
                      <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                        {sourceFile.name}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatBytes(sourceFile.size)} · {estW}×{estH} · {outputMime.split('/')[1]?.toUpperCase()}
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

                      <CustomizeToggle
                        open={customizeOpen}
                        onToggle={() => setCustomizeOpen((v) => !v)}
                        controlsId="img-compress-customize"
                        modifiedCount={modifiedCount}
                        className="ml-auto sm:ml-0"
                      />

                      {hasFreshResult && resultBlob && resultSnapshot ? (
                        <Button
                          type="button"
                          onClick={() => {
                            downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_compressed.${resultSnapshot.ext}`);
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
                          onClick={handleCompress}
                          className="w-full sm:w-auto sm:min-w-[144px]"
                        >
                          {!busy && <Minimize2 className="size-4" />}
                          {compressMode === 'target' ? `Compress ≤ ${targetKb} KB` : 'Compress'}
                        </Button>
                      )}
                    </div>
                  </div>

                  {!isMobile && (
                    <CollapsiblePanel open={customizeOpen} id="img-compress-customize">
                      <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                        {customizeFields}
                      </div>
                    </CollapsiblePanel>
                  )}
                  {isMobile && (
                    <AppDrawer
                      open={customizeOpen}
                      onOpenChange={setCustomizeOpen}
                      title="Customize compression"
                      description="Set max width, output format, or target KB."
                    >
                      {customizeFields}
                    </AppDrawer>
                  )}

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
                <SegmentedControl
                  value={compressMode}
                  onValueChange={(m) => {
                    setCompressMode(m);
                    if (m === 'target' && outputMime === 'image/png') setOutputMime('image/webp');
                  }}
                  ariaLabel="Compression mode"
                  size="sm"
                  options={[
                    { value: 'quality', label: 'Quality (%)', disabled: busy },
                    { value: 'target', label: 'Target KB', disabled: busy },
                  ]}
                />

                {compressMode === 'quality' ? (
                  <SliderField
                    label="Quality"
                    value={Math.round(quality * 100)}
                    formatValue={(v) => (outputMime === 'image/png' ? 'Lossless' : `${v}%`)}
                    min={10}
                    max={95}
                    step={5}
                    disabled={outputMime === 'image/png' || busy}
                    onValueChange={(v) => setQuality(v / 100)}
                  />
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs font-mono text-muted-foreground tabular-nums">
                    <span>Budget</span>
                    <strong className="text-foreground">≤ {targetKb} KB</strong>
                  </div>
                )}
              </div>

              {isBatch && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CustomizeToggle
                    open={customizeOpen}
                    onToggle={() => setCustomizeOpen((v) => !v)}
                    controlsId="img-compress-batch-customize"
                    modifiedCount={modifiedCount}
                  />
                  <Button
                    type="button"
                    loading={busy}
                    disabled={busy}
                    onClick={handleCompress}
                    className="w-full sm:w-auto sm:min-w-[180px]"
                  >
                    {!busy && <Minimize2 className="size-4" />}
                    Compress {batch.items.length} (ZIP)
                  </Button>
                </div>
              )}

              {isBatch && !isMobile && (
                <CollapsiblePanel open={customizeOpen} id="img-compress-batch-customize">
                  <div className="pt-3 border-t border-border-subtle">{customizeFields}</div>
                </CollapsiblePanel>
              )}
              {isBatch && isMobile && (
                <AppDrawer
                  open={customizeOpen}
                  onOpenChange={setCustomizeOpen}
                  title="Customize compression"
                  description="Set max width, output format, or target KB."
                >
                  {customizeFields}
                </AppDrawer>
              )}

              {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Settings changed. Compress again to update the download.
                </p>
              )}
              {activeError && (
                <ToolErrorBanner
                  message={activeError}
                  onRetry={() => (isBatch ? batch.setError('') : setError(''))}
                />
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
                    <p className="text-sm font-semibold text-foreground">
                      {deltaPct >= 0 ? `${deltaPct}% smaller` : `${Math.abs(deltaPct)}% larger`}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {formatBytes(sourceFile.size)} → {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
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
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_compressed.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {missedTarget && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Smallest size at {resultSnapshot.width}×{resultSnapshot.height} is {formatBytes(resultSnapshot.size)} (above {targetKb} KB). Lower Max width under Customize.</span>
                </p>
              )}
              {outputIsLarger && !missedTarget && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Output ({formatBytes(resultSnapshot.size)}) is larger than original. Lower Quality, reduce Max width, or pick WebP.</span>
                </p>
              )}
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Compressed preview" className="max-h-[260px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={busy}
            title={isBatch ? 'Compressing images…' : 'Compressing image…'}
            progress={isBatch && batch.progress.total > 0 ? Math.round((batch.progress.done / batch.progress.total) * 100) : null}
            stage="process"
            detail={isBatch ? `${batch.progress.done} of ${batch.progress.total} done` : 'Optimizing locally in browser'}
          />
        </div>
      )}
    </div>
  );
};

export default ImageCompressorTool;
