import { useEffect, useRef, useState } from 'react';
import { Download, Minimize2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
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
  const [targetKbDraft, setTargetKbDraft] = useState('200');
  const [maxWidth, setMaxWidth] = useState(0);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/webp');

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

  const commitTargetKb = (raw: string) => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) {
      setTargetKbDraft(String(targetKb));
      return;
    }
    const clean = Math.max(10, Math.min(10240, parsed));
    setTargetKb(clean);
    setTargetKbDraft(String(clean));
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
    setTargetKbDraft('200');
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

  return (
    <div className="space-y-5">
      {!sourceFile && !isBatch && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop 1 or multiple images to compress by quality or target KB (supports batch ZIP)"
          formatsLabel="JPG, PNG, WebP, GIF, BMP"
          maxSizeLabel="Max 50 MB per image (up to 30 images in batch)"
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
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
              onAddFiles={batch.addFiles}
              onRemoveItem={batch.removeItem}
              onReorderItem={batch.reorderItem}
              onClearAll={handleReset}
            />
          ) : (
            sourceFile &&
            previewUrl && (
              <>
                <ImageFileHeader
                  fileName={sourceFile.name}
                  metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}${
                    estW > 0 && estW < dims.w ? ` → ${estW}×${estH}` : ''
                  }`}
                  onReset={handleReset}
                  onResetSettings={handleResetSettings}
                  accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
                  onFileSelected={handleFileSelected}
                />

                <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                  <img src={previewUrl} alt="Source preview" className="max-h-[260px] w-auto rounded border border-border" />
                </div>
              </>
            )
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="grid grid-cols-2 gap-1 rounded border border-border bg-card p-1">
                {[
                  { id: 'quality' as const, label: 'Quality (%)' },
                  { id: 'target' as const, label: 'Target Size (KB)' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={compressMode === m.id}
                    disabled={busy}
                    onClick={() => {
                      setCompressMode(m.id);
                      if (m.id === 'target' && outputMime === 'image/png') {
                        setOutputMime('image/webp');
                      }
                    }}
                    className={`min-h-[36px] text-xs font-mono rounded-sm transition-colors ${
                      compressMode === m.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {compressMode === 'quality' ? (
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="text-muted-foreground inline-flex items-center gap-1">
                      <span>Quality</span>
                      <HelpTooltip
                        label="About image quality"
                        text="WebP and JPG support adjustable lossy compression. PNG exports without quality loss, so choose WebP or set a smaller Max width to shrink PNG files."
                      />
                    </span>
                    <span className="font-semibold text-foreground">
                      {outputMime === 'image/png' ? 'Lossless (PNG)' : `${Math.round(quality * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.95}
                    step={0.05}
                    disabled={outputMime === 'image/png' || busy}
                    value={quality}
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-4 gap-1.5">
                    {TARGET_KB_PRESETS.map((kb) => (
                      <button
                        key={kb}
                        type="button"
                        aria-pressed={targetKb === kb}
                        disabled={busy}
                        onClick={() => {
                          setTargetKb(kb);
                          setTargetKbDraft(String(kb));
                        }}
                        className={`min-h-[36px] text-xs font-mono rounded border transition-colors ${
                          targetKb === kb
                            ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                            : 'bg-card text-muted-foreground border-border hover:text-foreground'
                        }`}
                      >
                        {kb} KB
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1 shrink-0">
                      <label htmlFor="target-kb-input" className="text-xs font-mono text-muted-foreground">
                        Max KB:
                      </label>
                      <HelpTooltip
                        label="How Max KB works"
                        text="Automatically tests lower quality steps until the exported JPG or WebP fits under your target file size."
                      />
                    </div>
                    <input
                      id="target-kb-input"
                      type="number"
                      inputMode="numeric"
                      min={10}
                      max={10240}
                      disabled={busy}
                      value={targetKbDraft}
                      onChange={(e) => setTargetKbDraft(e.target.value)}
                      onBlur={(e) => commitTargetKb(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitTargetKb(e.currentTarget.value);
                        }
                      }}
                      className="w-full h-10 px-3 text-xs font-mono bg-card border border-border rounded-md"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  <span className="text-xs font-mono text-muted-foreground">Max width</span>
                  <HelpTooltip
                    label="About max width"
                    text="Scales down oversized photos before compressing them, which makes a big difference for large phone camera images."
                  />
                </div>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
                  {MAX_WIDTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={maxWidth === opt.value}
                      disabled={busy}
                      onClick={() => setMaxWidth(opt.value)}
                      className={`min-h-[38px] px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                        maxWidth === opt.value
                          ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                          : 'bg-card text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output format</span>
                <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-card p-1">
                  {([
                    { id: 'image/webp', label: 'WEBP' },
                    { id: 'image/jpeg', label: 'JPG' },
                    { id: 'image/png', label: 'PNG' },
                  ] as const).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      aria-pressed={outputMime === fmt.id}
                      disabled={busy || (compressMode === 'target' && fmt.id === 'image/png')}
                      onClick={() => setOutputMime(fmt.id)}
                      className={`min-h-[38px] px-3 py-1 text-xs font-mono rounded-sm transition-colors disabled:opacity-40 ${
                        outputMime === fmt.id
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <EstimatePanel
            items={[
              {
                label: 'Format',
                value: outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG',
              },
              {
                label: isBatch ? 'Max width' : 'Dimensions',
                value: isBatch ? (maxWidth > 0 ? `≤ ${maxWidth}px` : 'Original') : dims.w > 0 ? `${estW}×${estH}` : '—',
              },
              {
                label: 'Compression',
                value:
                  compressMode === 'target'
                    ? `Target ≤ ${targetKb} KB`
                    : outputMime === 'image/png'
                      ? 'Lossless PNG'
                      : `Lossy ${Math.round(quality * 100)}%`,
              },
              {
                label: isBatch ? 'Batch count' : 'Source size',
                value: isBatch
                  ? `${batch.items.length} ${batch.items.length === 1 ? 'image' : 'images'}`
                  : sourceFile
                    ? formatBytes(sourceFile.size)
                    : '—',
              },
            ]}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!isBatch && (
              <>
                <input
                  ref={promoteInputRef}
                  type="file"
                  multiple
                  accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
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
              onClick={handleCompress}
              className="w-full sm:w-auto sm:ml-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Minimize2 className="w-4 h-4 mr-1.5" />
              {busy
                ? 'Compressing...'
                : isBatch
                  ? `Compress ${batch.items.length} Images (ZIP)`
                  : compressMode === 'target'
                    ? `Compress ≤ ${targetKb} KB`
                    : 'Compress Image'}
            </Button>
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
          <p className="text-xs font-mono text-muted-foreground">
            Original: {formatBytes(sourceFile.size)} → Compressed: {formatBytes(resultSnapshot.size)}{' '}
            <span className="font-semibold text-foreground">
              ({deltaPct >= 0 ? `${deltaPct}% smaller` : `${Math.abs(deltaPct)}% larger`})
            </span>
          </p>
          {missedTarget && (
            <WarningBanner
              message={`Smallest size at ${resultSnapshot.width}×${resultSnapshot.height} is ${formatBytes(resultSnapshot.size)} (above ${targetKb} KB). Lower Max width (e.g. 1280 px or 800 px) to hit smaller KB targets.`}
            />
          )}
          {outputIsLarger && !missedTarget && (
            <WarningBanner
              message={`Compressed file (${formatBytes(resultSnapshot.size)}) ended up larger than the original (${formatBytes(sourceFile.size)}). Lower Quality, set Max width, or pick WebP.`}
            />
          )}
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Compressed preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_compressed.${resultSnapshot.ext}`)}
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

export default ImageCompressorTool;
