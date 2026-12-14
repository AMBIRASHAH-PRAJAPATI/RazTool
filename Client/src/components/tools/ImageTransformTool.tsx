import { useEffect, useState } from 'react';
import { Circle, Download, FlipHorizontal, FlipVertical, RotateCcw, RotateCw } from 'lucide-react';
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

const ImageTransformTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [circleCrop, setCircleCrop] = useState(false);
  const [cornerRadius, setCornerRadius] = useState(0);
  const [borderSize, setBorderSize] = useState(0);
  const [borderColor, setBorderColor] = useState('#ffffff');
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
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      setCircleCrop(false);
      setCornerRadius(0);
      setBorderSize(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load image.');
    }
  };

  const handleExport = async () => {
    if (!sourceFile) return;
    setError('');
    setIsProcessing(true);
    clearResult();
    let tempUrl = '';
    try {
      const { img, url } = await loadImageElement(sourceFile);
      tempUrl = url;

      const rad = ((rotation % 360) * Math.PI) / 180;
      const swap = Math.abs(rotation % 180) === 90;
      const rotW = swap ? img.naturalHeight : img.naturalWidth;
      const rotH = swap ? img.naturalWidth : img.naturalHeight;

      const contentW = circleCrop ? Math.min(rotW, rotH) : rotW;
      const contentH = circleCrop ? Math.min(rotW, rotH) : rotH;
      const totalW = contentW + borderSize * 2;
      const totalH = contentH + borderSize * 2;

      const canvas = document.createElement('canvas');
      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      const usePng = circleCrop || cornerRadius > 0 ? 'image/png' : outputMime;
      if (borderSize > 0) {
        ctx.fillStyle = borderColor;
        if (circleCrop) {
          ctx.beginPath();
          ctx.arc(totalW / 2, totalH / 2, totalW / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(0, 0, totalW, totalH);
        }
      } else if (usePng === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, totalW, totalH);
      }

      ctx.save();
      if (circleCrop) {
        ctx.beginPath();
        ctx.arc(totalW / 2, totalH / 2, contentW / 2, 0, Math.PI * 2);
        ctx.clip();
      } else if (cornerRadius > 0) {
        const r = Math.min(cornerRadius, contentW / 2, contentH / 2);
        const x = borderSize;
        const y = borderSize;
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + contentW - r, y);
        ctx.quadraticCurveTo(x + contentW, y, x + contentW, y + r);
        ctx.lineTo(x + contentW, y + contentH - r);
        ctx.quadraticCurveTo(x + contentW, y + contentH, x + contentW - r, y + contentH);
        ctx.lineTo(x + r, y + contentH);
        ctx.quadraticCurveTo(x, y + contentH, x, y + contentH - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
        ctx.clip();
      }

      ctx.translate(totalW / 2, totalH / 2);
      ctx.rotate(rad);
      ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      ctx.restore();

      const blob = await canvasToBlob(canvas, usePng, 0.92);
      setResultBlob(blob);
      setResultUrl(URL.createObjectURL(blob));
      if (usePng !== outputMime) setOutputMime(usePng);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Transform failed.');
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
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to rotate, flip, round corners, or add a border"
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

          <div className="flex justify-center bg-secondary/40 rounded-md p-4">
            <img
              src={previewUrl}
              alt="Transform preview"
              style={{
                transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
                borderRadius: circleCrop ? '9999px' : `${cornerRadius}px`,
                border: borderSize > 0 ? `${Math.min(20, borderSize)}px solid ${borderColor}` : undefined,
              }}
              className="max-h-[240px] w-auto transition-transform"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setRotation((r) => (r - 90) % 360)}>
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Rotate -90°
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setRotation((r) => (r + 90) % 360)}>
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              Rotate +90°
            </Button>
            <Button type="button" size="sm" variant={flipH ? 'default' : 'outline'} onClick={() => setFlipH((f) => !f)}>
              <FlipHorizontal className="w-3.5 h-3.5 mr-1.5" />
              Flip H
            </Button>
            <Button type="button" size="sm" variant={flipV ? 'default' : 'outline'} onClick={() => setFlipV((f) => !f)}>
              <FlipVertical className="w-3.5 h-3.5 mr-1.5" />
              Flip V
            </Button>
            <Button type="button" size="sm" variant={circleCrop ? 'default' : 'outline'} onClick={() => setCircleCrop((c) => !c)}>
              <Circle className="w-3.5 h-3.5 mr-1.5" />
              Round Profile Avatar
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-3 rounded-md bg-background border border-border space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Corner radius</span>
                <span>{circleCrop ? 'Circle' : `${cornerRadius}px`}</span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                disabled={circleCrop}
                value={cornerRadius}
                onChange={(e) => setCornerRadius(parseInt(e.target.value, 10))}
                className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
              />
            </div>

            <div className="p-3 rounded-md bg-background border border-border space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Border / padding ({borderSize}px)</span>
                <input
                  type="color"
                  value={borderColor}
                  onChange={(e) => setBorderColor(e.target.value)}
                  className="h-5 w-8 border border-border rounded cursor-pointer"
                />
              </div>
              <input
                type="range"
                min={0}
                max={80}
                value={borderSize}
                onChange={(e) => setBorderSize(parseInt(e.target.value, 10))}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleExport}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              {isProcessing ? 'Rendering...' : 'Apply & Export'}
            </Button>
          </div>
        </div>
      )}

      {resultBlob && resultUrl && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader formatLabel={ext.toUpperCase()} sizeBytes={resultBlob.size} onReset={handleReset} />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Transformed output" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_edited.${ext}`)}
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

export default ImageTransformTool;
