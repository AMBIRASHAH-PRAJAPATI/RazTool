import { useEffect, useState } from 'react';
import { Crop, Download, RotateCcw } from 'lucide-react';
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

type AspectPreset = 'free' | '1:1' | '16:9' | '9:16' | '4:5';

const ASPECT_RATIOS: Record<AspectPreset, number | null> = {
  free: null,
  '1:1': 1,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '4:5': 4 / 5,
};

const ImageCropperTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [preset, setPreset] = useState<AspectPreset>('free');
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 100, h: 100 });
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

  const applyPreset = (nextPreset: AspectPreset, imgW: number, imgH: number) => {
    setPreset(nextPreset);
    const ratio = ASPECT_RATIOS[nextPreset];
    if (!ratio) {
      setCrop({
        x: Math.round(imgW * 0.1),
        y: Math.round(imgH * 0.1),
        w: Math.max(1, Math.round(imgW * 0.8)),
        h: Math.max(1, Math.round(imgH * 0.8)),
      });
      return;
    }
    let w = imgW;
    let h = Math.round(w / ratio);
    if (h > imgH) {
      h = imgH;
      w = Math.round(h * ratio);
    }
    setCrop({
      x: Math.max(0, Math.round((imgW - w) / 2)),
      y: Math.max(0, Math.round((imgH - h) / 2)),
      w: Math.max(1, w),
      h: Math.max(1, h),
    });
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
      const imgDims = { w: img.naturalWidth, h: img.naturalHeight };
      setDims(imgDims);
      applyPreset('free', imgDims.w, imgDims.h);
      if (file.type === 'image/jpeg') setOutputMime('image/jpeg');
      else if (file.type === 'image/webp') setOutputMime('image/webp');
      else setOutputMime('image/png');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load image.');
    }
  };

  const updateCropField = (field: 'x' | 'y' | 'w' | 'h', val: number) => {
    const clean = Math.max(field === 'w' || field === 'h' ? 1 : 0, Math.round(val || 0));
    setCrop((prev) => {
      const next = { ...prev, [field]: clean };
      next.x = Math.min(next.x, Math.max(0, dims.w - 1));
      next.y = Math.min(next.y, Math.max(0, dims.h - 1));
      next.w = Math.min(next.w, Math.max(1, dims.w - next.x));
      next.h = Math.min(next.h, Math.max(1, dims.h - next.y));
      return next;
    });
  };

  const handleCrop = async () => {
    if (!sourceFile) return;
    setError('');
    setIsProcessing(true);
    clearResult();
    let tempUrl = '';
    try {
      const { img, url } = await loadImageElement(sourceFile);
      tempUrl = url;
      const canvas = document.createElement('canvas');
      canvas.width = crop.w;
      canvas.height = crop.h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, crop.w, crop.h);
      }
      ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
      const blob = await canvasToBlob(canvas, outputMime, 0.92);
      setResultBlob(blob);
      setResultUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Crop failed.');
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
    setDims({ w: 0, h: 0 });
    setError('');
  };

  const ext = formatExtForMime(outputMime);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
          title="Drop an image to crop locally"
          formatsLabel="PNG, JPG, WebP, SVG, GIF"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && dims.w > 0 && (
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
            <div className="relative inline-block overflow-hidden rounded border border-border">
              <img src={previewUrl} alt="Crop preview" className="max-h-[300px] w-auto block" />
              <div
                className="absolute border-2 border-lime-400 bg-lime-400/15 pointer-events-none"
                style={{
                  left: `${(crop.x / dims.w) * 100}%`,
                  top: `${(crop.y / dims.h) * 100}%`,
                  width: `${(crop.w / dims.w) * 100}%`,
                  height: `${(crop.h / dims.h) * 100}%`,
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(['free', '1:1', '16:9', '9:16', '4:5'] as AspectPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => applyPreset(p, dims.w, dims.h)}
                className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                  preset === p
                    ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {p === 'free' ? 'Free' : p}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {([
              { key: 'x', label: 'X (px)', value: crop.x },
              { key: 'y', label: 'Y (px)', value: crop.y },
              { key: 'w', label: 'Width (px)', value: crop.w },
              { key: 'h', label: 'Height (px)', value: crop.h },
            ] as const).map((f) => (
              <div key={f.key} className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">{f.label}</label>
                <input
                  type="number"
                  min={f.key === 'w' || f.key === 'h' ? 1 : 0}
                  value={f.value}
                  onChange={(e) => updateCropField(f.key, parseInt(e.target.value, 10))}
                  className="w-full h-9 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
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
              onClick={handleCrop}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Crop className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Cropping...' : 'Crop Image'}
            </Button>
          </div>
        </div>
      )}

      {resultBlob && resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${ext.toUpperCase()} · ${crop.w}×${crop.h}`}
            sizeBytes={resultBlob.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Cropped preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_cropped.${ext}`)}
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

export default ImageCropperTool;
