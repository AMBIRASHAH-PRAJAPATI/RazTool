import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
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

const normalizeAngle = (deg: number) => {
  let a = Math.round(deg);
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
};

const snapAngle15 = (deg: number) => normalizeAngle(Math.round(deg / 15) * 15);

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
  const [isRotating, setIsRotating] = useState(false);

  const previewRef = useRef<HTMLDivElement | null>(null);

  const isFreeAngle = Math.abs(rotation % 90) !== 0;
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

  const updateRotationFromPointer = (clientX: number, clientY: number, snap: boolean) => {
    const el = previewRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const raw = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
    setRotation(snap ? snapAngle15(raw) : normalizeAngle(raw));
  };

  const handleRotatePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsRotating(true);
    updateRotationFromPointer(e.clientX, e.clientY, e.shiftKey);
  };

  const handleRotatePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!isRotating) return;
    e.stopPropagation();
    updateRotationFromPointer(e.clientX, e.clientY, e.shiftKey);
  };

  const handleRotatePointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsRotating(false);
  };

  const handleStageKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 15 : 1;
    if (e.key === 'ArrowLeft' || e.key === '[') {
      e.preventDefault();
      setRotation((r) => normalizeAngle(r - step));
    } else if (e.key === 'ArrowRight' || e.key === ']') {
      e.preventDefault();
      setRotation((r) => normalizeAngle(r + step));
    }
  };

  const handleExport = async () => {
    const usePng = circleCrop || cornerRadius > 0 ? 'image/png' : outputMime;
    const blob = await exportImage(
      usePng,
      0.92,
      (img) => {
        const rad = (rotation * Math.PI) / 180;
        const absCos = Math.abs(Math.cos(rad));
        const absSin = Math.abs(Math.sin(rad));
        const rotW = Math.max(1, Math.round(img.naturalWidth * absCos + img.naturalHeight * absSin));
        const rotH = Math.max(1, Math.round(img.naturalWidth * absSin + img.naturalHeight * absCos));

        const contentW = circleCrop ? Math.min(img.naturalWidth, img.naturalHeight) : rotW;
        const contentH = circleCrop ? Math.min(img.naturalWidth, img.naturalHeight) : rotH;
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

  const handleReset = () =>
    reset(() => {
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      setCircleCrop(false);
      setCornerRadius(0);
      setBorderSize(0);
    });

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

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <RotateCw className="w-3.5 h-3.5" />
                Drag top handle to rotate (hold Shift to snap 15°)
              </span>
              <span>
                {rotation}°{flipH ? ' · Flip H' : ''}{flipV ? ' · Flip V' : ''}
              </span>
            </div>

            <div className="flex justify-center bg-secondary/40 rounded-md px-4 py-12 overflow-hidden">
              <div
                ref={previewRef}
                tabIndex={0}
                onKeyDown={handleStageKeyDown}
                role="application"
                aria-label="Interactive rotate preview. Use Left/Right arrow keys or [ and ] to rotate; hold Shift for 15 degree steps."
                style={{
                  transform: `rotate(${rotation}deg)`,
                }}
                className={`relative inline-flex items-center justify-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isRotating ? '' : 'transition-transform duration-100'
                }`}
              >
                <button
                  type="button"
                  onPointerDown={handleRotatePointerDown}
                  onPointerMove={handleRotatePointerMove}
                  onPointerUp={handleRotatePointerUp}
                  onPointerCancel={handleRotatePointerUp}
                  title="Drag to rotate image"
                  aria-label="Drag to rotate image"
                  className="absolute -top-9 left-1/2 -translate-x-1/2 z-10 w-8 h-8 rounded-full bg-background/95 border border-primary text-foreground shadow-sm flex items-center justify-center cursor-grab active:cursor-grabbing touch-none hover:bg-primary hover:text-primary-foreground transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
                <span
                  aria-hidden="true"
                  className="absolute -top-2 left-1/2 -translate-x-1/2 w-px h-2 bg-primary/80 pointer-events-none"
                />

                <div
                  style={{
                    borderRadius: circleCrop ? '9999px' : `${cornerRadius}px`,
                    border: borderSize > 0 ? `${Math.min(20, borderSize)}px solid ${borderColor}` : undefined,
                  }}
                  className={`overflow-hidden flex items-center justify-center ring-1 ${
                    isRotating ? 'ring-primary' : 'ring-dashed ring-foreground/30'
                  } ${circleCrop ? 'w-[220px] h-[220px] aspect-square' : 'max-h-[240px]'}`}
                >
                  <img
                    src={previewUrl}
                    alt="Transform preview"
                    draggable={false}
                    style={{
                      transform: `scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
                    }}
                    className={
                      circleCrop
                        ? 'w-full h-full object-cover pointer-events-none'
                        : 'max-h-[240px] w-auto block pointer-events-none'
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[38px]"
              onClick={() => setRotation((r) => normalizeAngle(r - 90))}
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Rotate -90°
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[38px]"
              onClick={() => setRotation((r) => normalizeAngle(r + 90))}
            >
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              Rotate +90°
            </Button>
            <Button
              type="button"
              size="sm"
              variant={flipH ? 'default' : 'outline'}
              aria-pressed={flipH}
              className="min-h-[38px]"
              onClick={() => setFlipH((f) => !f)}
            >
              <FlipHorizontal className="w-3.5 h-3.5 mr-1.5" />
              Flip H
            </Button>
            <Button
              type="button"
              size="sm"
              variant={flipV ? 'default' : 'outline'}
              aria-pressed={flipV}
              className="min-h-[38px]"
              onClick={() => setFlipV((f) => !f)}
            >
              <FlipVertical className="w-3.5 h-3.5 mr-1.5" />
              Flip V
            </Button>
            <Button
              type="button"
              size="sm"
              variant={circleCrop ? 'default' : 'outline'}
              aria-pressed={circleCrop}
              className="min-h-[38px]"
              onClick={() => setCircleCrop((c) => !c)}
            >
              <Circle className="w-3.5 h-3.5 mr-1.5" />
              Round Profile Avatar
            </Button>
          </div>

          <div className="p-3 rounded-md bg-background border border-border space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs font-mono">
              <span className="text-muted-foreground">Free rotation</span>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">{rotation}°</span>
                {rotation !== 0 && (
                  <button
                    type="button"
                    onClick={() => setRotation(0)}
                    className="px-2 py-0.5 text-[11px] rounded border border-border bg-card text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            <input
              type="range"
              min={-180}
              max={180}
              step={1}
              value={rotation}
              aria-label="Rotation angle in degrees"
              onChange={(e) => setRotation(parseInt(e.target.value, 10))}
              className="w-full accent-lime-600 cursor-pointer"
            />
            {isFreeAngle && effectiveMime === 'image/jpeg' && (
              <p className="text-[11px] font-mono text-muted-foreground">
                JPG fills rotated corner gaps with white. Choose PNG or WebP to keep them transparent.
              </p>
            )}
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
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-muted-foreground">Border / padding ({borderSize}px)</span>
                <input
                  type="color"
                  value={borderColor}
                  aria-label="Border color"
                  onChange={(e) => setBorderColor(e.target.value)}
                  className="h-8 w-10 p-0.5 bg-card border border-border rounded cursor-pointer"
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

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => {
                const lockedToPng = (circleCrop || cornerRadius > 0) && fmt.id !== 'image/png';
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    disabled={lockedToPng}
                    aria-pressed={effectiveMime === fmt.id}
                    onClick={() => setOutputMime(fmt.id)}
                    className={`min-h-[36px] px-3 py-1.5 text-xs font-mono rounded-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      effectiveMime === fmt.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleExport}
              className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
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
