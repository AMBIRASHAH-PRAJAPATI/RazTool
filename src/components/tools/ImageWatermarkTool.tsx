import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Download, Move, Plus, RotateCcw, RotateCw, Stamp, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  downloadBlob,
  formatExtForMime,
  loadImageElement,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import {
  commitReorderStep,
  undoReorderStep,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { useImageBatch } from '@/lib/useImageBatch';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  clampWatermarkFontPx,
  clampWatermarkPct,
  normalizeWatermarkAngle,
  snapWatermarkAngle,
} from '@/lib/watermarkUtils';
import { BatchImagePanel } from './BatchImagePanel';
import { ItemPageNavigator } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  PrecisionControlsMenu,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type WatermarkPos = 'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-right' | 'custom';

const PRESET_COORDS: Record<Exclude<WatermarkPos, 'custom'>, { x: number; y: number; label: string }> = {
  'top-left': { x: 16, y: 12, label: 'Top Left' },
  'top-right': { x: 84, y: 12, label: 'Top Right' },
  center: { x: 50, y: 50, label: 'Center' },
  'bottom-left': { x: 16, y: 88, label: 'Bottom Left' },
  'bottom-right': { x: 84, y: 88, label: 'Bottom Right' },
};

const POSITIONS = Object.entries(PRESET_COORDS) as [
  Exclude<WatermarkPos, 'custom'>,
  { x: number; y: number; label: string },
][];

interface ImageWatermarkConfig {
  mode: 'text' | 'image';
  text: string;
  textColor: string;
  fontSize: number;
  logoScale: number;
  opacityPct: number;
  position: WatermarkPos;
  posXPct: number;
  posYPct: number;
  rotation: number;
}

const INITIAL_IMG_CONFIG: ImageWatermarkConfig = {
  mode: 'text',
  text: 'CONFIDENTIAL',
  textColor: '#ffffff',
  fontSize: 36,
  logoScale: 20,
  opacityPct: 65,
  position: 'bottom-right',
  posXPct: PRESET_COORDS['bottom-right'].x,
  posYPct: PRESET_COORDS['bottom-right'].y,
  rotation: 0,
};

