import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Frame,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { ColorPicker } from '@/components/ui/color-picker';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  createOutputCanvas,
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useIsMobile } from '@/lib/useIsMobile';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

type FrameStyle = 'mat' | 'polaroid' | 'gallery' | 'shadow' | 'double' | 'film';

const FRAME_STYLES: { id: FrameStyle; label: string; hint: string }[] = [
  { id: 'mat', label: 'Clean Mat', hint: 'Even photo border' },
  { id: 'polaroid', label: 'Polaroid', hint: 'Classic wide chin' },
  { id: 'gallery', label: 'Gallery Frame', hint: 'Frame + inner mat' },
  { id: 'shadow', label: 'Drop Shadow', hint: 'Floating card look' },
  { id: 'double', label: 'Double Line', hint: 'Editorial hairline' },
  { id: 'film', label: 'Film Strip', hint: 'Sprocket edges' },
];

const COLOR_SWATCHES = ['#141413', '#ffffff', '#f7f6f2', '#8b5e3c', '#d6d3c9'];

interface FrameConfig {
  style: FrameStyle;
  thicknessPct: number;
  radiusPct: number;
  frameColor: string;
  matColor: string;
  caption: string;
  captionColor: string;
  outputMime: ImageOutputMime;
}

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

function drawCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontPx: number,
  color: string,
  maxWidth: number
) {
  const trimmed = text.trim();
  if (!trimmed) return;
  ctx.save();
  ctx.font = `600 ${Math.max(10, Math.round(fontPx))}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(trimmed, cx, cy, maxWidth);
  ctx.restore();
}

function renderFramedImage(
  img: HTMLImageElement,
  cfg: FrameConfig,
  scale = 1
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const imgW = Math.max(1, Math.round(img.naturalWidth * scale));
  const imgH = Math.max(1, Math.round(img.naturalHeight * scale));
  const minSide = Math.min(imgW, imgH);
  const unit = Math.max(1, Math.round((minSide * cfg.thicknessPct) / 100));
  const innerR = Math.round((minSide * cfg.radiusPct) / 100);
  const hasCaption = Boolean(cfg.caption.trim());
  const allowTransparent = cfg.style === 'shadow' && cfg.outputMime !== 'image/jpeg';

  let padLeft = unit;
  let padRight = unit;
  let padTop = unit;
  let padBottom = unit;

  if (cfg.style === 'polaroid') {
    padLeft = Math.round(unit * 0.75);
    padRight = Math.round(unit * 0.75);
    padTop = Math.round(unit * 0.75);
    padBottom = Math.round(unit * (hasCaption ? 2.6 : 2.2));
  } else if (cfg.style === 'gallery') {
    const outer = unit;
    const mat = Math.round(unit * 0.9);
    padLeft = outer + mat;
    padRight = outer + mat;
    padTop = outer + mat;
    padBottom = outer + mat + (hasCaption ? Math.round(unit * 0.7) : 0);
  } else if (cfg.style === 'shadow') {
    const pad = Math.round(unit * 1.4);
    padLeft = pad;
    padRight = pad;
    padTop = pad;
    padBottom = pad + (hasCaption ? Math.round(unit * 0.5) : 0);
  } else if (cfg.style === 'double') {
    padLeft = Math.round(unit * 1.2);
    padRight = Math.round(unit * 1.2);
    padTop = Math.round(unit * 1.2);
    padBottom = Math.round(unit * 1.2) + (hasCaption ? Math.round(unit * 0.7) : 0);
  } else if (cfg.style === 'film') {
    const rail = Math.max(14, Math.round(unit * 1.35));
    padLeft = Math.max(4, Math.round(unit * 0.45));
    padRight = Math.max(4, Math.round(unit * 0.45));
    padTop = rail;
    padBottom = rail;
  } else if (hasCaption) {
    padBottom = Math.round(unit * 1.85);
  }

  const totalW = imgW + padLeft + padRight;
  const totalH = imgH + padTop + padBottom;
  const { canvas, ctx } = createOutputCanvas(totalW, totalH, !allowTransparent);

  if (cfg.style === 'mat') {
    ctx.fillStyle = cfg.frameColor;
    ctx.fillRect(0, 0, totalW, totalH);
  } else if (cfg.style === 'polaroid') {
    ctx.fillStyle = cfg.matColor;
    ctx.fillRect(0, 0, totalW, totalH);
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = Math.max(1, Math.round(minSide * 0.004));
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, totalW - ctx.lineWidth, totalH - ctx.lineWidth);
  } else if (cfg.style === 'gallery') {
    ctx.fillStyle = cfg.frameColor;
    ctx.fillRect(0, 0, totalW, totalH);
    const matInset = unit;
    const matW = totalW - matInset * 2;
    const matH = totalH - matInset * 2;
    ctx.fillStyle = cfg.matColor;
    ctx.fillRect(matInset, matInset, matW, matH);
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = Math.max(1, Math.round(unit * 0.08));
    ctx.strokeRect(padLeft - ctx.lineWidth, padTop - ctx.lineWidth, imgW + ctx.lineWidth * 2, imgH + ctx.lineWidth * 2);
  } else if (cfg.style === 'shadow') {
    if (!allowTransparent) {
      ctx.fillStyle = cfg.matColor;
      ctx.fillRect(0, 0, totalW, totalH);
    } else {
      ctx.clearRect(0, 0, totalW, totalH);
    }
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = Math.max(6, Math.round(unit * 0.85));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(2, Math.round(unit * 0.3));
    ctx.fillStyle = cfg.frameColor;
    traceRoundedRect(ctx, padLeft, padTop, imgW, imgH, innerR);
    ctx.fill();
    ctx.restore();
  } else if (cfg.style === 'double') {
    ctx.fillStyle = cfg.matColor;
    ctx.fillRect(0, 0, totalW, totalH);
    const lineW = Math.max(1, Math.round(unit * 0.14));
    const outerInset = Math.round(unit * 0.35);
    const innerInset = Math.round(unit * 0.72);
    ctx.strokeStyle = cfg.frameColor;
    ctx.lineWidth = lineW;
    traceRoundedRect(ctx, outerInset, outerInset, totalW - outerInset * 2, totalH - outerInset * 2, innerR + unit * 0.35);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, Math.round(lineW * 0.7));
    traceRoundedRect(ctx, innerInset, innerInset, totalW - innerInset * 2, totalH - innerInset * 2, innerR + unit * 0.12);
    ctx.stroke();
  } else if (cfg.style === 'film') {
    ctx.fillStyle = cfg.frameColor;
    ctx.fillRect(0, 0, totalW, totalH);
    const holeH = Math.max(6, Math.round(padTop * 0.52));
    const holeW = Math.max(6, Math.round(holeH * 0.78));
    const gap = Math.max(holeW * 1.1, Math.round(holeW * 1.25));
    const topY = Math.round((padTop - holeH) / 2);
    const botY = totalH - padBottom + Math.round((padBottom - holeH) / 2);
    const step = holeW + gap;
    const count = Math.max(3, Math.floor((totalW - gap) / step));
    const usedW = count * holeW + (count - 1) * gap;
    const startX = Math.round((totalW - usedW) / 2);
    ctx.fillStyle = cfg.matColor;
    for (let i = 0; i < count; i++) {
      const hx = startX + i * step;
      traceRoundedRect(ctx, hx, topY, holeW, holeH, holeW * 0.25);
      ctx.fill();
      traceRoundedRect(ctx, hx, botY, holeW, holeH, holeW * 0.25);
      ctx.fill();
    }
  }

  // Draw the photo clipped with optional rounded corners
  ctx.save();
  traceRoundedRect(ctx, padLeft, padTop, imgW, imgH, innerR);
  ctx.clip();
  ctx.drawImage(img, padLeft, padTop, imgW, imgH);
  ctx.restore();

  if (hasCaption && cfg.style !== 'film') {
    const captionY = totalH - padBottom / 2 + (cfg.style === 'polaroid' ? 0 : Math.round(unit * 0.08));
    const fontPx = Math.max(12, Math.min(padBottom * 0.34, totalW * 0.055));
    drawCaption(ctx, cfg.caption, totalW / 2, captionY, fontPx, cfg.captionColor, imgW * 0.96);
  }

  return { canvas, width: totalW, height: totalH };
}

const ImageFramesTool = () => {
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

  const [style, setStyle] = useState<FrameStyle>('polaroid');
  const [thicknessPct, setThicknessPct] = useState(8);
  const [radiusPct, setRadiusPct] = useState(2);
  const [frameColor, setFrameColor] = useState('#141413');
  const [matColor, setMatColor] = useState('#f7f6f2');
  const [caption, setCaption] = useState('');
  const [captionColor, setCaptionColor] = useState('#141413');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();

  const history = useSnapshotHistory<FrameConfig>(
    () => ({
      style,
      thicknessPct,
      radiusPct,
      frameColor,
      matColor,
      caption,
      captionColor,
      outputMime,
    }),
    (snap) => {
      setStyle(snap.style);
      setThicknessPct(snap.thicknessPct);
      setRadiusPct(snap.radiusPct);
      setFrameColor(snap.frameColor);
      setMatColor(snap.matColor);
      setCaption(snap.caption);
      setCaptionColor(snap.captionColor);
      setOutputMime(snap.outputMime);
    }
  );

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${style}:${thicknessPct}:${radiusPct}:${frameColor}:${matColor}:${caption}:${captionColor}:${outputMime}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  useEffect(() => {
    if (!previewUrl) {
      previewImgRef.current = null;
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      previewImgRef.current = img;
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const maxEdge = 640;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
      const rendered = renderFramedImage(
        img,
        { style, thicknessPct, radiusPct, frameColor, matColor, caption, captionColor, outputMime },
        scale
      );
      canvas.width = rendered.width;
      canvas.height = rendered.height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(rendered.canvas, 0, 0);
    };
    img.src = previewUrl;
    return () => {
      cancelled = true;
    };
  }, [previewUrl, style, thicknessPct, radiusPct, frameColor, matColor, caption, captionColor, outputMime]);

  const handleStyleChange = (next: FrameStyle) => {
    if (next !== style) history.pushSnapshot();
    setStyle(next);
    if (next === 'film') {
      setFrameColor('#141413');
      setMatColor('#f7f6f2');
    } else if (next === 'polaroid') {
      setMatColor('#f7f6f2');
      setCaptionColor('#141413');
    } else if (next === 'gallery') {
      setFrameColor('#141413');
      setMatColor('#f7f6f2');
    }
  };

  const handleFileSelected = (file: File) =>
    selectFile(file, () => {
      history.clearHistory();
      setError('');
    });

  const handleExport = () =>
    exportImage(
      outputMime,
      0.92,
      (img) =>
        renderFramedImage(
          img,
          { style, thicknessPct, radiusPct, frameColor, matColor, caption, captionColor, outputMime },
          1
        ).canvas,
      'Could not render frame.',
      settingsKey
    );

  const resetFrameFields = () => {
    setStyle('polaroid');
    setThicknessPct(8);
    setRadiusPct(2);
    setFrameColor('#141413');
    setMatColor('#f7f6f2');
    setCaption('');
    setCaptionColor('#141413');
    setOutputMime('image/png');
  };

  const handleResetSettings = () => {
    history.pushSnapshot();
    resetFrameFields();
  };

  const handleReset = () =>
    reset(() => {
      history.clearHistory();
      resetFrameFields();
    });

  const srcMinSide = Math.min(dims.w, dims.h);
  const framePx = Math.round((srcMinSide * thicknessPct) / 100);
  const showMatPicker = style !== 'mat';
  const showFramePicker = style !== 'polaroid' && style !== 'shadow';
  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (style !== 'polaroid' ? 1 : 0) +
    (thicknessPct !== 8 ? 1 : 0) +
    (radiusPct !== 2 ? 1 : 0) +
    (caption.trim() ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const styleButtons = (
    <div className="flex flex-wrap gap-1.5">
      {FRAME_STYLES.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={style === item.id}
          onClick={() => handleStyleChange(item.id)}
          className={`min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
            style === item.id
              ? 'border-primary bg-primary-soft text-primary-ink'
              : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  const customizeFields = (
    <div className="space-y-4">
      {isMobile && (
        <div className="space-y-1.5 pb-3 border-b border-border-subtle">
          <span className="text-xs font-semibold text-foreground block">Frame style</span>
          {styleButtons}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SliderField
          label="Frame size"
          value={thicknessPct}
          formatValue={(v) => `${v}%${srcMinSide > 0 ? ` (${framePx}px)` : ''}`}
          min={2}
          max={18}
          step={0.5}
          onValueChange={(v) => {
            history.pushSnapshot();
            setThicknessPct(v);
          }}
        />
        <SliderField
          label="Photo corners"
          value={radiusPct}
          unit="%"
          min={0}
          max={25}
          step={1}
          onValueChange={(v) => {
            history.pushSnapshot();
            setRadiusPct(v);
          }}
        />
      </div>

      {(showFramePicker || showMatPicker) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border-subtle">
          {showFramePicker && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {style === 'double' ? 'Line color' : 'Frame color'}
              </span>
              <ColorPicker
                value={frameColor}
                ariaLabel="Frame color"
                swatches={COLOR_SWATCHES}
                onValueChange={(hex) => {
                  history.pushSnapshot();
                  setFrameColor(hex);
                }}
              />
            </div>
          )}
          {showMatPicker && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {style === 'film' ? 'Sprocket color' : style === 'shadow' ? 'Backdrop (JPG)' : 'Mat color'}
              </span>
              <ColorPicker
                value={matColor}
                ariaLabel="Mat color"
                swatches={COLOR_SWATCHES}
                onValueChange={(hex) => {
                  history.pushSnapshot();
                  setMatColor(hex);
                }}
              />
            </div>
          )}
        </div>
      )}

      {style !== 'film' && (
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end pt-3 border-t border-border-subtle">
          <div className="space-y-1">
            <label htmlFor="frame-caption" className="text-xs font-semibold text-foreground block">
              Caption (optional)
            </label>
            <Input
              id="frame-caption"
              type="text"
              maxLength={60}
              value={caption}
              placeholder={style === 'polaroid' ? 'Summer 2026' : 'Add a short label'}
              onFocus={history.beginGesture}
              onBlur={history.endGesture}
              onChange={(e) => {
                history.commitGestureOnce();
                setCaption(e.target.value);
              }}
            />
          </div>
          <ColorPicker
            value={captionColor}
            ariaLabel="Caption text color"
            swatches={COLOR_SWATCHES}
            onValueChange={(hex) => {
              history.pushSnapshot();
              setCaptionColor(hex);
            }}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={outputMime}
          onValueChange={(fmt) => {
            if (outputMime !== fmt) {
              history.pushSnapshot();
              setOutputMime(fmt);
            }
          }}
          ariaLabel="Output format"
          size="sm"
          options={[
            { value: 'image/png', label: 'PNG' },
            { value: 'image/jpeg', label: 'JPG' },
            { value: 'image/webp', label: 'WEBP' },
          ]}
        />
        {modifiedCount > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
            Reset defaults
          </Button>
        )}
      </div>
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
            title="Drop an image to add a frame"
            formatsHint="PNG, JPG, WebP, GIF, BMP · 6 frame styles"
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
                  {formatBytes(sourceFile.size)} · {FRAME_STYLES.find((f) => f.id === style)?.label || style} · {thicknessPct}%
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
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
                  controlsId="img-frames-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_framed.${resultSnapshot.ext}`);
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
                    {!isProcessing && <Frame className="size-4" />}
                    Export frame
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-frames-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize frame"
                description="Adjust border size, colors, caption, and format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {!isMobile && styleButtons}

              <div className="flex justify-center bg-surface-sunken rounded-lg p-5">
                <canvas
                  ref={previewCanvasRef}
                  aria-label="Framed image live preview"
                  className="max-h-[360px] max-w-full w-auto h-auto rounded border border-border-subtle/60"
                />
              </div>

              {style === 'shadow' && outputMime !== 'image/jpeg' && (
                <p className="text-xs text-muted-foreground">
                  PNG/WebP keeps the shadow background transparent. Choose JPG under Customize for a solid backdrop.
                </p>
              )}

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Frame settings changed. Export again to update the download.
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
                      {stripExtension(sourceFile.name)}_framed.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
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
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_framed.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Framed output preview" className="max-h-[280px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Rendering framed image…"
            progress={null}
            stage="process"
            detail={`Applying ${FRAME_STYLES.find((f) => f.id === style)?.label || style} style locally`}
          />
        </div>
      )}
    </div>
  );
};

export default ImageFramesTool;
