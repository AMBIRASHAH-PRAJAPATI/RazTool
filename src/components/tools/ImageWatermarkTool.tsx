import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  ImagePlus,
  Plus,
  RotateCcw,
  RotateCw,
  Stamp,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { ColorPicker } from '@/components/ui/color-picker';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import { toast } from '@/components/ui/toast';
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
import { useIsMobile } from '@/lib/useIsMobile';
import {
  clampWatermarkFontPx,
  clampWatermarkPct,
  normalizeWatermarkAngle,
  snapWatermarkAngle,
} from '@/lib/watermarkUtils';
import { BatchImagePanel } from './BatchImagePanel';
import {
  ToolErrorBanner,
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

  const isMobile = useIsMobile();
  const batch = useImageBatch();
  const promoteInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [board, setBoard] = useState<ReorderHistoryState<ImageWatermarkConfig>>({
    items: [INITIAL_IMG_CONFIG],
    past: [],
  });
  const cfg = board.items[0] ?? INITIAL_IMG_CONFIG;
  const history = board.past;

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(0);
  const [batchPreviewIdx, setBatchPreviewIdx] = useState(0);
  const [batchPreviewDims, setBatchPreviewDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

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
    if (files.length === 1) {
      void handleFileSelected(files[0]);
      return;
    }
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
    if (
      e.target !== e.currentTarget &&
      !(e.target instanceof HTMLImageElement && e.target.alt === 'Watermark live preview')
    ) {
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
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleResetSettings = () => {
    commitConfig(() => INITIAL_IMG_CONFIG);
    setLogoFile(null);
    setOutputMime('image/png');
    setError('');
    batch.setError('');
  };

  const handleReset = () => {
    batch.clearAll();
    setBatchPreviewIdx(0);
    setBatchPreviewDims({ w: 0, h: 0 });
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
  const hasFreshSingleResult = Boolean(!isBatch && resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (cfg.rotation !== 0 ? 1 : 0) +
    (cfg.opacityPct !== 65 ? 1 : 0) +
    (cfg.position !== 'bottom-right' ? 1 : 0) +
    (cfg.mode === 'image' && cfg.logoScale !== 20 ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Position presets</span>
        <div className="flex flex-wrap gap-1.5">
          {POSITIONS.map(([id, preset]) => (
            <button
              key={id}
              type="button"
              aria-pressed={cfg.position === id}
              onClick={() => handlePresetClick(id)}
              className={`min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
                cfg.position === id
                  ? 'border-primary bg-primary-soft text-primary-ink'
                  : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-border-subtle">
        <SliderField
          label="Rotation"
          value={cfg.rotation}
          min={-180}
          max={180}
          step={1}
          unit="°"
          onValueChange={(val) =>
            setLiveConfig((prev) => ({ ...prev, rotation: normalizeWatermarkAngle(val) }))
          }
        />
        <SliderField
          label="Horizontal (X)"
          value={cfg.posXPct}
          min={4}
          max={96}
          step={1}
          unit="%"
          onValueChange={(val) =>
            setLiveConfig((prev) => ({
              ...prev,
              position: 'custom',
              posXPct: clampWatermarkPct(val, 4, 96),
            }))
          }
        />
        <SliderField
          label="Vertical (Y)"
          value={cfg.posYPct}
          min={4}
          max={96}
          step={1}
          unit="%"
          onValueChange={(val) =>
            setLiveConfig((prev) => ({
              ...prev,
              position: 'custom',
              posYPct: clampWatermarkPct(val, 4, 96),
            }))
          }
        />
        <SliderField
          label="Opacity"
          value={cfg.opacityPct}
          min={10}
          max={100}
          step={5}
          unit="%"
          onValueChange={(val) =>
            setLiveConfig((prev) => ({
              ...prev,
              opacityPct: Math.max(10, Math.min(100, val)),
            }))
          }
        />
      </div>

      {cfg.mode === 'image' && (
        <div className="pt-3 border-t border-border-subtle">
          <SliderField
            label={
              <span className="inline-flex items-center gap-1">
                Logo width
                <HelpTooltip
                  label="Logo width limits"
                  text="Supports 5% to 100% of image width. You can also drag the bottom-right corner handle on the preview box."
                />
              </span>
            }
            value={cfg.logoScale}
            min={5}
            max={100}
            step={1}
            unit="%"
            onValueChange={(val) =>
              setLiveConfig((prev) => ({
                ...prev,
                logoScale: clampWatermarkPct(val, 5, 100),
              }))
            }
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={outputMime}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => setOutputMime(val as ImageOutputMime)}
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

  const batchProgressPct =
    isBatch && batch.progress.total > 0
      ? Math.round((batch.progress.done / batch.progress.total) * 100)
      : null;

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
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          setLogoFile(e.target.files?.[0] ?? null);
          if (error) setError('');
          e.target.value = '';
        }}
      />

      {!sourceFile && !isBatch && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            multiple
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            title="Drop one or more images to watermark"
            formatsHint="PNG, JPG, WebP, GIF, BMP"
            limitHint="Max 50 MB each · up to 30 images in batch"
            onFiles={handleFilesSelected}
          />
          {activeError && (
            <ToolErrorBanner
              message={activeError}
              onRetry={() => (isBatch ? batch.setError('') : setError(''))}
            />
          )}
        </div>
      )}

      {(isBatch || (sourceFile && previewUrl)) && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={busy || undefined}
            aria-hidden={busy || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p
                  className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground"
                  title={isBatch ? `${batch.items.length} images selected` : sourceFile?.name}
                >
                  {isBatch ? `${batch.items.length} images queued` : sourceFile?.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {isBatch
                    ? `Opacity ${cfg.opacityPct}% · ${cfg.rotation}° · ${formatExtForMime(outputMime).toUpperCase()}`
                    : `${formatBytes(sourceFile?.size ?? 0)} · ${dims.w}×${dims.h} · ${cfg.opacityPct}% · ${cfg.rotation}°`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Undo watermark change">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo watermark change"
                      disabled={history.length === 0 || busy}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  {!isBatch && (
                    <ActionTooltip label="Replace image">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Replace image"
                        disabled={busy}
                        onClick={() => replaceInputRef.current?.click()}
                      >
                        <FilePlus2 className="size-4" />
                      </Button>
                    </ActionTooltip>
                  )}
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={busy}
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
                  controlsId="img-watermark-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshSingleResult && resultBlob && resultSnapshot && sourceFile ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_watermarked.${resultSnapshot.ext}`);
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
                    loading={busy}
                    disabled={busy}
                    onClick={handleApply}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!busy && <Stamp className="size-4" />}
                    {isBatch ? `Watermark ${batch.items.length} (ZIP)` : 'Apply Watermark'}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-watermark-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize watermark"
                description="Presets, position, rotation, opacity, and output format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {/* Primary Watermark Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  value={cfg.mode}
                  ariaLabel="Watermark type"
                  size="sm"
                  onValueChange={(m) => {
                    commitConfig((prev) => ({ ...prev, mode: m as 'text' | 'image' }));
                    if (error) setError('');
                  }}
                  options={[
                    { value: 'text', label: 'Text' },
                    { value: 'image', label: 'Logo image' },
                  ]}
                />

                {!isBatch && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => promoteInputRef.current?.click()}
                  >
                    <Plus className="size-3.5" />
                    Add more (ZIP)
                  </Button>
                )}
              </div>

              {cfg.mode === 'text' ? (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_176px_auto] gap-3 items-end">
                  <div className="space-y-1">
                    <label htmlFor="img-wm-text" className="text-xs font-semibold text-foreground block">
                      Watermark text
                    </label>
                    <Input
                      id="img-wm-text"
                      type="text"
                      value={cfg.text}
                      placeholder="CONFIDENTIAL"
                      onChange={(e) => {
                        setLiveConfig((prev) => ({ ...prev, text: e.target.value }));
                        if (error) setError('');
                      }}
                    />
                  </div>
                  <div className="flex items-end gap-3 sm:contents">
                    <div className="space-y-1 flex-1 sm:flex-initial">
                      <div className="flex items-center gap-1">
                        <label htmlFor="img-wm-size" className="text-xs font-semibold text-foreground">
                          Size
                        </label>
                        <HelpTooltip
                          label="Font size limits"
                          text="4 px to 5000 px. Drag the corner handle on the preview box to resize visually."
                        />
                      </div>
                      <NumberField
                        id="img-wm-size"
                        ariaLabel="Watermark font size in pixels"
                        value={cfg.fontSize}
                        min={4}
                        max={5000}
                        step={2}
                        unit="px"
                        className="w-full"
                        onValueChange={(val) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            fontSize: clampWatermarkFontPx(val, 4, 5000),
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1 shrink-0">
                      <span className="text-xs font-semibold text-foreground block">Color</span>
                      <ColorPicker
                        value={cfg.textColor}
                        ariaLabel="Watermark text color"
                        onValueChange={(hex) =>
                          commitConfig((prev) => ({ ...prev, textColor: hex }))
                        }
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => logoInputRef.current?.click()}
                  >
                    <ImagePlus className="size-4" />
                    {logoFile ? 'Change logo' : 'Choose logo image'}
                  </Button>
                  <span className="font-mono text-xs text-muted-foreground truncate">
                    {logoFile ? logoFile.name : 'PNG with transparency recommended'}
                  </span>
                </div>
              )}

              {/* Interactive Preview Stage */}
              {activePreviewUrl && (
                <div className="space-y-2">
                  <div className="relative flex justify-center bg-surface-sunken rounded-lg px-4 py-10">
                    {isBatch && batch.items.length > 1 && (
                      <>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          aria-label="Previous image"
                          disabled={safeBatchIdx <= 0}
                          onClick={() => setBatchPreviewIdx((i) => Math.max(0, i - 1))}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 rounded-full bg-card/95 shadow-sm"
                        >
                          <ChevronLeft className="size-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          aria-label="Next image"
                          disabled={safeBatchIdx >= batch.items.length - 1}
                          onClick={() =>
                            setBatchPreviewIdx((i) => Math.min(batch.items.length - 1, i + 1))
                          }
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 rounded-full bg-card/95 shadow-sm"
                        >
                          <ChevronRight className="size-4" />
                        </Button>
                      </>
                    )}

                    <div
                      ref={stageRef}
                      onPointerDown={handleStageClick}
                      onKeyDown={handleOverlayKeyDown}
                      tabIndex={0}
                      role="application"
                      aria-label="Watermark placement preview. Drag watermark to move, drag top handle to rotate, or use arrow keys and [ / ]."
                      className="relative inline-block rounded border border-border-subtle select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-crosshair"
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
                            aria-label={`Rotate watermark (${cfg.rotation}°)`}
                            className="absolute -top-9 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary text-primary-foreground border border-border-strong shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none after:absolute after:-inset-2 after:content-['']"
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
                            className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary border-2 border-card shadow cursor-nwse-resize touch-none after:absolute after:-inset-2 after:content-['']"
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

                    {isBatch && batch.items.length > 1 && (
                      <span className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-card/95 border border-border-subtle font-mono text-[11px] font-medium text-foreground tabular-nums">
                        {safeBatchIdx + 1} / {batch.items.length}
                      </span>
                    )}
                  </div>

                  <p className="text-center font-mono text-[11px] text-muted-foreground tabular-nums">
                    Drag to move, top handle rotates, corner handle resizes · X {cfg.posXPct}% · Y {cfg.posYPct}% · {cfg.rotation}°
                  </p>
                </div>
              )}

              {/* Batch Queue Panel (flat section) */}
              {isBatch && (
                <div className="pt-3 border-t border-border-subtle">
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
                </div>
              )}

              {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Watermark settings changed. Apply again to update the download.
                </p>
              )}

              {activeError && (
                <ToolErrorBanner
                  message={activeError}
                  onRetry={() => (isBatch ? batch.setError('') : setError(''))}
                />
              )}
            </div>
          </div>

          {hasFreshSingleResult && resultBlob && resultUrl && resultSnapshot && sourceFile && (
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
                      {stripExtension(sourceFile.name)}_watermarked.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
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
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_watermarked.${resultSnapshot.ext}`);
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
                  alt="Watermarked output"
                  className="max-h-[260px] w-auto rounded border border-border-subtle object-contain"
                />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={busy}
            title={isBatch ? 'Watermarking images…' : 'Applying watermark…'}
            progress={batchProgressPct}
            stage="process"
            detail={
              isBatch
                ? `${batch.progress.done} of ${batch.progress.total} complete`
                : 'Stamping watermark locally in your browser'
            }
          />
        </div>
      )}
    </div>
  );
};

export default ImageWatermarkTool;
