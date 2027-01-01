import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Download,
  FilePlus2,
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ColorPicker } from '@/components/ui/color-picker';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { NumberField } from '@/components/ui/number-field';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import { toast } from '@/components/ui/toast';
import { ActionTooltip } from '@/components/ui/tooltip';
import {
  createOutputCanvas,
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { useIsMobile } from '@/lib/useIsMobile';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
  ToolErrorBanner,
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

  const isMobile = useIsMobile();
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [previewImgSize, setPreviewImgSize] = useState({ w: 0, h: 0 });

  const previewRef = useRef<HTMLDivElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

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

  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (isFreeAngle ? 1 : 0) +
    (cornerRadiusPct > 0 ? 1 : 0) +
    (borderPct > 0 ? 1 : 0) +
    (strokePct > 0 ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const lockedToPng = circleCrop || cornerRadiusPct > 0;

  const customizeFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <div
          onPointerDown={history.beginGesture}
          onPointerUp={history.endGesture}
          onPointerCancel={history.endGesture}
          onKeyDown={history.beginGesture}
        >
          <SliderField
            id="transform-angle-slider"
            label="Fine rotation"
            value={rotation}
            min={-180}
            max={180}
            step={1}
            unit="°"
            onValueChange={(val) => {
              history.commitGestureOnce();
              setRotation(val);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="transform-angle-num" className="text-xs font-semibold text-foreground block">
            Exact angle
          </label>
          <div className="flex items-center gap-2">
            <NumberField
              id="transform-angle-num"
              ariaLabel="Exact rotation angle in degrees"
              value={rotation}
              min={-180}
              max={180}
              step={1}
              unit="°"
              onValueChange={(val) => {
                history.pushSnapshot();
                setRotation(normalizeAngle(val));
              }}
              className="w-full sm:max-w-[180px]"
            />
            {rotation !== 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  history.pushSnapshot();
                  setRotation(0);
                }}
              >
                0°
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-border-subtle">
        <div
          onPointerDown={history.beginGesture}
          onPointerUp={history.endGesture}
          onPointerCancel={history.endGesture}
          onKeyDown={history.beginGesture}
        >
          <SliderField
            label="Corner radius"
            value={cornerRadiusPct}
            min={0}
            max={50}
            step={1}
            disabled={circleCrop}
            formatValue={(val) =>
              circleCrop
                ? 'Circle'
                : `${val}%${srcMinSide > 0 && val > 0 ? ` (${actualCornerPx}px)` : ''}`
            }
            onValueChange={(val) => {
              history.commitGestureOnce();
              setCornerRadiusPct(val);
            }}
          />
        </div>

        <div className="space-y-2">
          <div
            onPointerDown={history.beginGesture}
            onPointerUp={history.endGesture}
            onPointerCancel={history.endGesture}
            onKeyDown={history.beginGesture}
          >
            <SliderField
              label="Padding"
              value={borderPct}
              min={0}
              max={20}
              step={0.5}
              formatValue={(val) =>
                `${val}%${srcMinSide > 0 && val > 0 ? ` (${actualBorderPx}px)` : ''}`
              }
              onValueChange={(val) => {
                history.commitGestureOnce();
                setBorderPct(val);
              }}
            />
          </div>
          <div className="flex items-center gap-2.5">
            <ColorPicker
              value={borderColor}
              ariaLabel="Padding color"
              onValueChange={(hex) => {
                history.pushSnapshot();
                setBorderColor(hex);
              }}
            />
            <span className="text-xs font-medium text-muted-foreground">Padding color</span>
          </div>
        </div>

        <div className="space-y-2">
          <div
            onPointerDown={history.beginGesture}
            onPointerUp={history.endGesture}
            onPointerCancel={history.endGesture}
            onKeyDown={history.beginGesture}
          >
            <SliderField
              label="Border"
              value={strokePct}
              min={0}
              max={5}
              step={0.25}
              formatValue={(val) =>
                `${val}%${srcMinSide > 0 && val > 0 ? ` (${actualStrokePx}px)` : ''}`
              }
              onValueChange={(val) => {
                history.commitGestureOnce();
                setStrokePct(val);
              }}
            />
          </div>
          <div className="flex items-center gap-2.5">
            <ColorPicker
              value={strokeColor}
              ariaLabel="Border color"
              onValueChange={(hex) => {
                history.pushSnapshot();
                setStrokeColor(hex);
              }}
            />
            <span className="text-xs font-medium text-muted-foreground">Border color</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={effectiveMime}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => {
            if (outputMime !== val) {
              history.pushSnapshot();
              setOutputMime(val as ImageOutputMime);
            }
          }}
          options={[
            { value: 'image/png', label: 'PNG' },
            { value: 'image/jpeg', label: 'JPG', disabled: lockedToPng },
            { value: 'image/webp', label: 'WEBP', disabled: lockedToPng },
          ]}
        />
        {modifiedCount > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
            Reset defaults
          </Button>
        )}
      </div>

      {isFreeAngle && effectiveMime === 'image/jpeg' && (
        <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
          <AlertTriangle className="size-3.5 shrink-0" />
          JPG fills rotated corner gaps with white. Choose PNG or WebP to keep them transparent.
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            title="Drop an image to rotate, flip, or round corners"
            formatsHint="PNG, JPG, WebP, GIF, BMP"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={isProcessing || undefined}
            aria-hidden={isProcessing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {dims.w}×{dims.h} · {rotation}°
                  {flipH ? ' · H' : ''}
                  {flipV ? ' · V' : ''} · {effectiveMime.split('/')[1]?.toUpperCase() || 'PNG'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo"
                      disabled={!history.canUndo || isProcessing}
                      onClick={history.undo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Replace image">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace image"
                      disabled={isProcessing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={isProcessing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="img-transform-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_edited.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {resultSnapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={isProcessing}
                    disabled={isProcessing}
                    onClick={handleExport}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <SlidersHorizontal className="size-4" />}
                    Apply &amp; Export
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-transform-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize transform"
                description="Fine-tune rotation, rounded corners, padding, border, and format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      history.pushSnapshot();
                      setRotation((r) => normalizeAngle(r - 90));
                    }}
                  >
                    <RotateCcw className="size-3.5" />
                    -90°
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      history.pushSnapshot();
                      setRotation((r) => normalizeAngle(r + 90));
                    }}
                  >
                    <RotateCw className="size-3.5" />
                    +90°
                  </Button>
                  <button
                    type="button"
                    aria-pressed={flipH}
                    onClick={() => {
                      history.pushSnapshot();
                      setFlipH((f) => !f);
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
                      flipH
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <FlipHorizontal className="size-3.5" />
                    Flip H
                  </button>
                  <button
                    type="button"
                    aria-pressed={flipV}
                    onClick={() => {
                      history.pushSnapshot();
                      setFlipV((f) => !f);
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
                      flipV
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <FlipVertical className="size-3.5" />
                    Flip V
                  </button>
                  <button
                    type="button"
                    aria-pressed={circleCrop}
                    onClick={() => {
                      history.pushSnapshot();
                      setCircleCrop((c) => !c);
                    }}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
                      circleCrop
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Circle className="size-3.5" />
                    Round Avatar
                  </button>
                </div>

                <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground">
                  Drag top handle to rotate · Shift snaps 15°
                </span>
              </div>

              <div className="flex justify-center bg-surface-sunken rounded-lg px-8 py-14 overflow-hidden">
                <div
                  ref={previewRef}
                  tabIndex={0}
                  onKeyDown={handleStageKeyDown}
                  role="application"
                  aria-label="Interactive rotate preview. Use Left/Right arrow keys or [ and ] to rotate; hold Shift for 15 degree steps."
                  style={{ transform: `rotate(${rotation}deg)` }}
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
                    aria-label="Drag to rotate image"
                    className="absolute -top-12 left-1/2 -translate-x-1/2 z-10 size-11 rounded-full bg-card border border-primary text-foreground shadow-sm flex items-center justify-center cursor-grab active:cursor-grabbing touch-none hover:bg-primary hover:text-primary-foreground transition-colors"
                  >
                    <RotateCw className="size-4" />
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
                      isRotating ? 'ring-primary' : 'ring-dashed ring-border-strong'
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
                          : 'max-h-[240px] max-w-[240px] w-auto h-auto block pointer-events-none'
                      }
                    />
                  </div>
                </div>
              </div>

              {isFreeAngle && effectiveMime === 'image/jpeg' && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  JPG fills rotated corner gaps with white. Open Customize to switch to PNG or WebP.
                </p>
              )}

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Transform settings changed. Apply again to update the download.
                </p>
              )}

              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {hasFreshResult && resultBlob && resultUrl && resultSnapshot && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {stripExtension(sourceFile.name)}_edited.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${resultSnapshot.ext.toUpperCase()}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${resultSnapshot.ext.toUpperCase()}`}
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_edited.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img
                  src={resultUrl}
                  alt="Transformed output"
                  className="max-h-[260px] w-auto rounded border border-border-subtle object-contain"
                />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Rendering transformed image…"
            progress={null}
            stage="process"
            detail="Applying rotation, flip, corners, and border locally"
          />
        </div>
      )}
    </div>
  );
};

export default ImageTransformTool;
