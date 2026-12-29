import { useEffect, useRef, useState } from 'react';
import { Download, Frame, RotateCcw, Undo2 } from 'lucide-react';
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
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewImgRef = useRef<HTMLImageElement | null>(null);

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

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to wrap it in a photo frame"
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
              </div>
              <span>
                {FRAME_STYLES.find((f) => f.id === style)?.label || style} · {thicknessPct}% border
              </span>
            </div>

            <div className="flex justify-center bg-secondary/40 rounded-md p-4">
              <canvas
                ref={previewCanvasRef}
                aria-label="Framed image live preview"
                className="max-h-[340px] max-w-full w-auto h-auto rounded border border-border/60"
              />
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-mono text-muted-foreground block">Frame style</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {FRAME_STYLES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={style === item.id}
                  onClick={() => handleStyleChange(item.id)}
                  className={`min-h-[48px] px-3 py-2 text-left rounded-md border transition-colors ${
                    style === item.id
                      ? 'bg-primary text-primary-foreground border-foreground/20'
                      : 'bg-background text-foreground border-border hover:border-foreground/40'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold">{item.label}</div>
                  <div
                    className={`text-[11px] ${
                      style === item.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                    }`}
                  >
                    {item.hint}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Frame size</span>
                <span>
                  {thicknessPct}%{srcMinSide > 0 ? ` (${framePx}px)` : ''}
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={18}
                step={0.5}
                value={thicknessPct}
                aria-label="Frame thickness percentage"
                onPointerDown={history.beginGesture}
                onPointerUp={history.endGesture}
                onPointerCancel={history.endGesture}
                onBlur={history.endGesture}
                onKeyDown={history.beginGesture}
                onChange={(e) => {
                  history.commitGestureOnce();
                  setThicknessPct(parseFloat(e.target.value));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-muted-foreground">Photo corners</span>
                <span>{radiusPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                step={1}
                value={radiusPct}
                aria-label="Inner photo corner radius"
                onPointerDown={history.beginGesture}
                onPointerUp={history.endGesture}
                onPointerCancel={history.endGesture}
                onBlur={history.endGesture}
                onKeyDown={history.beginGesture}
                onChange={(e) => {
                  history.commitGestureOnce();
                  setRadiusPct(parseInt(e.target.value, 10));
                }}
                className="w-full accent-lime-600 cursor-pointer"
              />
            </div>
          </div>

          {(showFramePicker || showMatPicker) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border">
              {showFramePicker && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-muted-foreground">
                      {style === 'double' ? 'Line color' : 'Frame color'}
                    </span>
                    <input
                      type="color"
                      value={frameColor}
                      aria-label="Frame color"
                      onClick={history.beginGesture}
                      onBlur={history.endGesture}
                      onChange={(e) => {
                        history.commitGestureOnce();
                        setFrameColor(e.target.value);
                      }}
                      className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        aria-label={`Set frame color ${swatch}`}
                        onClick={() => {
                          if (frameColor.toLowerCase() !== swatch) {
                            history.pushSnapshot();
                            setFrameColor(swatch);
                          }
                        }}
                        className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border bg-background transition-colors ${
                          frameColor.toLowerCase() === swatch
                            ? 'border-primary ring-2 ring-primary/40'
                            : 'border-border hover:border-foreground/40'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border border-foreground/20"
                          style={{ backgroundColor: swatch }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {showMatPicker && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-muted-foreground">
                      {style === 'film' ? 'Sprocket color' : style === 'shadow' ? 'Backdrop (JPG)' : 'Mat / paper color'}
                    </span>
                    <input
                      type="color"
                      value={matColor}
                      aria-label="Mat or background color"
                      onClick={history.beginGesture}
                      onBlur={history.endGesture}
                      onChange={(e) => {
                        history.commitGestureOnce();
                        setMatColor(e.target.value);
                      }}
                      className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        aria-label={`Set mat color ${swatch}`}
                        onClick={() => {
                          if (matColor.toLowerCase() !== swatch) {
                            history.pushSnapshot();
                            setMatColor(swatch);
                          }
                        }}
                        className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border bg-background transition-colors ${
                          matColor.toLowerCase() === swatch
                            ? 'border-primary ring-2 ring-primary/40'
                            : 'border-border hover:border-foreground/40'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border border-foreground/20"
                          style={{ backgroundColor: swatch }}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {style !== 'film' && (
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end pt-3 border-t border-border">
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Caption (optional)</label>
                <input
                  type="text"
                  maxLength={60}
                  value={caption}
                  placeholder={style === 'polaroid' ? 'Summer 2026 · Mumbai' : 'Add a short label below photo'}
                  onFocus={history.beginGesture}
                  onBlur={history.endGesture}
                  onChange={(e) => {
                    history.commitGestureOnce();
                    setCaption(e.target.value);
                  }}
                  className="w-full h-11 px-3 text-sm bg-background border border-border rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Text</label>
                <input
                  type="color"
                  value={captionColor}
                  aria-label="Caption text color"
                  onClick={history.beginGesture}
                  onBlur={history.endGesture}
                  onChange={(e) => {
                    history.commitGestureOnce();
                    setCaptionColor(e.target.value);
                  }}
                  className="h-11 w-11 p-1 bg-background border border-border rounded-md cursor-pointer"
                />
              </div>
            </div>
          )}

          <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-muted-foreground block">Source</span>
              <span className="font-semibold text-foreground">{dims.w}×{dims.h}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Frame style</span>
              <span className="font-semibold text-foreground">
                {FRAME_STYLES.find((f) => f.id === style)?.label || style}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Border</span>
              <span className="font-semibold text-foreground">{thicknessPct}%</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Format</span>
              <span className="font-semibold text-foreground">
                {outputMime.split('/')[1]?.toUpperCase() || 'PNG'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex rounded-md border border-border bg-background p-1">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={outputMime === fmt.id}
                  onClick={() => {
                    if (outputMime !== fmt.id) {
                      history.pushSnapshot();
                      setOutputMime(fmt.id);
                    }
                  }}
                  className={`min-h-[44px] px-3 py-1.5 text-xs font-mono rounded-sm transition-colors ${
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
              onClick={handleExport}
              className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Frame className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Rendering...' : 'Export Framed Image'}
            </Button>
          </div>
          {style === 'shadow' && outputMime !== 'image/jpeg' && (
            <p className="text-[11px] font-mono text-muted-foreground">
              PNG/WebP exports keep the shadow background transparent. Choose JPG to fill it with the backdrop color.
            </p>
          )}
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
            <img src={resultUrl} alt="Framed output preview" className="max-h-[320px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_framed.${resultSnapshot.ext}`)}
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

export default ImageFramesTool;
