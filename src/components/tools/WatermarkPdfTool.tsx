import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  ImagePlus,
  RotateCcw,
  RotateCw,
  Stamp,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { ColorPicker } from '@/components/ui/color-picker';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension, validateImageFile } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  commitReorderStep,
  createInitialPdfPageScope,
  resolvePdfPageScope,
  undoReorderStep,
  type PdfPageScopeState,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { hexToPdfRgb } from '@/lib/pdfLibHelpers';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import {
  clampWatermarkFontPt,
  clampWatermarkPct,
  computeWatermarkTileGrid,
  normalizeWatermarkAngle,
  snapWatermarkAngle,
} from '@/lib/watermarkUtils';
import { PdfOutputPreview, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

type WatermarkType = 'text' | 'image';
type WatermarkPlacement = 'diagonal' | 'tiled' | 'center' | 'bottom-right' | 'top-right' | 'custom';

interface WatermarkPdfConfig {
  wmType: WatermarkType;
  wmText: string;
  placement: WatermarkPlacement;
  posXPct: number;
  posYPct: number;
  fontSize: number;
  opacityPct: number;
  colorHex: string;
  angleDeg: number;
  logoScalePct: number;
}

const INITIAL_CONFIG: WatermarkPdfConfig = {
  wmType: 'text',
  wmText: 'CONFIDENTIAL',
  placement: 'diagonal',
  posXPct: 50,
  posYPct: 50,
  fontSize: 44,
  opacityPct: 32,
  colorHex: '#141413',
  angleDeg: 35,
  logoScalePct: 28,
};

const COLOR_SWATCHES = ['#141413', '#dc2626', '#2563eb', '#65a30d', '#ffffff'];

function centeredRotatedOrigin(
  cx: number,
  cy: number,
  boxW: number,
  boxH: number,
  angleDeg: number
) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx - (boxW / 2) * Math.cos(rad) + (boxH / 2) * Math.sin(rad),
    y: cy - (boxW / 2) * Math.sin(rad) - (boxH / 2) * Math.cos(rad),
  };
}

