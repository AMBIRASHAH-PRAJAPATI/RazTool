import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  Download,
  ImagePlus,
  RotateCcw,
  RotateCw,
  Stamp,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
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
import { useToolJob } from '@/lib/useToolJob';
import {
  clampWatermarkFontPt,
  clampWatermarkPct,
  computeWatermarkTileGrid,
  normalizeWatermarkAngle,
  snapWatermarkAngle,
} from '@/lib/watermarkUtils';
import { PdfOutputPreview, PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  PrecisionControlsMenu,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to stamp a text or logo watermark"
          formatsLabel="PDF · Preserves vector text losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Rendering page 1 preview..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${pageSizePt.w}×${pageSizePt.h} pt`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Interactive Page Preview + Stamp Move/Rotate */}
          {previewThumb.url && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <ActionTooltip label="Undo watermark change">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Undo watermark change"
                      disabled={history.length === 0 || job.processing}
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
                      disabled={job.processing}
                      onClick={handleResetSettings}
                      className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <PdfPageNavigator
                    page={currentPage}
                    pageCount={pageCount}
                    loading={pageLoading}
                    onChangePage={handlePageChange}
                  />
                  <PrecisionControlsMenu
                    label="Controls"
                    title="Placement & Angle"
                    disabled={job.processing}
                  >
                    <div className="space-y-1.5 pb-2 border-b border-border/60">
                      <span className="text-[11px] font-mono text-muted-foreground block">
                        Placement presets
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {([
                          { id: 'diagonal', label: 'Diagonal' },
                          { id: 'tiled', label: 'Tiled Grid' },
                          { id: 'center', label: 'Center' },
                          { id: 'bottom-right', label: 'Bottom Right' },
                          { id: 'top-right', label: 'Top Right' },
                        ] as const).map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            aria-pressed={cfg.placement === pos.id}
                            onClick={() => selectPlacementPreset(pos.id)}
                            className={`min-h-[44px] px-2.5 text-[11px] font-mono rounded border transition-colors ${
                              cfg.placement === pos.id
                                ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                                : 'bg-background text-muted-foreground border-border hover:text-foreground'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Rotation</span>
                        <strong className="text-foreground">{cfg.angleDeg}°</strong>
                      </span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={5}
                        value={cfg.angleDeg}
                        onChange={(e) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            angleDeg: normalizeWatermarkAngle(parseInt(e.target.value, 10)),
                          }))
                        }
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    {cfg.placement !== 'tiled' && (
                      <>
                        <label className="block space-y-1 text-xs font-mono">
                          <span className="flex justify-between text-muted-foreground">
                            <span>Horizontal (X)</span>
                            <strong className="text-foreground">{cfg.posXPct}%</strong>
                          </span>
                          <input
                            type="range"
                            min={8}
                            max={92}
                            value={cfg.posXPct}
                            onChange={(e) =>
                              setLiveConfig((prev) => ({
                                ...prev,
                                placement: 'custom',
                                posXPct: clampWatermarkPct(parseInt(e.target.value, 10), 8, 92),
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
                            min={8}
                            max={92}
                            value={cfg.posYPct}
                            onChange={(e) =>
                              setLiveConfig((prev) => ({
                                ...prev,
                                placement: 'custom',
                                posYPct: clampWatermarkPct(parseInt(e.target.value, 10), 8, 92),
                              }))
                            }
                            className="w-full accent-lime-600 cursor-pointer"
                          />
                        </label>
                      </>
                    )}
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Opacity</span>
                        <strong className="text-foreground">{cfg.opacityPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={10}
                        max={90}
                        value={cfg.opacityPct}
                        onChange={(e) =>
                          setLiveConfig((prev) => ({
                            ...prev,
                            opacityPct: Math.max(10, Math.min(90, parseInt(e.target.value, 10) || 10)),
                          }))
                        }
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    {cfg.wmType === 'image' && (
                      <label className="block space-y-1 text-xs font-mono">
                        <span className="flex items-center justify-between text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            Logo width
                            <HelpTooltip
                              label="Logo width limits"
                              text="Supports 10% to 100% of page width. You can also drag the bottom-right corner handle on the preview box."
                            />
                          </span>
                          <strong className="text-foreground">{cfg.logoScalePct}%</strong>
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={cfg.logoScalePct}
                          onChange={(e) =>
                            setLiveConfig((prev) => ({
                              ...prev,
                              logoScalePct: clampWatermarkPct(parseInt(e.target.value, 10), 10, 100),
                            }))
                          }
                          className="w-full accent-lime-600 cursor-pointer"
                        />
                      </label>
                    )}
                  </PrecisionControlsMenu>
                </div>
              </div>

              {!currentInRange && (
                <p className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Page {currentPage} is excluded from Target pages below and will export untouched.</span>
                </p>
              )}

              <div className="flex justify-center bg-secondary/40 rounded-md p-6 sm:p-8">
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
              </div>
              <p className="text-center text-xs font-mono text-muted-foreground">
                {cfg.placement === 'tiled'
                  ? `Tiled grid (${previewTileGrid.cols}×${previewTileGrid.rows} safe inset across page)`
                  : 'Drag to move, drag top handle to rotate (snaps at 0°/45°/90°), or use arrow keys + [ / ].'}
              </p>
            </div>
          )}

          {/* Watermark Type & Controls (flat dividers, no nested stacked box) */}
          <div className="space-y-4 pt-3 border-t border-border">
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-1">
              {([
                { id: 'text', label: 'Text Watermark' },
                { id: 'image', label: 'Image / Logo Stamp' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={cfg.wmType === t.id}
                  onClick={() => commitConfig((prev) => ({ ...prev, wmType: t.id }))}
                  className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                    cfg.wmType === t.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {cfg.wmType === 'text' ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-6 space-y-1">
                  <label htmlFor="pdf-wm-text" className="text-xs font-mono text-muted-foreground block">
                    Watermark text
                  </label>
                  <input
                    id="pdf-wm-text"
                    type="text"
                    maxLength={60}
                    value={cfg.wmText}
                    onChange={(e) => setLiveConfig((prev) => ({ ...prev, wmText: e.target.value }))}
                    placeholder="CONFIDENTIAL"
                    className="w-full h-11 px-3 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <div className="flex items-center gap-1">
                    <label htmlFor="pdf-wm-size" className="text-xs font-mono text-muted-foreground">
                      Size (pt)
                    </label>
                    <HelpTooltip
                      label="Font size limits"
                      text="Minimum 4 pt, maximum 500 pt. You can also drag the bottom-right corner handle on the preview box."
                    />
                  </div>
                  <input
                    id="pdf-wm-size"
                    type="number"
                    min={4}
                    max={500}
                    value={sizeDraft ?? cfg.fontSize}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setSizeDraft(raw);
                      const parsed = parseInt(raw, 10);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        setLiveConfig((prev) => ({
                          ...prev,
                          fontSize: clampWatermarkFontPt(parsed, 1, 500),
                        }));
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseInt(sizeDraft ?? '', 10);
                      setSizeDraft(null);
                      setLiveConfig((prev) => ({
                        ...prev,
                        fontSize: clampWatermarkFontPt(
                          Number.isFinite(parsed) ? parsed : prev.fontSize,
                          4,
                          500
                        ),
                      }));
                    }}
                    className="w-full h-11 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <span className="text-xs font-mono text-muted-foreground block">Color</span>
                  <div className="flex items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Color ${hex}`}
                        onClick={() => commitConfig((prev) => ({ ...prev, colorHex: hex }))}
                        className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md border bg-background transition-colors ${
                          cfg.colorHex.toLowerCase() === hex
                            ? 'border-primary ring-2 ring-primary/40'
                            : 'border-border hover:border-foreground/40'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border border-foreground/25"
                          style={{ backgroundColor: hex }}
                        />
                      </button>
                    ))}
                    <input
                      type="color"
                      aria-label="Custom watermark color"
                      value={cfg.colorHex}
                      onChange={(e) => commitConfig((prev) => ({ ...prev, colorHex: e.target.value }))}
                      className="h-11 w-11 p-0.5 bg-background border border-border rounded cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 py-2 border-y border-border/60">
                <span className="text-xs font-mono text-muted-foreground truncate">
                  {logoFile ? `Stamp: ${logoFile.name}` : 'Upload PNG, JPG, or WebP watermark logo'}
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
                  className="min-h-[44px] shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {logoFile ? 'Change Logo' : 'Choose Logo'}
                </Button>
              </div>
            )}

            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => job.setError('')}
            />
          </div>

          {/* Unboxed Inline Summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              Pages: <strong className="text-foreground">{resolvedScope.pages.length} of {pageCount}</strong>
            </span>
            <span>
              Stamp:{' '}
              <strong className="text-foreground">
                {cfg.wmType === 'text' ? `"${cfg.wmText.slice(0, 14) || 'Text'}"` : logoFile?.name || 'Image'}
              </strong>
            </span>
            <span>
              {cfg.placement === 'tiled'
                ? `Tiled (${previewTileGrid.cols}×${previewTileGrid.rows})`
                : `X ${cfg.posXPct}% · Y ${cfg.posYPct}% · ${cfg.angleDeg}°`}
            </span>
            <span>Lossless PDF</span>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || Boolean(resolvedScope.error)}
              onClick={handleApply}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Stamp className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Stamping PDF...' : 'Watermark & Export PDF'}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => job.cancel()}
        />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Watermarked PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Watermarked PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WatermarkPdfTool;
