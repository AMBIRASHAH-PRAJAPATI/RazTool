import { useEffect, useRef, useState } from 'react';
import { Download, SlidersHorizontal } from 'lucide-react';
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
  formatBytes,
} from './ToolWorkspaceShell';

type FilterPreset = 'normal' | 'bw' | 'sepia' | 'blur' | 'pixelate' | 'custom';

const ImageFiltersTool = () => {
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

  const [activePreset, setActivePreset] = useState<FilterPreset>('normal');
  const [grayscale, setGrayscale] = useState(0);
  const [sepia, setSepia] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [blur, setBlur] = useState(0);
  const [pixelate, setPixelate] = useState(1);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${grayscale}:${sepia}:${brightness}:${contrast}:${saturate}:${blur}:${pixelate}:${outputMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const filterCss = `grayscale(${grayscale}%) sepia(${sepia}%) brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) blur(${blur}px)`;

  // Render exact preview using the same pixelate + filter pipeline as export
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewUrl) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const maxPreview = 720;
      const scale = Math.min(1, maxPreview / Math.max(w, h));
      const pw = Math.max(1, Math.round(w * scale));
      const ph = Math.max(1, Math.round(h * scale));
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, pw, ph);
      if (pixelate > 1) {
        const smallW = Math.max(1, Math.floor(w / pixelate));
        const smallH = Math.max(1, Math.floor(h / pixelate));
        const off = document.createElement('canvas');
        off.width = smallW;
        off.height = smallH;
        const offCtx = off.getContext('2d');
        if (!offCtx) return;
        offCtx.filter = filterCss;
        offCtx.drawImage(img, 0, 0, smallW, smallH);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, 0, 0, smallW, smallH, 0, 0, pw, ph);
      } else {
        ctx.imageSmoothingEnabled = true;
        ctx.filter = filterCss;
        ctx.drawImage(img, 0, 0, pw, ph);
      }
    };
    img.src = previewUrl;
    return () => {
      cancelled = true;
    };
  }, [previewUrl, filterCss, pixelate]);

  const applyPreset = (name: FilterPreset) => {
    setActivePreset(name);
    setGrayscale(name === 'bw' ? 100 : 0);
    setSepia(name === 'sepia' ? 100 : 0);
    setBrightness(100);
    setContrast(name === 'bw' ? 115 : 100);
    setSaturate(name === 'bw' ? 0 : 100);
    setBlur(name === 'blur' ? 6 : 0);
    setPixelate(name === 'pixelate' ? 14 : 1);
  };

  const handleFileSelected = (file: File) => selectFile(file);

  const handleApply = () =>
    exportImage(
      outputMime,
      0.92,
      (img, { createCanvas }) => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const { canvas, ctx } = createCanvas(w, h);

        if (pixelate > 1) {
          const smallW = Math.max(1, Math.floor(w / pixelate));
          const smallH = Math.max(1, Math.floor(h / pixelate));
          const off = document.createElement('canvas');
          off.width = smallW;
          off.height = smallH;
          const offCtx = off.getContext('2d');
          if (!offCtx) throw new Error('Canvas 2D context unavailable.');
          offCtx.filter = filterCss;
          offCtx.drawImage(img, 0, 0, smallW, smallH);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(off, 0, 0, smallW, smallH, 0, 0, w, h);
        } else {
          ctx.filter = filterCss;
          ctx.drawImage(img, 0, 0, w, h);
        }
        return canvas;
      },
      'Filter export failed.',
      settingsKey
    );

  const handleReset = () => reset(() => applyPreset('normal'));

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to apply B&W, Blur, Pixelate, or color filters"
          formatsLabel="PNG, JPG, WebP, GIF, BMP"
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
            onResetSettings={() => applyPreset('normal')}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-5 items-start">
            <div className="lg:sticky lg:top-24 flex justify-center bg-secondary/40 rounded-md p-3 border border-border">
              <canvas
                ref={previewCanvasRef}
                aria-label="Live filtered image preview"
                className="max-h-[340px] max-w-full w-auto h-auto rounded border border-border"
              />
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {([
                  { id: 'normal', label: 'Reset Normal' },
                  { id: 'bw', label: 'Black & White' },
                  { id: 'sepia', label: 'Sepia' },
                  { id: 'blur', label: 'Soft Blur' },
                  { id: 'pixelate', label: 'Pixelate' },
                ] as const).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={activePreset === p.id}
                    onClick={() => applyPreset(p.id)}
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                      activePreset === p.id
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-background border-border hover:border-foreground'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { label: 'Grayscale', val: grayscale, min: 0, max: 100, unit: '%', set: setGrayscale },
                  { label: 'Brightness', val: brightness, min: 50, max: 150, unit: '%', set: setBrightness },
                  { label: 'Contrast', val: contrast, min: 50, max: 150, unit: '%', set: setContrast },
                  { label: 'Saturation', val: saturate, min: 0, max: 200, unit: '%', set: setSaturate },
                  { label: 'Blur', val: blur, min: 0, max: 16, unit: 'px', set: setBlur },
                  { label: 'Pixelate', val: pixelate, min: 1, max: 32, unit: 'px', set: setPixelate },
                ].map((s) => (
                  <div key={s.label} className="p-3 rounded-md bg-background border border-border space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-muted-foreground">{s.label}</span>
                      <span className="font-semibold text-foreground">
                        {s.val}
                        {s.unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      value={s.val}
                      onChange={(e) => {
                        setActivePreset('custom');
                        s.set(parseInt(e.target.value, 10));
                      }}
                      className="w-full accent-lime-600 cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Dimensions', value: `${dims.w}×${dims.h}` },
              { label: 'Preset', value: activePreset.toUpperCase() },
              {
                label: 'Pixelate / Blur',
                value: `${pixelate > 1 ? `${pixelate}px` : 'Off'} / ${blur > 0 ? `${blur}px` : '0px'}`,
              },
              { label: 'Format', value: outputMime.split('/')[1]?.toUpperCase() || 'PNG' },
            ]}
          />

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
              onClick={handleApply}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <SlidersHorizontal className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Rendering...' : 'Apply & Export'}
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
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Filtered output" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_filtered.${resultSnapshot.ext}`)}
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

export default ImageFiltersTool;
