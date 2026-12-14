import { useEffect, useState } from 'react';
import { Download, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  canvasToBlob,
  downloadBlob,
  formatExtForMime,
  loadImageElement,
  stripExtension,
  validateImageFile,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import {
  MediaDropzone,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const ImageFiltersTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [grayscale, setGrayscale] = useState(0);
  const [sepia, setSepia] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [blur, setBlur] = useState(0);
  const [pixelate, setPixelate] = useState(1);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = useState('');

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
  }, [previewUrl, resultUrl]);

  const clearResult = () => {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultUrl('');
    setResultBlob(null);
  };

  const applyPreset = (name: 'normal' | 'bw' | 'sepia' | 'blur' | 'pixelate') => {
    setGrayscale(name === 'bw' ? 100 : 0);
    setSepia(name === 'sepia' ? 100 : 0);
    setBrightness(100);
    setContrast(name === 'bw' ? 115 : 100);
    setSaturate(name === 'bw' ? 0 : 100);
    setBlur(name === 'blur' ? 6 : 0);
    setPixelate(name === 'pixelate' ? 14 : 1);
  };

  const handleFileSelected = async (file: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearResult();
    setError('');
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    try {
      const { img, url } = await loadImageElement(file);
      setSourceFile(file);
      setPreviewUrl(url);
      setDims({ w: img.naturalWidth, h: img.naturalHeight });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load image.');
    }
  };

  const filterCss = `grayscale(${grayscale}%) sepia(${sepia}%) brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) blur(${blur}px)`;

  const handleApply = async () => {
    if (!sourceFile) return;
    setError('');
    setIsProcessing(true);
    clearResult();
    let tempUrl = '';
    try {
      const { img, url } = await loadImageElement(sourceFile);
      tempUrl = url;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }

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

      const blob = await canvasToBlob(canvas, outputMime, 0.92);
      setResultBlob(blob);
      setResultUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Filter export failed.');
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearResult();
    setPreviewUrl('');
    setSourceFile(null);
    applyPreset('normal');
    setError('');
  };

  const ext = formatExtForMime(outputMime);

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
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div>
              <p className="text-sm font-mono font-semibold text-foreground">{sourceFile.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(sourceFile.size)} · {dims.w}×{dims.h}
              </p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleReset}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Change file
            </Button>
          </div>

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img
              src={previewUrl}
              alt="Filtered preview"
              style={{ filter: filterCss }}
              className="max-h-[260px] w-auto rounded border border-border"
            />
          </div>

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
                onClick={() => applyPreset(p.id)}
                className="px-3 py-1.5 text-xs font-mono rounded-md border border-border bg-background hover:border-foreground transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                  onChange={(e) => s.set(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            ))}
          </div>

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
              onClick={handleApply}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <SlidersHorizontal className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Rendering...' : 'Apply & Export'}
            </Button>
          </div>
        </div>
      )}

      {resultBlob && resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel={ext.toUpperCase()} sizeBytes={resultBlob.size} onReset={handleReset} />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Filtered output" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_filtered.${ext}`)}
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

export default ImageFiltersTool;
