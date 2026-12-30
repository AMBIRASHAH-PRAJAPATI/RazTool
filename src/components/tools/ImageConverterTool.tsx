import { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Download, Plus } from 'lucide-react';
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

  return (
    <div className="space-y-5">
      {!sourceFile && !isBatch && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
          title="Drop 1 or multiple images to convert between PNG, JPG, and WebP"
          formatsLabel="PNG, JPG, WebP, SVG, GIF, BMP"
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
              accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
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
                  metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
                  onReset={handleReset}
                  accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
                  onFileSelected={handleFileSelected}
                />

                <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                  <img src={previewUrl} alt="Source preview" className="max-h-[260px] w-auto rounded border border-border" />
                </div>
              </>
            )
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Target format</span>
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                {([
                  { id: 'image/jpeg', label: 'JPG' },
                  { id: 'image/png', label: 'PNG' },
                  { id: 'image/webp', label: 'WEBP' },
                ] as const).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    aria-pressed={outputMime === fmt.id}
                    disabled={busy}
                    onClick={() => setOutputMime(fmt.id)}
                    className={`min-h-[40px] px-3.5 text-xs font-mono rounded-sm transition-colors ${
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

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Quality</span>
                <span className="font-semibold text-foreground">
                  {outputMime === 'image/png' ? 'Lossless' : `${Math.round(quality * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                disabled={outputMime === 'image/png' || busy}
                value={quality}
                onChange={(e) => setQuality(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
              />
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Format', value: ext.toUpperCase() },
              {
                label: isBatch ? 'Files' : 'Dimensions',
                value: isBatch ? `${batch.items.length} images` : dims.w > 0 ? `${dims.w}×${dims.h}` : '—',
              },
              {
                label: 'Encoding',
                value: outputMime === 'image/png' ? 'Lossless PNG' : `Quality ${Math.round(quality * 100)}%`,
              },
              {
                label: 'Source size',
                value: isBatch
                  ? formatBytes(batch.items.reduce((s, i) => s + i.file.size, 0))
                  : sourceFile
                    ? formatBytes(sourceFile.size)
                    : '—',
              },
            ]}
          />

          {lossyToPng && (
            <WarningBanner message="Converting compressed JPG/WebP images to lossless PNG usually produces larger files without recovering lost detail." />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!isBatch && (
              <>
                <input
                  ref={promoteInputRef}
                  type="file"
                  multiple
                  accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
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
              onClick={handleConvert}
              className="w-full sm:w-auto sm:ml-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ArrowRightLeft className="w-4 h-4 mr-1.5" />
              {busy
                ? 'Converting...'
                : isBatch
                  ? `Convert ${batch.items.length} Images to ${ext.toUpperCase()} (ZIP)`
                  : `Convert to ${ext.toUpperCase()}`}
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
          {outputIsLarger && (
            <WarningBanner
              message={`Converted ${resultSnapshot.ext.toUpperCase()} (${formatBytes(resultSnapshot.size)}) is larger than the original (${formatBytes(sourceFile.size)}). Try WebP or lower JPG quality for a smaller file.`}
            />
          )}
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Converted preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}.${resultSnapshot.ext}`)}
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

export default ImageConverterTool;
