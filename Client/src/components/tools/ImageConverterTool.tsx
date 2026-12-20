import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  formatExtForMime,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/jpeg');
  const [quality, setQuality] = useState(0.9);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/png' : 'image/jpeg');
    });

  const handleConvert = () =>
    exportImage(
      outputMime,
      quality,
      (img, { createCanvas }) => {
        const w = img.naturalWidth || dims.w;
        const h = img.naturalHeight || dims.h;
        const { canvas, ctx } = createCanvas(w, h);
        ctx.drawImage(img, 0, 0, w, h);
        return canvas;
      },
      'Conversion failed.',
      settingsKey
    );

  const handleReset = () => reset();

  const ext = formatExtForMime(outputMime);
  const lossyToPng = Boolean(
    sourceFile && outputMime === 'image/png' && (sourceFile.type === 'image/jpeg' || sourceFile.type === 'image/webp')
  );
  const outputIsLarger = Boolean(
    sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size * 1.1
  );

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
          title="Drop an image to convert between PNG, JPG, and WebP"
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
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            accept="image/*,.png,.jpg,.jpeg,.webp,.svg,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={previewUrl} alt="Source preview" className="max-h-[260px] w-auto rounded border border-border" />
          </div>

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
                disabled={outputMime === 'image/png'}
                value={quality}
                onChange={(e) => setQuality(parseFloat(e.target.value))}
                className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
              />
            </div>
          </div>

          {lossyToPng && (
            <p className="text-[11px] font-mono text-muted-foreground">
              Converting a compressed JPG/WebP to lossless PNG usually produces a much larger file without recovering lost detail.
            </p>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleConvert}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ArrowRightLeft className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Converting...' : `Convert to ${ext.toUpperCase()}`}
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
            <div className="p-3 rounded-md border border-amber-500/40 bg-amber-500/10 flex items-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                Converted {resultSnapshot.ext.toUpperCase()} ({formatBytes(resultSnapshot.size)}) is larger than the original ({formatBytes(sourceFile.size)}). Try WebP or lower JPG quality for a smaller file.
              </span>
            </div>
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
