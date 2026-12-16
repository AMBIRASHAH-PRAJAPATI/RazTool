import { useState } from 'react';
import { Download, Lock, Maximize2, Unlock } from 'lucide-react';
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
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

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
    selectFile,
    exportImage,
    reset,
  } = useImageWorkspace();
  const [mode, setMode] = useState<'pixels' | 'percent'>('pixels');
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [percent, setPercent] = useState(50);
  const [lockAspect, setLockAspect] = useState(true);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [resultDims, setResultDims] = useState({ w: 0, h: 0 });

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded, width: w, height: h }) => {
      setWidth(w);
      setHeight(h);
      if (loaded.type === 'image/jpeg') setOutputMime('image/jpeg');
      else if (loaded.type === 'image/webp') setOutputMime('image/webp');
      else setOutputMime('image/png');
    });

  const handleWidthChange = (nextW: number) => {
    const cleanW = Math.max(1, Math.min(8192, Math.round(nextW || 1)));
    setWidth(cleanW);
    if (lockAspect && origDims.w > 0) {
      setHeight(Math.max(1, Math.round((cleanW * origDims.h) / origDims.w)));
    }
  };

  const handleHeightChange = (nextH: number) => {
    const cleanH = Math.max(1, Math.min(8192, Math.round(nextH || 1)));
    setHeight(cleanH);
    if (lockAspect && origDims.h > 0) {
      setWidth(Math.max(1, Math.round((cleanH * origDims.w) / origDims.h)));
    }
  };

  const targetW =
    mode === 'percent' ? Math.max(1, Math.round((origDims.w * percent) / 100)) : width;
  const targetH =
    mode === 'percent' ? Math.max(1, Math.round((origDims.h * percent) / 100)) : height;

  const handleResize = () => {
    if (targetW > 8192 || targetH > 8192) {
      setError('Maximum supported dimension is 8192 px.');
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
        setResultDims({ w: targetW, h: targetH });
        return canvas;
      },
      'Resize failed.'
    );
  };

  const handleReset = () => reset();

  const ext = formatExtForMime(outputMime);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
          title="Drop an image to resize by pixel or percentage"
          formatsLabel="PNG, JPG, WebP, SVG, GIF"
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
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {(['pixels', 'percent'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="space-y-1">
                <label htmlFor="resize-w" className="text-xs font-mono text-muted-foreground block">
                  Width (px)
                </label>
                <input
                  id="resize-w"
                  type="number"
                  min={1}
                  max={8192}
                  value={width}
                  onChange={(e) => handleWidthChange(parseInt(e.target.value, 10))}
                  className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="resize-h" className="text-xs font-mono text-muted-foreground block">
                  Height (px)
                </label>
                <input
                  id="resize-h"
                  type="number"
                  min={1}
                  max={8192}
                  value={height}
                  onChange={(e) => handleHeightChange(parseInt(e.target.value, 10))}
                  className="w-full h-10 px-3 text-sm font-mono bg-background border border-border rounded-md"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLockAspect((prev) => !prev)}
                className="h-10"
              >
                {lockAspect ? <Lock className="w-3.5 h-3.5 mr-1.5" /> : <Unlock className="w-3.5 h-3.5 mr-1.5" />}
                {lockAspect ? 'Aspect Locked' : 'Free Aspect'}
              </Button>
            </div>
          ) : (
            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="flex flex-wrap gap-2">
                {PERCENT_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPercent(p)}
                    className={`px-3 py-1 text-xs font-mono rounded border transition-colors ${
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

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setOutputMime(fmt.id)}
                  className={`px-3 py-1.5 text-xs font-mono rounded-sm transition-colors ${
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
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Maximize2 className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Resizing...' : 'Resize Image'}
            </Button>
          </div>
        </div>
      )}

      {resultBlob && resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${ext.toUpperCase()} · ${resultDims.w}×${resultDims.h}`}
            sizeBytes={resultBlob.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Resized preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() =>
                downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_${resultDims.w}x${resultDims.h}.${ext}`)
              }
              className="bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageResizerTool;
