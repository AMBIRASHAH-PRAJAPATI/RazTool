import { useEffect, useState } from 'react';
import { Circle, Download, FlipHorizontal, FlipVertical, RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  createOutputCanvas,
  downloadBlob,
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

const ImageTransformTool = () => {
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
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [circleCrop, setCircleCrop] = useState(false);
  const [cornerRadius, setCornerRadius] = useState(0);
  const [borderSize, setBorderSize] = useState(0);
  const [borderColor, setBorderColor] = useState('#ffffff');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');

  const effectiveMime = circleCrop || cornerRadius > 0 ? 'image/png' : outputMime;
  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${rotation}:${flipH}:${flipV}:${circleCrop}:${cornerRadius}:${borderSize}:${borderColor}:${effectiveMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, () => {
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      setCircleCrop(false);
      setCornerRadius(0);
      setBorderSize(0);
    });

  const handleExport = async () => {
    const usePng = circleCrop || cornerRadius > 0 ? 'image/png' : outputMime;
    const blob = await exportImage(
      usePng,
      0.92,
      (img) => {
        const rad = ((rotation % 360) * Math.PI) / 180;
        const swap = Math.abs(rotation % 180) === 90;
        const rotW = swap ? img.naturalHeight : img.naturalWidth;
        const rotH = swap ? img.naturalWidth : img.naturalHeight;

        const contentW = circleCrop ? Math.min(rotW, rotH) : rotW;
        const contentH = circleCrop ? Math.min(rotW, rotH) : rotH;
        const totalW = contentW + borderSize * 2;
        const totalH = contentH + borderSize * 2;

        const { canvas, ctx } = createOutputCanvas(
          totalW,
          totalH,
          borderSize === 0 && usePng === 'image/jpeg'
        );

        if (borderSize > 0) {
          ctx.fillStyle = borderColor;
          if (circleCrop) {
            ctx.beginPath();
            ctx.arc(totalW / 2, totalH / 2, totalW / 2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(0, 0, totalW, totalH);
          }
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
        return canvas;
      },
      'Transform failed.',
      settingsKey
    );
    if (blob && usePng !== outputMime) setOutputMime(usePng);
  };

  const handleReset = () => reset();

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
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-secondary/40 rounded-md p-4">
            <div
              style={{
                borderRadius: circleCrop ? '9999px' : `${cornerRadius}px`,
                border: borderSize > 0 ? `${Math.min(20, borderSize)}px solid ${borderColor}` : undefined,
              }}
              className={`overflow-hidden flex items-center justify-center ${
                circleCrop ? 'w-[220px] h-[220px] aspect-square' : 'max-h-[240px]'
              }`}
            >
              <img
                src={previewUrl}
                alt="Transform preview"
                style={{
                  transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
                }}
                className={
                  circleCrop
                    ? 'w-full h-full object-cover transition-transform'
                    : 'max-h-[240px] w-auto transition-transform block'
                }
              />
            </div>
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

      {isResultStale && <StaleResultNotice />}

      {resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Transformed output" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_edited.${resultSnapshot.ext}`)}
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

export default ImageTransformTool;