async function toPngBytes(file: File): Promise<Uint8Array> {
  if (file.type === 'image/png') {
    return new Uint8Array(await file.arrayBuffer());
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode watermark logo image.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!pngBlob) throw new Error('Could not encode watermark logo as PNG.');
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

const WatermarkPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [board, setBoard] = useState<ReorderHistoryState<WatermarkPdfConfig>>({
    items: [INITIAL_CONFIG],
    past: [],
  });
  const cfg = board.items[0] ?? INITIAL_CONFIG;
  const history = board.past;

  const [boxPadX, setBoxPadX] = useState(6);
  const [boxPadY, setBoxPadY] = useState(2);
  const [rotatingActive, setRotatingActive] = useState(false);
  const [resizingActive, setResizingActive] = useState(false);
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<
    | {
        kind: 'move';
        before: WatermarkPdfConfig;
        startClientX: number;
        startClientY: number;
        startX: number;
        startY: number;
      }
    | {
        kind: 'rotate';
        before: WatermarkPdfConfig;
        centerX: number;
        centerY: number;
        startPointerAngle: number;
        startAngleDeg: number;
      }
    | {
        kind: 'corner';
        before: WatermarkPdfConfig;
        centerX: number;
        centerY: number;
        startDist: number;
        startSize: number;
      }
    | { kind: 'expand-x'; startClientX: number; startPadX: number }
    | { kind: 'expand-y'; startClientY: number; startPadY: number }
    | null
  >(null);

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logoPreview = useObjectUrl();
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ pageCount: number }>();
  const { syncSettingsKey } = job;

  const commitConfig = (updater: (prev: WatermarkPdfConfig) => WatermarkPdfConfig) => {
    setBoard((prev) => commitReorderStep(prev, (arr) => [updater(arr[0] ?? INITIAL_CONFIG)]));
  };

  const setLiveConfig = (updater: (prev: WatermarkPdfConfig) => WatermarkPdfConfig) => {
    setBoard((prev) => ({ ...prev, items: [updater(prev.items[0] ?? INITIAL_CONFIG)] }));
  };

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${cfg.wmType}:${cfg.wmText}:${cfg.placement}:${cfg.posXPct}:${cfg.posYPct}:${cfg.fontSize}:${cfg.opacityPct}:${cfg.colorHex}:${cfg.angleDeg}:${logoFile?.name ?? ''}:${cfg.logoScalePct}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 520);
      job.clearResult();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`);
    } finally {
      setInspecting(false);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setCurrentPage(clamped);
    setPageLoading(true);
    try {
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 560);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Keep previous preview if transient decode error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const selectPlacementPreset = (pos: Exclude<WatermarkPlacement, 'custom'>) => {
    commitConfig((prev) => {
      if (pos === 'diagonal') {
        return {
          ...prev,
          placement: pos,
          posXPct: 50,
          posYPct: 50,
          angleDeg: prev.angleDeg === 0 ? 35 : prev.angleDeg,
        };
      }
      if (pos === 'center') {
        return { ...prev, placement: pos, posXPct: 50, posYPct: 50, angleDeg: 0 };
      }
      if (pos === 'bottom-right') {
        return { ...prev, placement: pos, posXPct: 78, posYPct: 86, angleDeg: 0 };
      }
      if (pos === 'top-right') {
        return { ...prev, placement: pos, posXPct: 78, posYPct: 14, angleDeg: 0 };
      }
      return {
        ...prev,
        placement: 'tiled',
        posXPct: 50,
        posYPct: 50,
        angleDeg: prev.angleDeg === 0 ? 35 : prev.angleDeg,
      };
    });
  };

  const beginStampMove = (e: PointerEvent<HTMLElement>) => {
    if (cfg.placement === 'tiled') return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'move',
      before: cfg,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: cfg.posXPct,
      startY: cfg.posYPct,
    };
  };

  const beginStampRotate = (e: PointerEvent<HTMLElement>) => {
    if (cfg.placement === 'tiled') return;
    const el = stageRef.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    const centerX = rect.left + (rect.width * cfg.posXPct) / 100;
    const centerY = rect.top + (rect.height * cfg.posYPct) / 100;
    const startPointerAngle = (-Math.atan2(e.clientX - centerX, -(e.clientY - centerY)) * 180) / Math.PI;
    e.currentTarget.setPointerCapture(e.pointerId);
    setRotatingActive(true);
    dragRef.current = {
      kind: 'rotate',
      before: cfg,
      centerX,
      centerY,
      startPointerAngle,
      startAngleDeg: cfg.angleDeg,
    };
  };

  const beginStampCorner = (e: PointerEvent<HTMLElement>) => {
    if (cfg.placement === 'tiled') return;
    const el = stageRef.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    const centerX = rect.left + (rect.width * cfg.posXPct) / 100;
    const centerY = rect.top + (rect.height * cfg.posYPct) / 100;
    const startDist = Math.max(16, Math.hypot(e.clientX - centerX, e.clientY - centerY));
    e.currentTarget.setPointerCapture(e.pointerId);
    setResizingActive(true);
    dragRef.current = {
      kind: 'corner',
      before: cfg,
      centerX,
      centerY,
      startDist,
      startSize: cfg.wmType === 'text' ? cfg.fontSize : cfg.logoScalePct,
    };
  };

  const beginStampExpand = (axis: 'expand-x' | 'expand-y', e: PointerEvent<HTMLElement>) => {
    if (cfg.placement === 'tiled') return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current =
      axis === 'expand-x'
        ? { kind: 'expand-x', startClientX: e.clientX, startPadX: boxPadX }
        : { kind: 'expand-y', startClientY: e.clientY, startPadY: boxPadY };
  };

  const handleStampPointerMove = (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const el = stageRef.current;
    if (!drag || !el) return;

    if (drag.kind === 'move') {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
      setLiveConfig((prev) => ({
        ...prev,
        placement: 'custom',
        posXPct: clampWatermarkPct(drag.startX + dxPct, 8, 92),
        posYPct: clampWatermarkPct(drag.startY + dyPct, 8, 92),
      }));
    } else if (drag.kind === 'rotate') {
      const pointerAngle =
        (-Math.atan2(e.clientX - drag.centerX, -(e.clientY - drag.centerY)) * 180) / Math.PI;
      const delta = pointerAngle - drag.startPointerAngle;
      const nextAngle = snapWatermarkAngle(drag.startAngleDeg + delta, e.shiftKey);
      setLiveConfig((prev) => ({
        ...prev,
        placement: prev.placement === 'diagonal' || prev.placement === 'tiled' ? prev.placement : 'custom',
        angleDeg: nextAngle,
      }));
    } else if (drag.kind === 'corner') {
      const curDist = Math.max(6, Math.hypot(e.clientX - drag.centerX, e.clientY - drag.centerY));
      const scale = curDist / drag.startDist;
      setLiveConfig((prev) =>
        prev.wmType === 'text'
          ? { ...prev, fontSize: clampWatermarkFontPt(drag.startSize * scale) }
          : { ...prev, logoScalePct: clampWatermarkPct(drag.startSize * scale, 10, 100) }
      );
    } else if (drag.kind === 'expand-x') {
      const dx = (e.clientX - drag.startClientX) * 0.5;
      setBoxPadX(Math.max(4, Math.min(80, Math.round(drag.startPadX + dx))));
    } else if (drag.kind === 'expand-y') {
      const dy = (e.clientY - drag.startClientY) * 0.5;
      setBoxPadY(Math.max(2, Math.min(60, Math.round(drag.startPadY + dy))));
    }
  };

  const handleStampPointerUp = (e: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setRotatingActive(false);
    setResizingActive(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if ('before' in drag) {
      const changed = JSON.stringify(drag.before) !== JSON.stringify(cfg);
      if (changed) {
        setBoard((prev) => ({
          items: prev.items,
          past: [...prev.past.slice(-29), [drag.before]],
        }));
      }
    }
  };

  const handleStampKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (cfg.placement === 'tiled') return;
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      const step = e.shiftKey ? 15 : 1;
      const dir = e.key === '[' ? 1 : -1;
      commitConfig((prev) => ({
        ...prev,
        angleDeg: normalizeWatermarkAngle(prev.angleDeg + dir * step),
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
      placement: 'custom',
      posXPct: clampWatermarkPct(prev.posXPct + dx, 8, 92),
      posYPct: clampWatermarkPct(prev.posYPct + dy, 8, 92),
    }));
  };

  const handleLogoSelected = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      job.setError(`Logo image: ${err}`);
      return;
    }
    job.setError('');
    setLogoFile(file);
    logoPreview.setFromBlob(file);
    commitConfig((prev) => ({ ...prev, wmType: 'image' }));
  };

  const handleUndo = () => {
    if (history.length === 0 || job.processing) return;
    setSizeDraft(null);
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleResetSettings = () => {
    setSizeDraft(null);
    commitConfig(() => INITIAL_CONFIG);
    setBoxPadX(6);
    setBoxPadY(2);
  };

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };

  const previewTileGrid = useMemo(() => {
    const labelLen = Math.max(4, cfg.wmText.trim().length || 9);
    const estW =
      cfg.wmType === 'text'
        ? labelLen * cfg.fontSize * 0.58
        : Math.max(24, (pageSizePt.w * cfg.logoScalePct) / 100);
    const estH = cfg.wmType === 'text' ? cfg.fontSize : estW * 0.5;
    return computeWatermarkTileGrid(pageSizePt.w, pageSizePt.h, estW, estH, cfg.angleDeg);
  }, [cfg.wmType, cfg.wmText, cfg.fontSize, cfg.logoScalePct, cfg.angleDeg, pageSizePt]);

  const handleApply = async () => {
    if (!sourceFile) return;

    if (cfg.wmType === 'text' && !cfg.wmText.trim()) {
      job.setError('Enter watermark text before exporting.');
      return;
    }
    if (cfg.wmType === 'image' && !logoFile) {
      job.setError('Choose a PNG, JPG, or WebP logo image for image watermark mode.');
      return;
    }

    const parsed = resolvePdfPageScope(pageScope, pageCount);
    if (parsed.error) {
      job.setError(parsed.error);
      return;
    }
    const targetPages = parsed.pages;

    const base = stripExtension(sourceFile.name);
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${targetPages.length} ${targetPages.length === 1 ? 'page' : 'pages'} stamped`,
      filename: `${base}_watermarked.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF document...');
        setProgress(10);
        const { PDFDocument, StandardFonts, degrees, rgb } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes);

        const opacity = Math.max(0.05, Math.min(1, cfg.opacityPct / 100));
        const effAngle = cfg.angleDeg;

        let textFont: Awaited<ReturnType<typeof doc.embedFont>> | null = null;
        let embeddedImg: Awaited<ReturnType<typeof doc.embedPng>> | null = null;

        if (cfg.wmType === 'text') {
          textFont = await doc.embedFont(StandardFonts.HelveticaBold);
        } else if (logoFile) {
          setStatus('Embedding watermark image...');
          const pngBytes = await toPngBytes(logoFile);
          embeddedImg = await doc.embedPng(pngBytes);
        }

        const pdfRgb = hexToPdfRgb(cfg.colorHex);
        const textColor = rgb(pdfRgb.r, pdfRgb.g, pdfRgb.b);
        const allPages = doc.getPages();

        for (let idx = 0; idx < targetPages.length; idx++) {
          if (isCancelled()) throw new Error('Cancelled');
          const page = allPages[targetPages[idx] - 1];
          if (!page) continue;

          const crop = page.getCropBox();
          const originX = crop.x;
          const originY = crop.y;
          const w = crop.width;
          const h = crop.height;

          if (cfg.wmType === 'text' && textFont) {
            const label = cfg.wmText.trim();
            const textW = textFont.widthOfTextAtSize(label, cfg.fontSize);
            const textH = cfg.fontSize * 0.72;
            if (cfg.placement === 'tiled') {
              const grid = computeWatermarkTileGrid(w, h, textW, textH, effAngle);
              for (const cell of grid.points) {
                const pt = centeredRotatedOrigin(originX + cell.cx, originY + cell.cy, textW, textH, effAngle);
                page.drawText(label, {
                  x: pt.x,
                  y: pt.y,
                  size: cfg.fontSize,
                  font: textFont,
                  color: textColor,
                  opacity,
                  rotate: degrees(effAngle),
                });
              }
            } else {
              const cx = originX + (w * cfg.posXPct) / 100;
              const cy = originY + h * (1 - cfg.posYPct / 100);
              const pt = centeredRotatedOrigin(cx, cy, textW, textH, effAngle);
              page.drawText(label, {
                x: pt.x,
                y: pt.y,
                size: cfg.fontSize,
                font: textFont,
                color: textColor,
                opacity,
                rotate: degrees(effAngle),
              });
            }
          } else if (embeddedImg) {
            const drawW = Math.max(24, (w * cfg.logoScalePct) / 100);
            const drawH = drawW * (embeddedImg.height / Math.max(1, embeddedImg.width));
            if (cfg.placement === 'tiled') {
              const grid = computeWatermarkTileGrid(w, h, drawW, drawH, effAngle);
              for (const cell of grid.points) {
                const pt = centeredRotatedOrigin(originX + cell.cx, originY + cell.cy, drawW, drawH, effAngle);
                page.drawImage(embeddedImg, {
                  x: pt.x,
                  y: pt.y,
                  width: drawW,
                  height: drawH,
                  opacity,
                  rotate: degrees(effAngle),
                });
              }
            } else {
              const cx = originX + (w * cfg.posXPct) / 100;
              const cy = originY + h * (1 - cfg.posYPct / 100);
              const pt = centeredRotatedOrigin(cx, cy, drawW, drawH, effAngle);
              page.drawImage(embeddedImg, {
                x: pt.x,
                y: pt.y,
                width: drawW,
                height: drawH,
                opacity,
                rotate: degrees(effAngle),
              });
            }
          }

          setProgress(15 + Math.round(((idx + 1) / targetPages.length) * 75));
        }

        setStatus('Saving watermarked PDF...');
        const outBytes = await doc.save();
        setProgress(100);
        return new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      },
    });
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    previewThumb.clear();
    logoPreview.clear();
    setSourceFile(null);
    setLogoFile(null);
    setPageCount(0);
    setBoard({ items: [INITIAL_CONFIG], past: [] });
  };

  const previewFontPx = Math.max(10, Math.round((cfg.fontSize / Math.max(300, pageSizePt.w)) * 280));
  const currentInRange = resolvedScope.pages.includes(currentPage);
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCustomCount =
    (cfg.wmType !== INITIAL_CONFIG.wmType ? 1 : 0) +
    (cfg.placement !== INITIAL_CONFIG.placement ? 1 : 0) +
    (cfg.fontSize !== INITIAL_CONFIG.fontSize ? 1 : 0) +
    (cfg.opacityPct !== INITIAL_CONFIG.opacityPct ? 1 : 0) +
    (cfg.colorHex.toLowerCase() !== INITIAL_CONFIG.colorHex.toLowerCase() ? 1 : 0) +
    (pageScope.mode !== 'all' ? 1 : 0);

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const customizeContent = (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Placement</span>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'diagonal', label: 'Diagonal' },
            { id: 'tiled', label: 'Tiled grid' },
            { id: 'center', label: 'Center' },
            { id: 'bottom-right', label: 'Bottom right' },
            { id: 'top-right', label: 'Top right' },
          ] as const).map((pos) => (
            <button
              key={pos.id}
              type="button"
              aria-pressed={cfg.placement === pos.id}
              onClick={() => selectPlacementPreset(pos.id)}
              className={`min-h-[36px] px-3 text-xs font-medium rounded-md border transition-colors ${
                cfg.placement === pos.id
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-foreground-secondary border-border-control/55 hover:border-border-strong hover:text-foreground'
              }`}
            >
              {pos.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <SliderField
          label="Rotation"
          min={-180}
          max={180}
          step={5}
          value={cfg.angleDeg}
          unit="°"
          onValueChange={(val) =>
            setLiveConfig((prev) => ({
              ...prev,
              angleDeg: normalizeWatermarkAngle(val),
            }))
          }
        />
        <SliderField
          label="Opacity"
          min={10}
          max={90}
          value={cfg.opacityPct}
          unit="%"
          onValueChange={(val) =>
            setLiveConfig((prev) => ({
              ...prev,
              opacityPct: Math.max(10, Math.min(90, val || 10)),
            }))
          }
        />
        {cfg.placement !== 'tiled' && (
          <>
            <SliderField
              label="Horizontal (X)"
              min={8}
              max={92}
              value={cfg.posXPct}
              unit="%"
              onValueChange={(val) =>
                setLiveConfig((prev) => ({
                  ...prev,
                  placement: 'custom',
                  posXPct: clampWatermarkPct(val, 8, 92),
                }))
              }
            />
            <SliderField
              label="Vertical (Y)"
              min={8}
              max={92}
              value={cfg.posYPct}
              unit="%"
              onValueChange={(val) =>
                setLiveConfig((prev) => ({
                  ...prev,
                  placement: 'custom',
                  posYPct: clampWatermarkPct(val, 8, 92),
                }))
              }
            />
          </>
        )}
        {cfg.wmType === 'image' && (
          <SliderField
            label="Logo width"
            min={10}
            max={100}
            value={cfg.logoScalePct}
            unit="%"
            onValueChange={(val) =>
              setLiveConfig((prev) => ({
                ...prev,
                logoScalePct: clampWatermarkPct(val, 10, 100),
              }))
            }
          />
        )}
      </div>

      <PdfPageScopeSelector
        pageCount={pageCount}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => job.setError('')}
      />

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
          Reset defaults
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,application/pdf"
        disabled={job.processing}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />
      {!sourceFile && !inspecting && (
        <FileDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to stamp a text or logo watermark"
          formatsHint="PDF · Preserves vector text losslessly"
          limitHint="Max 50 MB"
          onFiles={(files) => {
            if (files[0]) handleFileSelected(files[0]);
          }}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Rendering page 1 preview..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="relative border border-border-subtle rounded-xl bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {resolvedScope.pages.length}/{pageCount}p · {cfg.angleDeg}° · {cfg.opacityPct}%
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace PDF"
                      disabled={job.processing}
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo last change">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo last change"
                      disabled={history.length === 0 || job.processing}
                      onClick={handleUndo}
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
                      disabled={job.processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((o) => !o)}
                  controlsId="watermark-customize-panel"
                  modifiedCount={modifiedCustomCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || Boolean(resolvedScope.error)}
                    onClick={handleApply}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Stamp className="size-4" />}
                    Watermark PDF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="watermark-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {/* Preview + Quick Stamp Bar (hidden once fresh result replaces it) */}
            {(job.error || (job.snapshot && job.isStale) || (previewThumb.url && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-4">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Watermark settings changed. Apply again to refresh the download.
                  </p>
                )}

                {previewThumb.url && !hasFreshResult && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {cfg.placement === 'tiled'
                          ? `Tiled grid (${previewTileGrid.cols}×${previewTileGrid.rows})`
                          : 'Drag to move · Top handle rotates'}
                      </span>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {currentPage} / {pageCount}
                      </span>
                    </div>

                    {!currentInRange && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>Page {currentPage} is excluded under Customize and will export untouched.</span>
                      </p>
                    )}

                    <div className="relative flex justify-center items-center bg-surface-sunken rounded-lg px-12 sm:px-14 py-6 sm:py-8">
                {pageCount > 1 && (
                  <button
                    type="button"
                    disabled={pageLoading || currentPage <= 1}
                    onClick={() => handlePageChange(currentPage - 1)}
                    aria-label="Previous page"
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ChevronLeft className="size-4 sm:size-5" />
                  </button>
                )}
                <div
                  ref={stageRef}
                  className="relative inline-block max-w-[340px] bg-white rounded shadow-sm select-none touch-none"
                >
                  <img
                    src={previewThumb.url}
                    alt={`PDF page ${currentPage} watermark preview`}
                    className="max-h-[420px] max-w-full w-auto block rounded border border-border pointer-events-none"
                  />
                  {cfg.placement === 'tiled' ? (
                    <div
                      aria-hidden="true"
                      style={{ opacity: currentInRange ? cfg.opacityPct / 100 : 0.15 }}
                      className="pointer-events-none absolute inset-0 rounded overflow-hidden"
                    >
                      {previewTileGrid.points.map((pt, cellIdx) => (
                        <div
                          key={cellIdx}
                          style={{
                            left: `${pt.xPct}%`,
                            top: `${pt.yPct}%`,
                            transform: `translate(-50%, -50%) rotate(${-cfg.angleDeg}deg)`,
                          }}
                          className="absolute flex items-center justify-center"
                        >
                          {cfg.wmType === 'text' ? (
                            <span
                              style={{
                                color: cfg.colorHex,
                                fontSize: `${Math.max(9, previewFontPx)}px`,
                              }}
                              className="font-sans font-bold tracking-tight whitespace-nowrap"
                            >
                              {cfg.wmText || 'WATERMARK'}
                            </span>
                          ) : (
                            logoPreview.url && (
                              <img
                                src={logoPreview.url}
                                alt=""
                                style={{ width: `${Math.max(20, (340 * cfg.logoScalePct) / 100)}px` }}
                                className="h-auto object-contain"
                              />
                            )
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`Watermark at ${cfg.posXPct}% X, ${cfg.posYPct}% Y, ${cfg.angleDeg} degrees. Drag to move, or use arrow keys and [ or ] to adjust.`}
                      onPointerDown={beginStampMove}
                      onPointerMove={handleStampPointerMove}
                      onPointerUp={handleStampPointerUp}
                      onPointerCancel={handleStampPointerUp}
                      onKeyDown={handleStampKeyDown}
                      style={{
                        left: `${cfg.posXPct}%`,
                        top: `${cfg.posYPct}%`,
                        padding: `${boxPadY}px ${boxPadX}px`,
                        transform: `translate(-50%, -50%) rotate(${-cfg.angleDeg}deg)`,
                        width: cfg.wmType === 'image' ? `${cfg.logoScalePct}%` : undefined,
                      }}
                      className="absolute cursor-grab active:cursor-grabbing border-2 border-dashed border-primary rounded flex items-center justify-center touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <button
                        type="button"
                        aria-label={`Rotate watermark (${cfg.angleDeg}°)`}
                        onPointerDown={beginStampRotate}
                        onPointerMove={handleStampPointerMove}
                        onPointerUp={handleStampPointerUp}
                        onPointerCancel={handleStampPointerUp}
                        className="absolute -top-9 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary text-primary-foreground border border-foreground shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none after:absolute after:-inset-2 after:content-['']"
                        title="Drag to rotate (Shift = 15° steps)"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      {rotatingActive && (
                        <span className="absolute -top-16 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-foreground text-background text-[10px] font-mono whitespace-nowrap pointer-events-none">
                          {cfg.angleDeg}°
                        </span>
                      )}
                      {resizingActive && (
                        <span className="absolute -bottom-9 -right-2 px-1.5 py-0.5 rounded bg-foreground text-background text-[10px] font-mono whitespace-nowrap pointer-events-none">
                          {cfg.wmType === 'text' ? `${cfg.fontSize}pt` : `${cfg.logoScalePct}%`}
                        </span>
                      )}
                      <span
                        role="slider"
                        aria-label="Expand watermark box width"
                        onPointerDown={(e) => beginStampExpand('expand-x', e)}
                        onPointerMove={handleStampPointerMove}
                        onPointerUp={handleStampPointerUp}
                        onPointerCancel={handleStampPointerUp}
                        className="absolute top-1/2 -right-2 -translate-y-1/2 w-3.5 h-5 rounded-sm bg-card border-2 border-foreground shadow cursor-ew-resize touch-none"
                        title="Drag horizontally to expand box width"
                      />
                      <span
                        role="slider"
                        aria-label="Expand watermark box height"
                        onPointerDown={(e) => beginStampExpand('expand-y', e)}
                        onPointerMove={handleStampPointerMove}
                        onPointerUp={handleStampPointerUp}
                        onPointerCancel={handleStampPointerUp}
                        className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-3.5 rounded-sm bg-card border-2 border-foreground shadow cursor-ns-resize touch-none"
                        title="Drag vertically to expand box height"
                      />
                      <span
                        role="slider"
                        aria-label="Resize watermark content"
                        onPointerDown={beginStampCorner}
                        onPointerMove={handleStampPointerMove}
                        onPointerUp={handleStampPointerUp}
                        onPointerCancel={handleStampPointerUp}
                        className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary border-2 border-foreground shadow cursor-nwse-resize touch-none after:absolute after:-inset-2 after:content-['']"
                        title="Drag corner to resize text or logo"
                      />
                      {cfg.wmType === 'text' ? (
                        <span
                          style={{
                            color: cfg.colorHex,
                            opacity: currentInRange ? cfg.opacityPct / 100 : 0.25,
                            fontSize: `${previewFontPx}px`,
                          }}
                          className="font-sans font-bold tracking-tight whitespace-nowrap pointer-events-none"
                        >
                          {cfg.wmText || 'WATERMARK'}
                        </span>
                      ) : (
                        logoPreview.url && (
                          <img
                            src={logoPreview.url}
                            alt=""
                            style={{ opacity: currentInRange ? cfg.opacityPct / 100 : 0.25 }}
                            className="w-full h-auto object-contain pointer-events-none"
                          />
                        )
                      )}
                    </div>
                  )}
                </div>
                {pageCount > 1 && (
                  <button
                    type="button"
                    disabled={pageLoading || currentPage >= pageCount}
                    onClick={() => handlePageChange(currentPage + 1)}
                    aria-label="Next page"
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ChevronRight className="size-4 sm:size-5" />
                  </button>
                )}
              </div>
              {cfg.placement === 'tiled' && (
                <p className="text-center text-xs text-muted-foreground">
                  Tiled grid ({previewTileGrid.cols}×{previewTileGrid.rows} safe inset across page)
                </p>
              )}

              {/* Quick watermark text / logo inputs right beneath the preview */}
              <div className="space-y-3 pt-3 border-t border-border-subtle">
                <SegmentedControl
                  value={cfg.wmType}
                  onValueChange={(nextType) => commitConfig((prev) => ({ ...prev, wmType: nextType }))}
                  ariaLabel="Watermark type"
                  size="sm"
                  options={[
                    { value: 'text', label: 'Text' },
                    { value: 'image', label: 'Image / Logo' },
                  ]}
                />

                {cfg.wmType === 'text' ? (
                  <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] sm:grid-cols-12 gap-3 items-end">
                    <div className="col-span-2 sm:col-span-6 space-y-1">
                      <label htmlFor="pdf-wm-text" className="text-xs font-semibold text-foreground block">
                        Watermark text
                      </label>
                      <Input
                        id="pdf-wm-text"
                        type="text"
                        maxLength={60}
                        value={cfg.wmText}
                        onChange={(e) => setLiveConfig((prev) => ({ ...prev, wmText: e.target.value }))}
                        placeholder="CONFIDENTIAL"
                        className="font-mono text-sm"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3 space-y-1 min-w-0">
                      <div className="flex items-center gap-1">
                        <label htmlFor="pdf-wm-size" className="text-xs font-semibold text-foreground">
                          Size
                        </label>
                        <HelpTooltip
                          label="Font size limits"
                          text="4 pt to 500 pt. You can also drag the bottom-right corner handle."
                        />
                      </div>
                      <NumberField
                        id="pdf-wm-size"
                        value={sizeDraft !== null ? Number(sizeDraft) || cfg.fontSize : cfg.fontSize}
                        min={4}
                        max={500}
                        unit="pt"
                        ariaLabel="Watermark font size"
                        className="w-full"
                        onValueChange={(val) => {
                          setSizeDraft(null);
                          setLiveConfig((prev) => ({
                            ...prev,
                            fontSize: clampWatermarkFontPt(val, 4, 500),
                          }));
                        }}
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3 space-y-1 min-w-0">
                      <span className="text-xs font-semibold text-foreground block">Color</span>
                      <ColorPicker
                        value={cfg.colorHex}
                        swatches={COLOR_SWATCHES}
                        onValueChange={(hex) => commitConfig((prev) => ({ ...prev, colorHex: hex }))}
                        ariaLabel="Watermark color"
                        className="w-full"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                    <span className="text-xs font-mono text-muted-foreground truncate">
                      {logoFile ? logoFile.name : 'Upload PNG, JPG, or WebP watermark logo'}
                    </span>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleLogoSelected(f);
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <ImagePlus className="size-4" />
                      {logoFile ? 'Change logo' : 'Choose logo'}
                    </Button>
                  </div>
                )}
              </div>
                  </div>
                )}
              </div>
            )}

            {/* Distinct Output Stage */}
            {hasFreshResult && job.snapshot && (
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
                        {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download watermarked PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download watermarked PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <PdfOutputPreview blob={job.snapshot.blob} label="Watermarked PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Stamping PDF…'}
            progress={job.progress}
            stage="process"
            detail={`Applying watermark across ${resolvedScope.pages.length} ${resolvedScope.pages.length === 1 ? 'page' : 'pages'}`}
            onCancel={() => {
              job.cancel();
              toast.info('Watermark cancelled');
            }}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize watermark"
          description="Set placement preset, rotation, opacity, and target pages."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default WatermarkPdfTool;