const ImageWatermarkTool = () => {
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

  const batch = useImageBatch();
  const promoteInputRef = useRef<HTMLInputElement | null>(null);

  const [board, setBoard] = useState<ReorderHistoryState<ImageWatermarkConfig>>({
    items: [INITIAL_IMG_CONFIG],
    past: [],
  });
  const cfg = board.items[0] ?? INITIAL_IMG_CONFIG;
  const history = board.past;

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [previewWidth, setPreviewWidth] = useState(0);
  const [batchPreviewIdx, setBatchPreviewIdx] = useState(0);
  const [batchPreviewDims, setBatchPreviewDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<
    | {
        kind: 'move';
        before: ImageWatermarkConfig;
        startClientX: number;
        startClientY: number;
        startX: number;
        startY: number;
      }
    | {
        kind: 'rotate';
        before: ImageWatermarkConfig;
        centerX: number;
        centerY: number;
        startPointerAngle: number;
        startRotation: number;
      }
    | {
        kind: 'corner';
        before: ImageWatermarkConfig;
        centerX: number;
        centerY: number;
        startDist: number;
        startSize: number;
      }
    | null
  >(null);

  const isBatch = batch.items.length > 0;
  const safeBatchIdx = isBatch ? Math.min(batchPreviewIdx, batch.items.length - 1) : 0;
  const activeBatchItem = isBatch ? batch.items[safeBatchIdx] ?? null : null;
  const activePreviewUrl = isBatch ? activeBatchItem?.thumbUrl ?? '' : previewUrl;
  const activeDims = isBatch ? batchPreviewDims : dims;

  const commitConfig = (updater: (prev: ImageWatermarkConfig) => ImageWatermarkConfig) => {
    setBoard((prev) => commitReorderStep(prev, (arr) => [updater(arr[0] ?? INITIAL_IMG_CONFIG)]));
  };

  const setLiveConfig = (updater: (prev: ImageWatermarkConfig) => ImageWatermarkConfig) => {
    setBoard((prev) => ({ ...prev, items: [updater(prev.items[0] ?? INITIAL_IMG_CONFIG)] }));
  };

  useEffect(() => {
    if (!logoFile) {
      setLogoPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateWidth = () => setPreviewWidth(el.getBoundingClientRect().width);
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activePreviewUrl]);

  const watermarkKey = `${cfg.mode}:${cfg.text}:${cfg.textColor}:${cfg.fontSize}:${logoFile?.name ?? ''}:${cfg.logoScale}:${cfg.opacityPct}:${cfg.posXPct}:${cfg.posYPct}:${cfg.rotation}:${outputMime}`;
  const settingsKey = isBatch
    ? `batch:${batch.items.map((i) => `${i.id}:${i.file.size}`).join('|')}:${watermarkKey}`
    : sourceFile
      ? `${sourceFile.name}:${sourceFile.size}:${watermarkKey}`
      : '';

  const { syncSettingsKey: syncBatchKey } = batch;
  useEffect(() => {
    syncSettingsKey(settingsKey);
    syncBatchKey(settingsKey);
  }, [settingsKey, syncSettingsKey, syncBatchKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
    });

  const handleFilesSelected = (files: File[]) => {
    reset();
    setBatchPreviewIdx(0);
    batch.addFiles(files);
  };

  const promoteToBatch = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    setBatchPreviewIdx(0);
    if (sourceFile) {
      reset();
      batch.addFiles([sourceFile, ...picked]);
    } else {
      batch.addFiles(picked);
    }
  };

  const handlePresetClick = (preset: Exclude<WatermarkPos, 'custom'>) => {
    commitConfig((prev) => ({
      ...prev,
      position: preset,
      posXPct: PRESET_COORDS[preset].x,
      posYPct: PRESET_COORDS[preset].y,
    }));
  };

  const handleStampPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragRef.current = {
      kind: 'move',
      before: cfg,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: cfg.posXPct,
      startY: cfg.posYPct,
    };
  };

  const handleStageClick = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && !(e.target instanceof HTMLImageElement && e.target.alt === 'Watermark live preview')) {
      return;
    }
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextX = clampWatermarkPct(((e.clientX - rect.left) / rect.width) * 100, 4, 96);
    const nextY = clampWatermarkPct(((e.clientY - rect.top) / rect.height) * 100, 4, 96);
    commitConfig((prev) => ({ ...prev, position: 'custom', posXPct: nextX, posYPct: nextY }));
  };

  const handleRotatePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const centerX = rect.left + (cfg.posXPct / 100) * rect.width;
    const centerY = rect.top + (cfg.posYPct / 100) * rect.height;
    const startPointerAngle =
      (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI + 90;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsRotating(true);
    dragRef.current = {
      kind: 'rotate',
      before: cfg,
      centerX,
      centerY,
      startPointerAngle,
      startRotation: cfg.rotation,
    };
  };

  const handleCornerPointerDown = (e: PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const centerX = rect.left + (cfg.posXPct / 100) * rect.width;
    const centerY = rect.top + (cfg.posYPct / 100) * rect.height;
    const startDist = Math.max(16, Math.hypot(e.clientX - centerX, e.clientY - centerY));
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsResizing(true);
    dragRef.current = {
      kind: 'corner',
      before: cfg,
      centerX,
      centerY,
      startDist,
      startSize: cfg.mode === 'text' ? cfg.fontSize : cfg.logoScale,
    };
  };

  const handleDragPointerMove = (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;

    if (drag.kind === 'move') {
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
      setLiveConfig((prev) => ({
        ...prev,
        position: 'custom',
        posXPct: clampWatermarkPct(drag.startX + dxPct, 4, 96),
        posYPct: clampWatermarkPct(drag.startY + dyPct, 4, 96),
      }));
    } else if (drag.kind === 'rotate') {
      const pointerAngle =
        (Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX) * 180) / Math.PI + 90;
      const nextAngle = snapWatermarkAngle(
        drag.startRotation + (pointerAngle - drag.startPointerAngle),
        e.shiftKey
      );
      setLiveConfig((prev) => ({ ...prev, rotation: nextAngle }));
    } else if (drag.kind === 'corner') {
      const curDist = Math.max(6, Math.hypot(e.clientX - drag.centerX, e.clientY - drag.centerY));
      const scale = curDist / drag.startDist;
      setLiveConfig((prev) =>
        prev.mode === 'text'
          ? { ...prev, fontSize: clampWatermarkFontPx(drag.startSize * scale) }
          : { ...prev, logoScale: clampWatermarkPct(drag.startSize * scale, 5, 100) }
      );
    }
  };

  const handleDragPointerUp = (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setIsDragging(false);
    setIsRotating(false);
    setIsResizing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const changed = JSON.stringify(drag.before) !== JSON.stringify(cfg);
    if (changed) {
      setBoard((prev) => ({
        items: prev.items,
        past: [...prev.past.slice(-29), [drag.before]],
      }));
    }
  };

  const handleOverlayKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      const delta = (e.key === '[' ? -1 : 1) * (e.shiftKey ? 15 : 1);
      commitConfig((prev) => ({
        ...prev,
        rotation: normalizeWatermarkAngle(prev.rotation + delta),
      }));
      return;
    }
    const step = e.shiftKey ? 5 : 1;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    commitConfig((prev) => ({
      ...prev,
      position: 'custom',
      posXPct: clampWatermarkPct(prev.posXPct + dx, 4, 96),
      posYPct: clampWatermarkPct(prev.posYPct + dy, 4, 96),
    }));
  };

  const watermarkDraw = async (
    img: HTMLImageElement,
    { createCanvas }: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }
  ) => {
    const { canvas, ctx } = createCanvas(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, 0, 0);
    ctx.save();
    ctx.globalAlpha = Math.max(0.1, Math.min(1, cfg.opacityPct / 100));

    const centerX = (cfg.posXPct / 100) * canvas.width;
    const centerY = (cfg.posYPct / 100) * canvas.height;
    ctx.translate(centerX, centerY);
    ctx.rotate((cfg.rotation * Math.PI) / 180);

    if (cfg.mode === 'text') {
      ctx.font = `bold ${cfg.fontSize}px sans-serif`;
      ctx.fillStyle = cfg.textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.fillText(cfg.text, 0, 0);
    } else if (logoFile) {
      let logoUrl = '';
      try {
        const loadedLogo = await loadImageElement(logoFile);
        logoUrl = loadedLogo.url;
        const logoImg = loadedLogo.img;
        const targetW = Math.max(16, Math.round((canvas.width * cfg.logoScale) / 100));
        const targetH = Math.max(16, Math.round((targetW * logoImg.naturalHeight) / logoImg.naturalWidth));
        ctx.drawImage(logoImg, -targetW / 2, -targetH / 2, targetW, targetH);
      } finally {
        if (logoUrl) URL.revokeObjectURL(logoUrl);
      }
    }

    ctx.restore();
    return canvas;
  };

  const handleApply = () => {
    if (cfg.mode === 'text' && !cfg.text.trim()) {
      const msg = 'Enter watermark text first.';
      if (isBatch) batch.setError(msg);
      else setError(msg);
      return;
    }
    if (cfg.mode === 'image' && !logoFile) {
      const msg = 'Choose a watermark logo image first.';
      if (isBatch) batch.setError(msg);
      else setError(msg);
      return;
    }
    if (isBatch) {
      const ext = formatExtForMime(outputMime);
      return batch.runBatch({
        settingsKey,
        outputMime,
        quality: 0.92,
        zipName: `razwebtools_watermarked_${batch.items.length}.zip`,
        filenameFor: (file) => `${stripExtension(file.name)}_watermarked.${ext}`,
        draw: watermarkDraw,
      });
    }
    return exportImage(outputMime, 0.92, watermarkDraw, 'Watermark failed.', settingsKey);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    setSizeDraft(null);
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleResetSettings = () => {
    setSizeDraft(null);
    commitConfig(() => INITIAL_IMG_CONFIG);
    setLogoFile(null);
    setError('');
    batch.setError('');
  };

  const handleReset = () => {
    batch.clearAll();
    setBatchPreviewIdx(0);
    setBatchPreviewDims({ w: 0, h: 0 });
    setSizeDraft(null);
    reset(() => {
      setLogoFile(null);
      setBoard({ items: [INITIAL_IMG_CONFIG], past: [] });
    });
  };

  const hasVisibleWatermark =
    (cfg.mode === 'text' && Boolean(cfg.text.trim())) || (cfg.mode === 'image' && Boolean(logoPreviewUrl));

  const previewFontSize =
    activeDims.w > 0 && previewWidth > 0
      ? Math.max(4, (cfg.fontSize * previewWidth) / activeDims.w)
      : Math.max(8, Math.round(cfg.fontSize * 0.45));

  const activeError = isBatch ? batch.error : error;
  const busy = isBatch ? batch.processing : isProcessing;

  return (
    <div className="space-y-5">
      {!sourceFile && !isBatch && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop 1 or multiple images to add a text or logo watermark (supports batch ZIP)"
          formatsLabel="PNG, JPG, WebP, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB per image (up to 30 images in batch)"
          onFileSelected={handleFileSelected}
          onFilesSelected={handleFilesSelected}
        />
      )}

      {activeError && (
        <ToolErrorBanner
          message={activeError}
          onRetry={() => (isBatch ? batch.setError('') : setError(''))}
        />
      )}

      {(isBatch || (sourceFile && previewUrl)) && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          {isBatch ? (
            <BatchImagePanel
              items={batch.items}
              results={batch.results}
              zipBlob={batch.zipBlob}
              zipFilename={batch.zipFilename}
              processing={batch.processing}
              progress={batch.progress}
              isStale={batch.isStale}
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
              onAddFiles={batch.addFiles}
              onRemoveItem={batch.removeItem}
              onReorderItem={batch.reorderItem}
              onClearAll={handleReset}
            />
          ) : (
            sourceFile && (
              <ImageFileHeader
                fileName={sourceFile.name}
                metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
                onReset={handleReset}
                onResetSettings={handleResetSettings}
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
                onFileSelected={handleFileSelected}
              />
            )
          )}

          {activePreviewUrl && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <ActionTooltip label="Undo watermark change">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Undo watermark change"
                      disabled={history.length === 0 || busy}
                      onClick={handleUndo}
                      className="min-h-[44px] min-w-[44px]"
                    >
                      <Undo2 className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reset watermark settings">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reset watermark settings"
                      disabled={busy}
                      onClick={handleResetSettings}
                      className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <span className="inline-flex items-center gap-1.5 ml-1">
                    <Move className="w-3.5 h-3.5" />
                    {isBatch && activeBatchItem
                      ? `Preview (${activeBatchItem.file.name}) · drag box, rotate, resize`
                      : 'Drag to move · top handle rotates · corner handle resizes'}
                  </span>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <span>
                    X {cfg.posXPct}% · Y {cfg.posYPct}% · {cfg.rotation}°
                  </span>
                  {isBatch && batch.items.length > 1 && (
                    <ItemPageNavigator
                      current={safeBatchIdx + 1}
                      total={batch.items.length}
                      prevLabel="Previous batch image"
                      nextLabel="Next batch image"
                      onChange={(next) => setBatchPreviewIdx(next - 1)}
                    />
                  )}
                  <PrecisionControlsMenu
                    label="Controls"
                    title="Placement & Angle"
                    disabled={busy}
                  >
                    <div className="space-y-1.5 pb-2 border-b border-border/60">
                      <span className="text-[11px] font-mono text-muted-foreground block">
                        Position presets
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {POSITIONS.map(([id, preset]) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={cfg.position === id}
                            onClick={() => handlePresetClick(id)}
                            className={`min-h-[44px] px-2.5 text-[11px] font-mono rounded border transition-colors ${
                              cfg.position === id
                                ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                                : 'bg-background text-muted-foreground border-border hover:text-foreground'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Rotation</span>
                        <strong className="text-foreground">{cfg.rotation}°</strong>
                      </span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={cfg.rotation}
                        onChange={(e) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            rotation: normalizeWatermarkAngle(parseInt(e.target.value, 10)),
                          }))
                        }
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Horizontal (X)</span>
                        <strong className="text-foreground">{cfg.posXPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={4}
                        max={96}
                        value={cfg.posXPct}
                        onChange={(e) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            position: 'custom',
                            posXPct: clampWatermarkPct(parseInt(e.target.value, 10), 4, 96),
                          }))
                        }
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Vertical (Y)</span>
                        <strong className="text-foreground">{cfg.posYPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={4}
                        max={96}
                        value={cfg.posYPct}
                        onChange={(e) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            position: 'custom',
                            posYPct: clampWatermarkPct(parseInt(e.target.value, 10), 4, 96),
                          }))
                        }
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Opacity</span>
                        <strong className="text-foreground">{cfg.opacityPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={5}
                        value={cfg.opacityPct}
                        onChange={(e) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            opacityPct: Math.max(10, Math.min(100, parseInt(e.target.value, 10) || 10)),
                          }))
                        }
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    {cfg.mode === 'image' && (
                      <label className="block space-y-1 text-xs font-mono">
                        <span className="flex items-center justify-between text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            Logo width
                            <HelpTooltip
                              label="Logo width limits"
                              text="Supports 5% to 100% of image width. You can also drag the bottom-right corner handle on the preview box."
                            />
                          </span>
                          <strong className="text-foreground">{cfg.logoScale}%</strong>
                        </span>
                        <input
                          type="range"
                          min={5}
                          max={100}
                          value={cfg.logoScale}
                          onChange={(e) =>
                            setLiveConfig((prev) => ({
                              ...prev,
                              logoScale: clampWatermarkPct(parseInt(e.target.value, 10), 5, 100),
                            }))
                          }
                          className="w-full accent-lime-600 cursor-pointer"
                        />
                      </label>
                    )}
                  </PrecisionControlsMenu>
                </div>
              </div>

              <div className="flex justify-center bg-secondary/40 rounded-md px-4 py-10">
                <div
                  ref={stageRef}
                  onPointerDown={handleStageClick}
                  onKeyDown={handleOverlayKeyDown}
                  tabIndex={0}
                  role="application"
                  aria-label="Watermark placement preview. Drag watermark to move, drag top handle to rotate, or use arrow keys and [ / ]."
                  className="relative inline-block rounded border border-border select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-crosshair"
                >
                  <img
                    src={activePreviewUrl}
                    alt="Watermark live preview"
                    draggable={false}
                    onLoad={(e) => {
                      if (isBatch && e.currentTarget.naturalWidth > 0) {
                        setBatchPreviewDims({
                          w: e.currentTarget.naturalWidth,
                          h: e.currentTarget.naturalHeight,
                        });
                      }
                    }}
                    className="max-h-[360px] w-auto block rounded pointer-events-none"
                  />
                  {hasVisibleWatermark && (
                    <div
                      onPointerDown={handleStampPointerDown}
                      onPointerMove={handleDragPointerMove}
                      onPointerUp={handleDragPointerUp}
                      onPointerCancel={handleDragPointerUp}
                      style={{
                        left: `${cfg.posXPct}%`,
                        top: `${cfg.posYPct}%`,
                        transform: `translate(-50%, -50%) rotate(${cfg.rotation}deg)`,
                        width: cfg.mode === 'image' ? `${cfg.logoScale}%` : undefined,
                      }}
                      className={`group absolute rounded-sm border-2 border-dashed transition-colors ${
                        isDragging || isRotating || isResizing
                          ? 'border-primary cursor-grabbing'
                          : 'border-primary/80 hover:border-primary cursor-grab'
                      }`}
                    >
                      <button
                        type="button"
                        onPointerDown={handleRotatePointerDown}
                        onPointerMove={handleDragPointerMove}
                        onPointerUp={handleDragPointerUp}
                        onPointerCancel={handleDragPointerUp}
                        title="Drag to rotate (Shift = 15° steps)"
                        aria-label={`Rotate watermark (${cfg.rotation}°)`}
                        className="absolute -top-9 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary text-primary-foreground border border-foreground shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none after:absolute after:-inset-2 after:content-['']"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      {isRotating && (
                        <span className="absolute -top-16 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-foreground text-background text-[10px] font-mono whitespace-nowrap pointer-events-none">
                          {cfg.rotation}°
                        </span>
                      )}
                      {isResizing && (
                        <span className="absolute -bottom-9 -right-2 px-1.5 py-0.5 rounded bg-foreground text-background text-[10px] font-mono whitespace-nowrap pointer-events-none">
                          {cfg.mode === 'text' ? `${cfg.fontSize}px` : `${cfg.logoScale}%`}
                        </span>
                      )}
                      <span
                        aria-hidden="true"
                        className="absolute -top-2 left-1/2 -translate-x-1/2 w-px h-2 bg-primary pointer-events-none"
                      />
                      <span
                        role="slider"
                        aria-label="Resize watermark"
                        aria-valuemin={cfg.mode === 'text' ? 4 : 5}
                        aria-valuemax={cfg.mode === 'text' ? 5000 : 100}
                        aria-valuenow={cfg.mode === 'text' ? cfg.fontSize : cfg.logoScale}
                        onPointerDown={handleCornerPointerDown}
                        onPointerMove={handleDragPointerMove}
                        onPointerUp={handleDragPointerUp}
                        onPointerCancel={handleDragPointerUp}
                        title="Drag corner to resize text or logo"
                        className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary border-2 border-foreground shadow cursor-nwse-resize touch-none after:absolute after:-inset-2 after:content-['']"
                      />
                      {cfg.mode === 'text' ? (
                        <span
                          style={{
                            color: cfg.textColor,
                            opacity: cfg.opacityPct / 100,
                            fontSize: `${previewFontSize}px`,
                            lineHeight: 1,
                            textShadow: '0 1px 4px rgba(0,0,0,0.45)',
                          }}
                          className="block px-1 py-0.5 font-bold font-sans pointer-events-none whitespace-nowrap"
                        >
                          {cfg.text}
                        </span>
                      ) : (
                        <img
                          src={logoPreviewUrl}
                          alt="Logo overlay preview"
                          draggable={false}
                          style={{ opacity: cfg.opacityPct / 100 }}
                          className="block w-full h-auto pointer-events-none"
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Watermark Controls (flat dividers, no stacked box cards) */}
          <div className="space-y-4 pt-3 border-t border-border">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {(['text', 'image'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={cfg.mode === m}
                  onClick={() => {
                    commitConfig((prev) => ({ ...prev, mode: m }));
                    if (error) setError('');
                  }}
                  className={`min-h-[40px] px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                    cfg.mode === m
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {m === 'text' ? 'Text Watermark' : 'Logo Image'}
                </button>
              ))}
            </div>

            {cfg.mode === 'text' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="img-wm-text" className="text-xs font-mono text-muted-foreground block">
                    Watermark text
                  </label>
                  <input
                    id="img-wm-text"
                    type="text"
                    value={cfg.text}
                    onChange={(e) => {
                      setLiveConfig((prev) => ({ ...prev, text: e.target.value }));
                      if (error) setError('');
                    }}
                    className="w-full h-11 px-3 text-sm bg-background border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <label htmlFor="img-wm-size" className="text-xs font-mono text-muted-foreground">
                      Size (px) &amp; Color
                    </label>
                    <HelpTooltip
                      label="Font size limits"
                      text="Minimum 4 px, maximum 5000 px. You can also drag the bottom-right corner handle on the preview box to stretch or shrink text directly."
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="img-wm-size"
                      type="number"
                      min={4}
                      max={5000}
                      value={sizeDraft ?? cfg.fontSize}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setSizeDraft(raw);
                        const parsed = parseInt(raw, 10);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          setLiveConfig((prev) => ({
                            ...prev,
                            fontSize: clampWatermarkFontPx(parsed, 1, 5000),
                          }));
                        }
                      }}
                      onBlur={() => {
                        const parsed = parseInt(sizeDraft ?? '', 10);
                        setSizeDraft(null);
                        setLiveConfig((prev) => ({
                          ...prev,
                          fontSize: clampWatermarkFontPx(
                            Number.isFinite(parsed) ? parsed : prev.fontSize,
                            4,
                            5000
                          ),
                        }));
                      }}
                      className="w-full h-11 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                    />
                    <input
                      type="color"
                      value={cfg.textColor}
                      aria-label="Watermark text color"
                      onChange={(e) => commitConfig((prev) => ({ ...prev, textColor: e.target.value }))}
                      className="h-11 w-12 p-1 bg-background border border-border rounded-md cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">
                  Logo image (PNG recommended)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    setLogoFile(e.target.files?.[0] ?? null);
                    if (error) setError('');
                  }}
                  className="text-xs font-mono file:mr-3 file:px-3 file:py-2 file:rounded file:border file:border-border file:bg-background file:text-foreground cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Unboxed Inline Summary */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-4 sm:gap-x-5 gap-y-1.5 py-2.5 border-y border-border-subtle text-xs font-mono text-muted-foreground tabular-nums">
            <span>{cfg.mode === 'text' ? 'Text stamp' : 'Logo image'}</span>
            <span>
              Opacity <strong className="text-foreground">{cfg.opacityPct}%</strong> · Angle{' '}
              <strong className="text-foreground">{cfg.rotation}°</strong>
            </span>
            <span>
              Format:{' '}
              <strong className="text-foreground">
                {outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG'}
              </strong>
            </span>
            <span>
              {isBatch ? `${batch.items.length} images` : dims.w > 0 ? `${dims.w}×${dims.h}` : '—'}
            </span>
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
                  aria-pressed={outputMime === fmt.id}
                  disabled={busy}
                  onClick={() => setOutputMime(fmt.id)}
                  className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                    outputMime === fmt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto justify-end">
              {!isBatch && (
                <>
                  <input
                    ref={promoteInputRef}
                    type="file"
                    multiple
                    accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="sr-only"
                    onChange={(e) => {
                      promoteToBatch(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => promoteInputRef.current?.click()}
                    className="min-h-[44px]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Add more for Batch ZIP
                  </Button>
                </>
              )}

              <Button
                type="button"
                disabled={busy}
                onClick={handleApply}
                className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                <Stamp className="w-4 h-4 mr-1.5" />
                {busy
                  ? 'Applying...'
                  : isBatch
                    ? `Watermark ${batch.items.length} Images (ZIP)`
                    : 'Apply Watermark'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && <StaleResultNotice />}

      {!isBatch && resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Watermarked preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() =>
                downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_watermarked.${resultSnapshot.ext}`)
              }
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

export default ImageWatermarkTool;
