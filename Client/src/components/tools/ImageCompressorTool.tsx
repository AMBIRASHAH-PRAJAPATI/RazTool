import { useEffect, useState } from 'react';
import { Download, Minimize2 } from 'lucide-react';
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

const MAX_WIDTH_OPTIONS = [
  { label: 'Original', value: 0 },
  { label: '1920 px', value: 1920 },
  { label: '1280 px', value: 1280 },
  { label: '800 px', value: 800 },
];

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
  const [quality, setQuality] = useState(0.75);
  const [maxWidth, setMaxWidth] = useState(0);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/webp');

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}:${maxWidth}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp');
    });

  const handleCompress = () =>
    exportImage(
      outputMime,
      quality,
      (img, { createCanvas }) => {
        const scale = maxWidth > 0 && img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
        const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
        const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
        const { canvas, ctx } = createCanvas(targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        return canvas;
      },
      'Compression failed.',
      settingsKey
    );

  const handleResetSettings = () => {
    setQuality(0.75);
    setMaxWidth(0);
    setOutputMime(sourceFile?.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp');
  };

  const handleReset = () => reset();

  const targetScale = maxWidth > 0 && dims.w > maxWidth ? maxWidth / dims.w : 1;
  const estW = dims.w > 0 ? Math.max(1, Math.round(dims.w * targetScale)) : 0;
  const estH = dims.h > 0 ? Math.max(1, Math.round(dims.h * targetScale)) : 0;
  const outputIsLarger = Boolean(sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size);

  const deltaPct =
    sourceFile && resultSnapshot
      ? Math.round(((sourceFile.size - resultSnapshot.size) / sourceFile.size) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to compress locally"
          formatsLabel="JPG, PNG, WebP, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-md bg-background border border-border space-y-2.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Quality</span>
                <span className="font-semibold text-foreground">
                  {outputMime === 'image/png' ? 'Lossless (PNG)' : `${Math.round(quality * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.95}
                step={0.05}
                disabled={outputMime === 'image/png'}
                value={quality}
                onChange={(e) => setQuality(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
              />
              <p className="text-[11px] text-muted-foreground">
                WebP and JPG support lossy compression. PNG exports lossless; use WebP or Max Width to shrink PNGs.
              </p>
            </div>

            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Max width</span>
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
                  {MAX_WIDTH_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={maxWidth === opt.value}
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
                      onClick={() => setOutputMime(fmt.id)}
                      className={`min-h-[38px] px-3 py-1 text-xs font-mono rounded-sm transition-colors ${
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
                label: 'Dimensions',
                value: dims.w > 0 ? `${estW}×${estH}` : '—',
              },
              {
                label: 'Compression',
                value: outputMime === 'image/png' ? 'Lossless PNG' : `Lossy ${Math.round(quality * 100)}%`,
              },
              {
                label: 'Source size',
                value: formatBytes(sourceFile.size),
              },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleCompress}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Minimize2 className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Compressing...' : 'Compress Image'}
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
          <p className="text-xs font-mono text-muted-foreground">
            Original: {formatBytes(sourceFile.size)} → Compressed: {formatBytes(resultSnapshot.size)}{' '}
            <span className="font-semibold text-foreground">
              ({deltaPct >= 0 ? `${deltaPct}% smaller` : `${Math.abs(deltaPct)}% larger`})
            </span>
          </p>
          {outputIsLarger && (
            <WarningBanner
              message={`Compressed file (${formatBytes(resultSnapshot.size)}) ended up larger than the original (${formatBytes(sourceFile.size)}). Lower Quality, set Max width, or pick WebP.`}
            />
          )}
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Compressed preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <EstimatePanel
            items={[
              {
                label: 'Format',
                value: outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG',
              },
              {
                label: 'Dimensions',
                value: dims.w > 0 ? `${estW}×${estH}` : '—',
              },
              {
                label: 'Compression',
                value: outputMime === 'image/png' ? 'Lossless PNG' : `Lossy ${Math.round(quality * 100)}%`,
              },
              {
                label: 'Source size',
                value: formatBytes(sourceFile.size),
              },
            ]}
          />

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
