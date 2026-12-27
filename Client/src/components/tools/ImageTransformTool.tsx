import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Circle, Download, FlipHorizontal, FlipVertical, RotateCcw, RotateCw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip } from '@/components/ui/tooltip';
import {
  createOutputCanvas,
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
  ImageFileHeader,
  MediaDropzone,
  PrecisionControlsMenu,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface TransformSnapshot {
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  circleCrop: boolean;
  cornerRadiusPct: number;
  borderPct: number;
  borderColor: string;
  strokePct: number;
  strokeColor: string;
  outputMime: ImageOutputMime;
}

const normalizeAngle = (deg: number) => {
  let a = Math.round(deg);
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
};

const snapAngle15 = (deg: number) => normalizeAngle(Math.round(deg / 15) * 15);

const snapCardinals = (deg: number) => {
  const a = normalizeAngle(deg);
  for (const target of [-180, -90, 0, 90, 180]) {
    if (Math.abs(a - target) <= 2) return target;
  }
  return a;
};

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius === 0) {
    ctx.rect(x, y, w, h);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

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
  const [cornerRadiusPct, setCornerRadiusPct] = useState(0);
  const [borderPct, setBorderPct] = useState(0);
  const [borderColor, setBorderColor] = useState('#ffffff');
  const [strokePct, setStrokePct] = useState(0);
  const [strokeColor, setStrokeColor] = useState('#141413');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [isRotating, setIsRotating] = useState(false);
  const [previewImgSize, setPreviewImgSize] = useState({ w: 0, h: 0 });

  const previewRef = useRef<HTMLDivElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);

  const history = useSnapshotHistory<TransformSnapshot>(
    () => ({
      rotation,
      flipH,
      flipV,
      circleCrop,
      cornerRadiusPct,
      borderPct,
      borderColor,
      strokePct,
      strokeColor,
      outputMime,
    }),
    (snap) => {
      setRotation(snap.rotation);
      setFlipH(snap.flipH);
      setFlipV(snap.flipV);
      setCircleCrop(snap.circleCrop);
      setCornerRadiusPct(snap.cornerRadiusPct);
      setBorderPct(snap.borderPct);
      setBorderColor(snap.borderColor);
      setStrokePct(snap.strokePct);
      setStrokeColor(snap.strokeColor);
      setOutputMime(snap.outputMime);
    }
  );

  useEffect(() => {
    const el = previewImgRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setPreviewImgSize({ w: el.clientWidth || rect.width, h: el.clientHeight || rect.height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [previewUrl, circleCrop]);

  const isFreeAngle = Math.abs(rotation % 90) !== 0;
  const effectiveMime = circleCrop || cornerRadiusPct > 0 ? 'image/png' : outputMime;
  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${rotation}:${flipH}:${flipV}:${circleCrop}:${cornerRadiusPct}:${borderPct}:${borderColor}:${strokePct}:${strokeColor}:${effectiveMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, () => {
      history.clearHistory();
      setRotation(0);
      setFlipH(false);
      setFlipV(false);
      setCircleCrop(false);
      setCornerRadiusPct(0);
      setBorderPct(0);
      setStrokePct(0);
    });

  const updateRotationFromPointer = (clientX: number, clientY: number, snap: boolean) => {
    const el = previewRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const raw = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
    history.commitGestureOnce();
    setRotation(snap ? snapAngle15(raw) : snapCardinals(raw));
  };

  const handleRotatePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    history.beginGesture();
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
    history.endGesture();
    setIsRotating(false);
  };

  const handleStageKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 15 : 1;
    if (e.key === 'ArrowLeft' || e.key === '[') {
      e.preventDefault();
      history.pushSnapshot();
      setRotation((r) => normalizeAngle(r - step));
    } else if (e.key === 'ArrowRight' || e.key === ']') {
      e.preventDefault();
      history.pushSnapshot();
      setRotation((r) => normalizeAngle(r + step));
    }
  };

  const handleExport = async () => {
    const usePng = circleCrop || cornerRadiusPct > 0 ? 'image/png' : outputMime;
    const blob = await exportImage(
      usePng,
      0.92,
      (img) => {
        const rad = (rotation * Math.PI) / 180;
        const absCos = Math.abs(Math.cos(rad));
        const absSin = Math.abs(Math.sin(rad));
        const srcW = img.naturalWidth;
        const srcH = img.naturalHeight;
        const minSide = Math.min(srcW, srcH);
        const borderPx = Math.round((minSide * borderPct) / 100);
        const strokePx = Math.round((minSide * strokePct) / 100);

        if (circleCrop) {
          const contentSide = minSide;
          const totalSide = contentSide + borderPx * 2 + strokePx * 2;
          const { canvas, ctx } = createOutputCanvas(totalSide, totalSide, false);

          if (borderPx > 0) {
            ctx.fillStyle = borderColor;
            ctx.beginPath();
            ctx.arc(totalSide / 2, totalSide / 2, totalSide / 2 - strokePx, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.save();
          ctx.beginPath();
          ctx.arc(totalSide / 2, totalSide / 2, contentSide / 2, 0, Math.PI * 2);
          ctx.clip();
          ctx.translate(totalSide / 2, totalSide / 2);
          ctx.rotate(rad);
          ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
          ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
          ctx.restore();

          if (strokePx > 0) {
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = strokePx;
            ctx.beginPath();
            ctx.arc(totalSide / 2, totalSide / 2, totalSide / 2 - strokePx / 2, 0, Math.PI * 2);
            ctx.stroke();
          }
          return canvas;
        }

        const innerR = Math.min((minSide * cornerRadiusPct) / 100, srcW / 2, srcH / 2);
        const padW = srcW + borderPx * 2;
        const padH = srcH + borderPx * 2;
        const cardW = padW + strokePx * 2;
        const cardH = padH + strokePx * 2;
        const padR = Math.min(innerR + borderPx, padW / 2, padH / 2);
        const totalW = Math.max(1, Math.round(cardW * absCos + cardH * absSin));
        const totalH = Math.max(1, Math.round(cardW * absSin + cardH * absCos));

        const { canvas, ctx } = createOutputCanvas(
          totalW,
          totalH,
          borderPx === 0 && strokePx === 0 && usePng === 'image/jpeg'
        );

        ctx.save();
        ctx.translate(totalW / 2, totalH / 2);
        ctx.rotate(rad);

        if (borderPx > 0) {
          ctx.fillStyle = borderColor;
          traceRoundedRect(ctx, -padW / 2, -padH / 2, padW, padH, padR);
          ctx.fill();
        }

        traceRoundedRect(ctx, -srcW / 2, -srcH / 2, srcW, srcH, innerR);
        ctx.save();
        ctx.clip();
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
        ctx.restore();

        if (strokePx > 0) {
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = strokePx;
          traceRoundedRect(
            ctx,
            -padW / 2 - strokePx / 2,
            -padH / 2 - strokePx / 2,
            padW + strokePx,
            padH + strokePx,
            padR + strokePx / 2
          );
          ctx.stroke();
        }
        ctx.restore();
        return canvas;
      },
      'Transform failed.',
      settingsKey
    );
    if (blob && usePng !== outputMime) setOutputMime(usePng);
  };

  const resetTransformFields = () => {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setCircleCrop(false);
    setCornerRadiusPct(0);
    setBorderPct(0);
    setStrokePct(0);
    setBorderColor('#ffffff');
    setStrokeColor('#141413');
    setOutputMime('image/png');
  };

  const handleResetSettings = () => {
    history.pushSnapshot();
    resetTransformFields();
  };

  const handleReset = () =>
    reset(() => {
      history.clearHistory();
      resetTransformFields();
    });

  const srcMinSide = Math.min(dims.w, dims.h);
  const actualCornerPx = Math.round((srcMinSide * cornerRadiusPct) / 100);
  const actualBorderPx = Math.round((srcMinSide * borderPct) / 100);
  const actualStrokePx = Math.round((srcMinSide * strokePct) / 100);
  const previewMinSide = circleCrop
    ? 220
    : Math.min(previewImgSize.w || 220, previewImgSize.h || 220);
  const previewInnerR = (previewMinSide * cornerRadiusPct) / 100;
  const previewBorderPx = (previewMinSide * borderPct) / 100;
  const previewStrokePx = (previewMinSide * strokePct) / 100;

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
              <div className="flex items-center gap-2">
                <ActionTooltip label="Undo">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Undo"
                    disabled={!history.canUndo || isProcessing}
                    onClick={history.undo}
                    className="min-h-[44px] min-w-[44px]"
                  >
                    <Undo2 className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Reset settings">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Reset settings"
                    disabled={isProcessing}
                    onClick={handleResetSettings}
                    className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
                <span className="hidden sm:inline">
                  Drag top handle to rotate (Shift snaps 15°)
                </span>
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <span>
                  {rotation}°{flipH ? ' · Flip H' : ''}{flipV ? ' · Flip V' : ''}
                </span>
                <PrecisionControlsMenu
                  label="Controls"
                  title="Fine Rotation"
                  disabled={isProcessing}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <label htmlFor="transform-angle-num" className="text-muted-foreground">
                        Angle (-180° to 180°)
                      </label>
                      <input
                        id="transform-angle-num"
                        type="number"
                        min={-180}
                        max={180}
                        value={rotation}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          if (Number.isFinite(parsed)) {
                            history.pushSnapshot();
                            setRotation(Math.max(-180, Math.min(180, parsed)));
                          }
                        }}
                        className="w-20 h-11 px-2 text-xs font-mono bg-background border border-border rounded-md"
                      />
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={rotation}
                      aria-label="Rotation angle in degrees"
                      onPointerDown={history.beginGesture}
                      onPointerUp={history.endGesture}
                      onPointerCancel={history.endGesture}
                      onBlur={history.endGesture}
                      onKeyDown={history.beginGesture}
                      onChange={(e) => {
                        history.commitGestureOnce();
                        setRotation(parseInt(e.target.value, 10));
                      }}
                      className="w-full accent-lime-600 cursor-pointer"
                    />
                    {rotation !== 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          history.pushSnapshot();
                          setRotation(0);
                        }}
                        className="w-full min-h-[44px]"
                      >
                        Reset to 0°
                      </Button>
                    )}
                  </div>
                </PrecisionControlsMenu>
              </div>
            </div>

            <div className="flex justify-center bg-secondary/40 rounded-md px-10 py-14 overflow-hidden">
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
                  className="absolute -top-12 left-1/2 -translate-x-1/2 z-10 w-11 h-11 min-h-[44px] min-w-[44px] rounded-full bg-background/95 border border-primary text-foreground shadow-sm flex items-center justify-center cursor-grab active:cursor-grabbing touch-none hover:bg-primary hover:text-primary-foreground transition-colors"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <span
                  aria-hidden="true"
                  className="absolute -top-2 left-1/2 -translate-x-1/2 w-px h-2 bg-primary/80 pointer-events-none"
                />

                <div
                  style={{
                    borderRadius: circleCrop
                      ? '9999px'
                      : `${previewInnerR + previewBorderPx + previewStrokePx}px`,
                    padding: previewBorderPx > 0 ? `${previewBorderPx}px` : undefined,
                    backgroundColor: previewBorderPx > 0 ? borderColor : undefined,
                    border: previewStrokePx > 0 ? `${previewStrokePx}px solid ${strokeColor}` : undefined,
                  }}
                  className={`flex items-center justify-center ring-1 ${
                    isRotating ? 'ring-primary' : 'ring-dashed ring-foreground/30'
                  } ${circleCrop ? 'w-[220px] h-[220px] aspect-square box-content' : ''}`}
                >
                  <img
                    ref={previewImgRef}
                    src={previewUrl}
                    alt="Transform preview"
                    draggable={false}
                    style={{
                      borderRadius: circleCrop ? '9999px' : `${previewInnerR}px`,
                      transform: `scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
                    }}
                    className={
                      circleCrop
                        ? 'w-full h-full object-cover pointer-events-none'
                        : 'max-h-[220px] max-w-[220px] w-auto h-auto block pointer-events-none'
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
              className="min-h-[44px]"
              onClick={() => {
                history.pushSnapshot();
                setRotation((r) => normalizeAngle(r - 90));
              }}
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Rotate -90°
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-[44px]"
              onClick={() => {
                history.pushSnapshot();
                setRotation((r) => normalizeAngle(r + 90));
              }}
            >
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              Rotate +90°
            </Button>
            <Button
              type="button"
              size="sm"
              variant={flipH ? 'default' : 'outline'}
              aria-pressed={flipH}
              className="min-h-[44px]"
              onClick={() => {
                history.pushSnapshot();
                setFlipH((f) => !f);
              }}
            >
              <FlipHorizontal className="w-3.5 h-3.5 mr-1.5" />
              Flip H
            </Button>
            <Button
              type="button"
              size="sm"
              variant={flipV ? 'default' : 'outline'}
              aria-pressed={flipV}
              className="min-h-[44px]"
              onClick={() => {
                history.pushSnapshot();
                setFlipV((f) => !f);
              }}
            >
              <FlipVertical className="w-3.5 h-3.5 mr-1.5" />
              Flip V
            </Button>
            <Button
              type="button"
              size="sm"
              variant={circleCrop ? 'default' : 'outline'}
              aria-pressed={circleCrop}
              className="min-h-[44px]"
              onClick={() => {
                history.pushSnapshot();
                setCircleCrop((c) => !c);
              }}
            >
              <Circle className="w-3.5 h-3.5 mr-1.5" />
              Round Profile Avatar
            </Button>
          </div>

          {isFreeAngle && effectiveMime === 'image/jpeg' && (
            <p className="text-xs font-mono text-amber-700 dark:text-amber-300">
              JPG fills rotated corner gaps with white. Choose PNG or WebP to keep them transparent.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-border">
            <div className="space-y-1.5">
              <div className="flex justify-between items-center min-h-[44px] text-xs font-mono">
                <span className="text-muted-foreground">Corner radius</span>
                <span>
                  {circleCrop
                    ? 'Circle'
                    : `${cornerRadiusPct}%${srcMinSide > 0 && cornerRadiusPct > 0 ? ` (${actualCornerPx}px)` : ''}`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={1}
                disabled={circleCrop}
                value={cornerRadiusPct}
                aria-label="Corner radius percentage"
                onPointerDown={history.beginGesture}
                onPointerUp={history.endGesture}
                onPointerCancel={history.endGesture}
                onBlur={history.endGesture}
                onKeyDown={history.beginGesture}
                onChange={(e) => {
                  history.commitGestureOnce();
                  setCornerRadiusPct(parseInt(e.target.value, 10));
                }}
                className="w-full accent-lime-600 cursor-pointer disabled:opacity-40"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-muted-foreground">
                  Padding ({borderPct}%{srcMinSide > 0 && borderPct > 0 ? ` · ${actualBorderPx}px` : ''})
                </span>
                <input
                  type="color"
                  value={borderColor}
                  aria-label="Padding color"
                  onClick={history.beginGesture}
                  onBlur={history.endGesture}
                  onChange={(e) => {
                    history.commitGestureOnce();
                    setBorderColor(e.target.value);
                  }}
                  className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                />
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={0.5}
                value={borderPct}
                aria-label="Padding width percentage"
                onPointerDown={history.beginGesture}
                onPointerUp={history.endGesture}
                onPointerCancel={history.endGesture}
                onBlur={history.endGesture}
                onKeyDown={history.beginGesture}
                onChange={(e) => {
                  history.commitGestureOnce();
                  setBorderPct(parseFloat(e.target.value));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-muted-foreground">
                  Border ({strokePct}%{srcMinSide > 0 && strokePct > 0 ? ` · ${actualStrokePx}px` : ''})
                </span>
                <input
                  type="color"
                  value={strokeColor}
                  aria-label="Border outline color"
                  onClick={history.beginGesture}
                  onBlur={history.endGesture}
                  onChange={(e) => {
                    history.commitGestureOnce();
                    setStrokeColor(e.target.value);
                  }}
                  className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                />
              </div>
              <input
                type="range"
                min={0}
                max={5}
                step={0.25}
                value={strokePct}
                aria-label="Border outline width percentage"
                onPointerDown={history.beginGesture}
                onPointerUp={history.endGesture}
                onPointerCancel={history.endGesture}
                onBlur={history.endGesture}
                onKeyDown={history.beginGesture}
                onChange={(e) => {
                  history.commitGestureOnce();
                  setStrokePct(parseFloat(e.target.value));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          </div>

          <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-muted-foreground block">Source</span>
              <span className="font-semibold text-foreground">{dims.w}×{dims.h}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Transform</span>
              <span className="font-semibold text-foreground">
                {rotation}°{flipH ? ' · H' : ''}{flipV ? ' · V' : ''}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Shape</span>
              <span className="font-semibold text-foreground">
                {circleCrop
                  ? 'Round Avatar'
                  : cornerRadiusPct > 0
                    ? `Rounded (${cornerRadiusPct}%)`
                    : 'Rectangle'}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Format</span>
              <span className="font-semibold text-foreground">
                {effectiveMime.split('/')[1]?.toUpperCase() || 'PNG'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex rounded-md border border-border bg-background p-1">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => {
                const lockedToPng = (circleCrop || cornerRadiusPct > 0) && fmt.id !== 'image/png';
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    disabled={lockedToPng}
                    aria-pressed={effectiveMime === fmt.id}
                    onClick={() => {
                      if (outputMime !== fmt.id) {
                        history.pushSnapshot();
                        setOutputMime(fmt.id);
                      }
                    }}
                    className={`min-h-[44px] px-3 py-1.5 text-xs font-mono rounded-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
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
