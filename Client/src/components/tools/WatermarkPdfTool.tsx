import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, ImagePlus, RotateCw, Stamp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension, validateImageFile } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { hexToPdfRgb } from '@/lib/pdfLibHelpers';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview, PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type WatermarkType = 'text' | 'image';
type WatermarkPlacement = 'diagonal' | 'tiled' | 'center' | 'bottom-right' | 'top-right' | 'custom';

const COLOR_SWATCHES = ['#141413', '#dc2626', '#2563eb', '#65a30d', '#ffffff'];
const SNAP_ANGLES = [-180, -135, -90, -45, 0, 45, 90, 135, 180];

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

  const [wmType, setWmType] = useState<WatermarkType>('text');
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [placement, setPlacement] = useState<WatermarkPlacement>('diagonal');
  const [posXPct, setPosXPct] = useState(50);
  const [posYPct, setPosYPct] = useState(50);
  const [fontSize, setFontSize] = useState(44);
  const [opacityPct, setOpacityPct] = useState(32);
  const [colorHex, setColorHex] = useState('#141413');
  const [angleDeg, setAngleDeg] = useState(35);
  const [boxPadX, setBoxPadX] = useState(6);
  const [boxPadY, setBoxPadY] = useState(2);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<
    | { kind: 'move'; startClientX: number; startClientY: number; startX: number; startY: number }
    | { kind: 'rotate'; centerX: number; centerY: number }
    | { kind: 'corner'; startClientX: number; startClientY: number; startSize: number }
    | { kind: 'expand-x'; startClientX: number; startPadX: number }
    | { kind: 'expand-y'; startClientY: number; startPadY: number }
    | null
  >(null);

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logoPreview = useObjectUrl();
  const [logoScalePct, setLogoScalePct] = useState(28);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ pageCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${wmType}:${wmText}:${placement}:${posXPct}:${posYPct}:${fontSize}:${opacityPct}:${colorHex}:${angleDeg}:${logoFile?.name ?? ''}:${logoScalePct}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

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
      if (info.thumbUrl) {
        previewThumb.setUrl(info.thumbUrl);
      } else {
        previewThumb.clear();
      }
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
      // Keep prior preview if transient decode error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const selectPlacementPreset = (pos: Exclude<WatermarkPlacement, 'custom'>) => {
    setPlacement(pos);
    if (pos === 'diagonal') {
      setPosXPct(50);
      setPosYPct(50);
      if (angleDeg === 0) setAngleDeg(35);
    } else if (pos === 'center') {
      setPosXPct(50);
      setPosYPct(50);
      setAngleDeg(0);
    } else if (pos === 'bottom-right') {
      setPosXPct(78);
      setPosYPct(86);
      setAngleDeg(0);
    } else if (pos === 'top-right') {
      setPosXPct(78);
      setPosYPct(14);
      setAngleDeg(0);
    } else if (pos === 'tiled') {
      setPosXPct(50);
      setPosYPct(50);
      if (angleDeg === 0) setAngleDeg(35);
    }
  };

  const beginStampMove = (e: PointerEvent<HTMLElement>) => {
    if (placement === 'tiled') return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: posXPct,
      startY: posYPct,
    };
  };

  const beginStampRotate = (e: PointerEvent<HTMLElement>) => {
    if (placement === 'tiled') return;
    const el = stageRef.current;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'rotate',
      centerX: rect.left + (rect.width * posXPct) / 100,
      centerY: rect.top + (rect.height * posYPct) / 100,
    };
  };

  const beginStampCorner = (e: PointerEvent<HTMLElement>) => {
    if (placement === 'tiled') return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: 'corner',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startSize: wmType === 'text' ? fontSize : logoScalePct,
    };
  };

  const beginStampExpand = (axis: 'expand-x' | 'expand-y', e: PointerEvent<HTMLElement>) => {
    if (placement === 'tiled') return;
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
      setPlacement('custom');
      setPosXPct(Math.max(8, Math.min(92, Math.round(drag.startX + dxPct))));
      setPosYPct(Math.max(8, Math.min(92, Math.round(drag.startY + dyPct))));
    } else if (drag.kind === 'rotate') {
      const dx = e.clientX - drag.centerX;
      const dy = e.clientY - drag.centerY;
      // Top handle starts at (0, -r) -> CCW PDF degrees matches (-atan2(dx, -dy))
      let deg = Math.round((-Math.atan2(dx, -dy) * 180) / Math.PI);
      const snapTarget = SNAP_ANGLES.find((a) => Math.abs(deg - a) <= 3);
      if (snapTarget !== undefined) deg = snapTarget;
      if (placement !== 'diagonal' && placement !== 'tiled') {
        setPlacement('custom');
      }
      setAngleDeg(Math.max(-180, Math.min(180, deg)));
    } else if (drag.kind === 'corner') {
      const delta = (e.clientX - drag.startClientX + (e.clientY - drag.startClientY)) * 0.22;
      if (wmType === 'text') {
        setFontSize(Math.max(10, Math.min(96, Math.round(drag.startSize + delta))));
      } else {
        setLogoScalePct(Math.max(10, Math.min(80, Math.round(drag.startSize + delta))));
      }
    } else if (drag.kind === 'expand-x') {
      const dx = (e.clientX - drag.startClientX) * 0.5;
      setBoxPadX(Math.max(4, Math.min(80, Math.round(drag.startPadX + dx))));
    } else if (drag.kind === 'expand-y') {
      const dy = (e.clientY - drag.startClientY) * 0.5;
      setBoxPadY(Math.max(2, Math.min(60, Math.round(drag.startPadY + dy))));
    }
  };

  const handleStampPointerUp = (e: PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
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
    setWmType('image');
  };

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };

  const handleApply = async () => {
    if (!sourceFile) return;

    if (wmType === 'text' && !wmText.trim()) {
      job.setError('Enter watermark text before exporting.');
      return;
    }
    if (wmType === 'image' && !logoFile) {
      job.setError('Choose a PNG or JPG logo image for image watermark mode.');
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

        const opacity = Math.max(0.05, Math.min(1, opacityPct / 100));
        const effAngle = angleDeg;

        let textFont: Awaited<ReturnType<typeof doc.embedFont>> | null = null;
        let embeddedImg: Awaited<ReturnType<typeof doc.embedPng>> | null = null;

        if (wmType === 'text') {
          textFont = await doc.embedFont(StandardFonts.HelveticaBold);
        } else if (logoFile) {
          setStatus('Embedding watermark image...');
          const pngBytes = await toPngBytes(logoFile);
          embeddedImg = await doc.embedPng(pngBytes);
        }

        const pdfRgb = hexToPdfRgb(colorHex);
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

          if (wmType === 'text' && textFont) {
            const label = wmText.trim();
            const textW = textFont.widthOfTextAtSize(label, fontSize);
            const textH = fontSize * 0.72;
            if (placement === 'tiled') {
              const stepX = Math.max(textW + 44, w * 0.42);
              const stepY = Math.max(fontSize * 3, h * 0.28);
              for (let py = stepY * 0.5; py < h - stepY * 0.25; py += stepY) {
                for (let px = stepX * 0.5; px < w - stepX * 0.2; px += stepX) {
                  const pt = centeredRotatedOrigin(originX + px, originY + py, textW, textH, effAngle);
                  page.drawText(label, {
                    x: pt.x,
                    y: pt.y,
                    size: fontSize,
                    font: textFont,
                    color: textColor,
                    opacity,
                    rotate: degrees(effAngle),
                  });
                }
              }
            } else {
              let cx = originX + (w * posXPct) / 100;
              let cy = originY + h * (1 - posYPct / 100);
              if (placement === 'bottom-right') {
                cx = originX + Math.max(24 + textW / 2, w - textW / 2 - 28);
                cy = originY + 28 + textH / 2;
              } else if (placement === 'top-right') {
                cx = originX + Math.max(24 + textW / 2, w - textW / 2 - 28);
                cy = originY + Math.max(24 + textH / 2, h - textH / 2 - 24);
              }
              const pt = centeredRotatedOrigin(cx, cy, textW, textH, effAngle);
              page.drawText(label, {
                x: pt.x,
                y: pt.y,
                size: fontSize,
                font: textFont,
                color: textColor,
                opacity,
                rotate: degrees(effAngle),
              });
            }
          } else if (embeddedImg) {
            const drawW = Math.max(24, (w * logoScalePct) / 100);
            const drawH = drawW * (embeddedImg.height / Math.max(1, embeddedImg.width));
            if (placement === 'tiled') {
              const stepX = Math.max(drawW + 44, w * 0.42);
              const stepY = Math.max(drawH + 44, h * 0.3);
              for (let py = stepY * 0.5; py < h - stepY * 0.25; py += stepY) {
                for (let px = stepX * 0.5; px < w - stepX * 0.2; px += stepX) {
                  const pt = centeredRotatedOrigin(originX + px, originY + py, drawW, drawH, effAngle);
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
            } else {
              let cx = originX + (w * posXPct) / 100;
              let cy = originY + h * (1 - posYPct / 100);
              if (placement === 'bottom-right') {
                cx = originX + Math.max(20 + drawW / 2, w - drawW / 2 - 24);
                cy = originY + 24 + drawH / 2;
              } else if (placement === 'top-right') {
                cx = originX + Math.max(20 + drawW / 2, w - drawW / 2 - 24);
                cy = originY + Math.max(20 + drawH / 2, h - drawH / 2 - 24);
              }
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
  };

  const previewFontPx = Math.max(10, Math.round((fontSize / Math.max(300, pageSizePt.w)) * 280));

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
          {previewThumb.url && (() => {
            const currentInRange = resolvedScope.pages.includes(currentPage);

            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                  <span>
                    {placement === 'tiled'
                      ? 'Tiled grid across page'
                      : 'Drag box to move · corner scales text/logo · edges expand box'}
                    {!currentInRange && ` · Page ${currentPage} not in selected target pages`}
                  </span>
                  <PdfPageNavigator
                    page={currentPage}
                    pageCount={pageCount}
                    loading={pageLoading}
                    onChangePage={handlePageChange}
                  />
                </div>

                <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                  <div
                    ref={stageRef}
                    className="relative inline-block max-w-[340px] border border-border rounded overflow-hidden bg-white shadow-sm select-none touch-none"
                  >
                    <img
                      src={previewThumb.url}
                      alt={`PDF page ${currentPage} watermark preview`}
                      className="max-h-[420px] max-w-full w-auto block"
                    />
                    {placement === 'tiled' ? (
                      <div
                        aria-hidden="true"
                        style={{ opacity: currentInRange ? opacityPct / 100 : 0.15 }}
                        className="pointer-events-none absolute inset-3 grid grid-cols-2 grid-rows-3 place-items-center overflow-hidden"
                      >
                        {Array.from({ length: 6 }).map((_, cellIdx) => (
                          <div
                            key={cellIdx}
                            style={{ transform: `rotate(${-angleDeg}deg)` }}
                            className="flex items-center justify-center"
                          >
                            {wmType === 'text' ? (
                              <span
                                style={{ color: colorHex, fontSize: `${Math.max(9, Math.round(previewFontPx * 0.72))}px` }}
                                className="font-sans font-bold tracking-tight whitespace-nowrap"
                              >
                                {wmText || 'WATERMARK'}
                              </span>
                            ) : (
                              logoPreview.url && (
                                <img
                                  src={logoPreview.url}
                                  alt=""
                                  style={{ width: `${Math.max(24, logoScalePct * 0.6)}px` }}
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
                        aria-label="Drag to reposition watermark"
                        onPointerDown={beginStampMove}
                        onPointerMove={handleStampPointerMove}
                        onPointerUp={handleStampPointerUp}
                        onPointerCancel={handleStampPointerUp}
                        style={{
                          left: `${posXPct}%`,
                          top: `${posYPct}%`,
                          padding: `${boxPadY}px ${boxPadX}px`,
                          transform: `translate(-50%, -50%) rotate(${-angleDeg}deg)`,
                          width: wmType === 'image' ? `${logoScalePct}%` : undefined,
                        }}
                        className="absolute cursor-grab active:cursor-grabbing border-2 border-dashed border-primary rounded flex items-center justify-center touch-none"
                      >
                        <button
                          type="button"
                          aria-label={`Rotate watermark (${angleDeg}°)`}
                          onPointerDown={beginStampRotate}
                          onPointerMove={handleStampPointerMove}
                          onPointerUp={handleStampPointerUp}
                          onPointerCancel={handleStampPointerUp}
                          className="absolute -top-8 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary text-primary-foreground border border-foreground shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
                          title={`Rotate watermark (${angleDeg}°)`}
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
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
                          className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary border-2 border-foreground shadow cursor-nwse-resize touch-none"
                          title="Drag corner to resize text/logo"
                        />
                        {wmType === 'text' ? (
                          <span
                            style={{
                              color: colorHex,
                              opacity: currentInRange ? opacityPct / 100 : 0.25,
                              fontSize: `${previewFontPx}px`,
                            }}
                            className="font-sans font-bold tracking-tight whitespace-nowrap pointer-events-none"
                          >
                            {wmText || 'WATERMARK'}
                          </span>
                        ) : (
                          logoPreview.url && (
                            <img
                              src={logoPreview.url}
                              alt=""
                              style={{ opacity: currentInRange ? opacityPct / 100 : 0.25 }}
                              className="w-full h-auto object-contain pointer-events-none"
                            />
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Watermark Type & Controls */}
          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="grid grid-cols-2 gap-2">
              {([
                { id: 'text', label: 'Text Watermark' },
                { id: 'image', label: 'Image / Logo Stamp' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={wmType === t.id}
                  onClick={() => setWmType(t.id)}
                  className={`min-h-[42px] px-3 text-xs font-mono rounded border transition-colors ${
                    wmType === t.id
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-card text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {wmType === 'text' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">
                    Watermark text
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={wmText}
                    onChange={(e) => setWmText(e.target.value)}
                    placeholder="CONFIDENTIAL"
                    className="w-full h-11 px-3 text-sm font-mono bg-card border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-mono text-muted-foreground block">Color</span>
                  <div className="flex items-center gap-1.5">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Color ${hex}`}
                        onClick={() => setColorHex(hex)}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-full border transition-transform ${
                          colorHex.toLowerCase() === hex
                            ? 'border-primary ring-2 ring-primary/50 scale-105'
                            : 'border-foreground/30'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom watermark color"
                      value={colorHex}
                      onChange={(e) => setColorHex(e.target.value)}
                      className="h-9 w-9 p-0.5 bg-card border border-border rounded cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded border border-border bg-card">
                <span className="text-xs font-mono text-muted-foreground truncate">
                  {logoFile ? `Stamp: ${logoFile.name}` : 'Upload PNG or JPG watermark logo'}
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
                  className="min-h-[40px]"
                >
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {logoFile ? 'Change Logo' : 'Choose Logo'}
                </Button>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Placement</span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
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
                    aria-pressed={placement === pos.id}
                    onClick={() => selectPlacementPreset(pos.id)}
                    className={`min-h-[38px] px-2.5 text-xs font-mono rounded border transition-colors ${
                      placement === pos.id
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {wmType === 'text' ? (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Font size</span>
                    <span className="font-semibold">{fontSize} pt</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={96}
                    value={fontSize}
                    onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Logo width</span>
                    <span className="font-semibold">{logoScalePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={80}
                    value={logoScalePct}
                    onChange={(e) => setLogoScalePct(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Opacity</span>
                  <span className="font-semibold">{opacityPct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={opacityPct}
                  onChange={(e) => setOpacityPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Angle</span>
                  <span className="font-semibold">{angleDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={angleDeg}
                  onChange={(e) => setAngleDeg(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            </div>

            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => job.setError('')}
            />
          </div>

          <EstimatePanel
            items={[
              { label: 'Target pages', value: `${resolvedScope.pages.length} of ${pageCount}` },
              { label: 'Watermark', value: wmType === 'text' ? `"${wmText.slice(0, 14) || 'Text'}"` : logoFile?.name || 'Image' },
              { label: 'Placement', value: placement },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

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
