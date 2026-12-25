import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Check, Download, Eraser, ImagePlus, PenTool, RotateCw, Trash2, Type } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension, validateImageFile } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview, PdfPageNavigator } from './PdfPreviewBar';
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

type SignSourceMode = 'draw' | 'type' | 'upload';
type TypeStyle = 'script' | 'serif' | 'sans';
type SignApplyScope = 'single' | 'per-page';

interface SavedPageSignature {
  dataUrl: string;
  posXPct: number;
  posYPct: number;
  widthPct: number;
  angleDeg: number;
  label: string;
}

const SIGN_SNAP_ANGLES = [-180, -135, -90, -45, 0, 45, 90, 135, 180];

function centeredRotatedOrigin(cx: number, cy: number, boxW: number, boxH: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx - (boxW / 2) * Math.cos(rad) + (boxH / 2) * Math.sin(rad),
    y: cy - (boxW / 2) * Math.sin(rad) - (boxH / 2) * Math.cos(rad),
  };
}

async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array> {
  const resp = await fetch(dataUrl);
  return new Uint8Array(await resp.arrayBuffer());
}

const INK_COLORS = [
  { label: 'Black', hex: '#141413' },
  { label: 'Blue Ink', hex: '#1d4ed8' },
  { label: 'Red', hex: '#dc2626' },
];

const TYPE_FONT_CSS: Record<TypeStyle, string> = {
  script: 'italic 600 58px Georgia, "Times New Roman", serif',
  serif: '600 52px Georgia, serif',
  sans: '700 50px Inter, system-ui, sans-serif',
};

function renderTypedSignaturePngDataUrl(text: string, style: TypeStyle, colorHex: string): string {
  const label = text.trim() || 'Signature';
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = colorHex;
  ctx.font = TYPE_FONT_CSS[style];
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(label, canvas.width / 2, canvas.height / 2, canvas.width - 40);
  return canvas.toDataURL('image/png');
}

async function decodeSignatureToPngBytes(
  mode: SignSourceMode,
  drawCanvas: HTMLCanvasElement | null,
  typedText: string,
  typeStyle: TypeStyle,
  inkHex: string,
  uploadedFile: File | null
): Promise<Uint8Array> {
  if (mode === 'draw') {
    if (!drawCanvas) throw new Error('Signature pad is not ready.');
    const blob = await new Promise<Blob | null>((res) => drawCanvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('Could not capture signature canvas.');
    return new Uint8Array(await blob.arrayBuffer());
  }
  if (mode === 'type') {
    const dataUrl = renderTypedSignaturePngDataUrl(typedText, typeStyle, inkHex);
    const resp = await fetch(dataUrl);
    return new Uint8Array(await resp.arrayBuffer());
  }
  if (!uploadedFile) throw new Error('Upload a PNG or JPG signature image first.');
  if (uploadedFile.type === 'image/png') {
    return new Uint8Array(await uploadedFile.arrayBuffer());
  }
  const url = URL.createObjectURL(uploadedFile);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode uploaded signature image.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!pngBlob) throw new Error('Could not convert signature image to PNG.');
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

const SignPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [targetPage, setTargetPage] = useState(1);
  const [signScope, setSignScope] = useState<SignApplyScope>('single');
  const [pageSignatures, setPageSignatures] = useState<Record<number, SavedPageSignature>>({});
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [signMode, setSignMode] = useState<SignSourceMode>('draw');
  const [inkHex, setInkHex] = useState('#141413');
  const [strokePx, setStrokePx] = useState(3);
  const [drawStrokeCount, setDrawStrokeCount] = useState(0);
  const [drawPreviewUrl, setDrawPreviewUrl] = useState('');

  const [typedName, setTypedName] = useState('');
  const [typeStyle, setTypeStyle] = useState<TypeStyle>('script');
  const [typedDataUrl, setTypedDataUrl] = useState('');

  const [uploadedSig, setUploadedSig] = useState<File | null>(null);
  const uploadedPreview = useObjectUrl();
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [posXPct, setPosXPct] = useState(72);
  const [posYPct, setPosYPct] = useState(82);
  const [widthPct, setWidthPct] = useState(26);
  const [angleDeg, setAngleDeg] = useState(0);

  const padRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const lastSyncRef = useRef(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const overlayDragRef = useRef<
    | {
        kind: 'move' | 'resize';
        startClientX: number;
        startClientY: number;
        startX: number;
        startY: number;
        startWidth: number;
      }
    | {
        kind: 'rotate';
        centerX: number;
        centerY: number;
      }
    | null
  >(null);

  const job = useToolJob<{ pageCount: number }>();

  useEffect(() => {
    if (signMode === 'type') {
      setTypedDataUrl(
        typedName.trim() ? renderTypedSignaturePngDataUrl(typedName, typeStyle, inkHex) : ''
      );
    }
  }, [signMode, typedName, typeStyle, inkHex]);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${signScope}:${Object.keys(pageSignatures).join(',')}:${Object.entries(pageSignatures).map(([k, v]) => `${k}@${v.posXPct},${v.posYPct},${v.widthPct},${v.angleDeg},${v.label}`).join('|')}:${targetPage}:${signMode}:${inkHex}:${drawStrokeCount}:${typedName}:${typeStyle}:${uploadedSig?.name ?? ''}:${posXPct}:${posYPct}:${widthPct}:${angleDeg}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const loadPagePreview = async (file: File, pageNum: number) => {
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, pageNum, 560);
      setPageCount(info.pageCount);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } finally {
      setInspecting(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    try {
      await loadPagePreview(file, 1);
      job.clearResult();
      setSourceFile(file);
      setTargetPage(1);
      setPageSignatures({});
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs must be unlocked first.`);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setTargetPage(clamped);
    const saved = pageSignatures[clamped];
    if (saved) {
      setPosXPct(saved.posXPct);
      setPosYPct(saved.posYPct);
      setWidthPct(saved.widthPct);
      setAngleDeg(saved.angleDeg);
    }
    setPageLoading(true);
    try {
      await loadPagePreview(sourceFile, clamped);
    } catch {
      // Keep prior preview if transient error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const captureCurrentSignaturePngDataUrl = async (): Promise<{ dataUrl: string; label: string }> => {
    if (signMode === 'draw') {
      if (drawStrokeCount === 0 || !padRef.current) {
        throw new Error('Draw your signature on the pad first (or switch to Type / Upload).');
      }
      return { dataUrl: padRef.current.toDataURL('image/png'), label: 'Drawn' };
    }
    if (signMode === 'type') {
      if (!typedName.trim()) {
        throw new Error('Enter your name or initials for the typed signature.');
      }
      return {
        dataUrl: renderTypedSignaturePngDataUrl(typedName, typeStyle, inkHex),
        label: typedName.trim().slice(0, 14),
      };
    }
    if (!uploadedSig) {
      throw new Error('Upload a PNG or JPG signature image first.');
    }
    const pngBytes = await decodeSignatureToPngBytes(
      'upload',
      null,
      typedName,
      typeStyle,
      inkHex,
      uploadedSig
    );
    const blob = new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' });
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(blob);
    });
    return { dataUrl, label: uploadedSig.name.slice(0, 14) };
  };

  const handleSavePageSignature = async () => {
    try {
      job.setError('');
      const { dataUrl, label } = await captureCurrentSignaturePngDataUrl();
      setPageSignatures((prev) => ({
        ...prev,
        [targetPage]: { dataUrl, posXPct, posYPct, widthPct, angleDeg, label },
      }));
    } catch (err) {
      job.setError(err instanceof Error ? err.message : 'Ready signature before pinning to page.');
    }
  };

  const handleRemovePageSignature = (pageNum: number) => {
    setPageSignatures((prev) => {
      const next = { ...prev };
      delete next[pageNum];
      return next;
    });
  };

  const syncDrawPreview = (force = false) => {
    const now = performance.now();
    if (!force && now - lastSyncRef.current < 45) return;
    lastSyncRef.current = now;
    const canvas = padRef.current;
    if (canvas) setDrawPreviewUrl(canvas.toDataURL('image/png'));
  };

  const getPadCoords = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handlePadDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPadCoords(e);
    lastPtRef.current = pt;
    ctx.strokeStyle = inkHex;
    ctx.fillStyle = inkHex;
    ctx.lineWidth = strokePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, strokePx / 2, 0, Math.PI * 2);
    ctx.fill();
    syncDrawPreview(true);
  };

  const handlePadMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !lastPtRef.current) return;
    const pt = getPadCoords(e);
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
    syncDrawPreview(false);
  };

  const handlePadUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDrawStrokeCount((c) => c + 1);
    syncDrawPreview(true);
  };

  const clearPad = () => {
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setDrawStrokeCount(0);
    setDrawPreviewUrl('');
  };

  const handleUploadSig = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      job.setError(`Signature image: ${err}`);
      return;
    }
    job.setError('');
    setUploadedSig(file);
    uploadedPreview.setFromBlob(file);
    setSignMode('upload');
  };

  const handleStageClick = (e: PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextX = Math.max(8, Math.min(92, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const nextY = Math.max(6, Math.min(94, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    setPosXPct(nextX);
    setPosYPct(nextY);
  };

  const beginOverlayDrag = (kind: 'move' | 'resize' | 'rotate', e: PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (kind === 'rotate') {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      overlayDragRef.current = {
        kind: 'rotate',
        centerX: rect.left + (rect.width * posXPct) / 100,
        centerY: rect.top + (rect.height * posYPct) / 100,
      };
      return;
    }
    overlayDragRef.current = {
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: posXPct,
      startY: posYPct,
      startWidth: widthPct,
    };
  };

  const moveOverlayDrag = (e: PointerEvent<HTMLElement>) => {
    const drag = overlayDragRef.current;
    const el = stageRef.current;
    if (!drag || !el) return;
    if (drag.kind === 'rotate') {
      const dx = e.clientX - drag.centerX;
      const dy = e.clientY - drag.centerY;
      let deg = Math.round((-Math.atan2(dx, -dy) * 180) / Math.PI);
      const snapTarget = SIGN_SNAP_ANGLES.find((a) => Math.abs(deg - a) <= 3);
      if (snapTarget !== undefined) deg = snapTarget;
      setAngleDeg(Math.max(-180, Math.min(180, deg)));
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    if (drag.kind === 'move') {
      setPosXPct(Math.max(8, Math.min(92, Math.round(drag.startX + dxPct))));
      setPosYPct(Math.max(6, Math.min(94, Math.round(drag.startY + dyPct))));
    } else {
      setWidthPct(Math.max(12, Math.min(65, Math.round(drag.startWidth + dxPct * 1.4))));
    }
  };

  const endOverlayDrag = (e: PointerEvent<HTMLElement>) => {
    if (!overlayDragRef.current) return;
    overlayDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleApplySign = async () => {
    if (!sourceFile) return;

    let assignments: {
      pageNum: number;
      bytes: Uint8Array;
      posXPct: number;
      posYPct: number;
      widthPct: number;
      angleDeg: number;
    }[] = [];

    if (signScope === 'per-page') {
      const entries = Object.entries(pageSignatures).sort((a, b) => Number(a[0]) - Number(b[0]));
      if (entries.length === 0) {
        job.setError('Pin a signature to at least one page ("Pin Signature to Page N") or switch to Current page only.');
        return;
      }
      assignments = await Promise.all(
        entries.map(async ([pStr, sig]) => ({
          pageNum: Number(pStr),
          bytes: await dataUrlToBytes(sig.dataUrl),
          posXPct: sig.posXPct,
          posYPct: sig.posYPct,
          widthPct: sig.widthPct,
          angleDeg: sig.angleDeg,
        }))
      );
    } else {
      if (signMode === 'draw' && drawStrokeCount === 0) {
        job.setError('Draw your signature on the pad first (or switch to Type / Upload).');
        return;
      }
      if (signMode === 'type' && !typedName.trim()) {
        job.setError('Enter your name or initials for the typed signature.');
        return;
      }
      if (signMode === 'upload' && !uploadedSig) {
        job.setError('Upload a PNG or JPG signature image first.');
        return;
      }
      const pngBytes = await decodeSignatureToPngBytes(
        signMode,
        padRef.current,
        typedName,
        typeStyle,
        inkHex,
        uploadedSig
      );
      assignments = [{ pageNum: targetPage, bytes: pngBytes, posXPct, posYPct, widthPct, angleDeg }];
    }

    const base = stripExtension(sourceFile.name);
    const labelSuffix =
      assignments.length === 1
        ? `Signed page ${assignments[0].pageNum}`
        : `Signed ${assignments.length} pages`;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${labelSuffix}`,
      filename: `${base}_signed.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount },
      execute: async ({ setStatus, setProgress }) => {
        setStatus('Embedding signatures cleanly...');
        setProgress(25);
        const { PDFDocument, degrees } = await import('pdf-lib');
        const doc = await PDFDocument.load(await sourceFile.arrayBuffer());
        const pages = doc.getPages();

        for (let i = 0; i < assignments.length; i++) {
          const item = assignments[i];
          const page = pages[item.pageNum - 1];
          if (!page) continue;

          const sigImg = await doc.embedPng(item.bytes);
          const crop = page.getCropBox();
          const drawW = Math.max(36, (crop.width * item.widthPct) / 100);
          const drawH = drawW * (sigImg.height / Math.max(1, sigImg.width));

          const centerX = Math.max(
            crop.x + 8 + drawW / 2,
            Math.min(crop.x + crop.width - drawW / 2 - 8, crop.x + (crop.width * item.posXPct) / 100)
          );
          const centerY = Math.max(
            crop.y + 8 + drawH / 2,
            Math.min(crop.y + crop.height - drawH / 2 - 8, crop.y + crop.height * (1 - item.posYPct / 100))
          );
          const origin = centeredRotatedOrigin(centerX, centerY, drawW, drawH, item.angleDeg);

          page.drawImage(sigImg, {
            x: origin.x,
            y: origin.y,
            width: drawW,
            height: drawH,
            ...(item.angleDeg !== 0 ? { rotate: degrees(item.angleDeg) } : {}),
          });
          setProgress(25 + Math.round(((i + 1) / assignments.length) * 60));
        }

        setProgress(90);
        setStatus('Saving signed PDF...');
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
    uploadedPreview.clear();
    setSourceFile(null);
    setUploadedSig(null);
    setPageCount(0);
    clearPad();
  };

  const activeSigPreviewUrl =
    signMode === 'draw'
      ? drawPreviewUrl
      : signMode === 'type'
        ? typedDataUrl
        : signMode === 'upload'
          ? uploadedPreview.url
          : '';
  const pinnedForCurrent = pageSignatures[targetPage];
  const overlaySigUrl =
    activeSigPreviewUrl || (signScope === 'per-page' ? pinnedForCurrent?.dataUrl ?? '' : '');

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to draw, type, or stamp your signature locally"
          formatsLabel="PDF · Preserves vector text losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && !sourceFile && <ProcessingStatusBar status="Rendering PDF page 1..." progress={null} />}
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

          {/* Interactive Page Placement Stage */}
          {previewThumb.url && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>Drag signature to move, pull corner to resize, or rotate with top handle</span>
                <PdfPageNavigator
                  page={targetPage}
                  pageCount={pageCount}
                  loading={pageLoading}
                  onChangePage={handlePageChange}
                />
              </div>

              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <div
                  ref={stageRef}
                  onPointerDown={handleStageClick}
                  className="relative inline-block max-w-[360px] border border-border rounded overflow-hidden bg-white shadow-sm cursor-crosshair select-none touch-none"
                >
                  <img src={previewThumb.url} alt={`PDF page ${targetPage} signature placement`} className="max-h-[420px] max-w-full w-auto block" />
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label="Drag to reposition signature"
                    onPointerDown={(e) => beginOverlayDrag('move', e)}
                    onPointerMove={moveOverlayDrag}
                    onPointerUp={endOverlayDrag}
                    onPointerCancel={endOverlayDrag}
                    style={{
                      left: `${posXPct}%`,
                      top: `${posYPct}%`,
                      width: `${widthPct}%`,
                      transform: `translate(-50%, -50%) rotate(${-angleDeg}deg)`,
                    }}
                    className="absolute border-2 border-dashed border-primary bg-primary/10 rounded px-1 py-0.5 flex items-center justify-center min-h-[28px] cursor-grab active:cursor-grabbing touch-none"
                  >
                    <button
                      type="button"
                      aria-label={`Rotate signature (${angleDeg}°)`}
                      onPointerDown={(e) => beginOverlayDrag('rotate', e)}
                      onPointerMove={moveOverlayDrag}
                      onPointerUp={endOverlayDrag}
                      onPointerCancel={endOverlayDrag}
                      className="absolute -top-8 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary text-primary-foreground border border-foreground shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
                      title={`Drag to rotate signature (${angleDeg}°)`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    {overlaySigUrl ? (
                      <img src={overlaySigUrl} alt="Live signature preview" className="w-full h-auto object-contain pointer-events-none" />
                    ) : (
                      <span className="text-[10px] font-mono font-semibold text-foreground pointer-events-none">
                        Signature Box
                      </span>
                    )}
                    <span
                      role="slider"
                      aria-label="Resize signature width"
                      aria-valuemin={12}
                      aria-valuemax={65}
                      aria-valuenow={widthPct}
                      onPointerDown={(e) => beginOverlayDrag('resize', e)}
                      onPointerMove={moveOverlayDrag}
                      onPointerUp={endOverlayDrag}
                      onPointerCancel={endOverlayDrag}
                      className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary border-2 border-foreground shadow cursor-nwse-resize flex items-center justify-center touch-none"
                      title="Drag corner to resize signature"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Signature Builder */}
          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'draw', label: 'Draw', icon: PenTool },
                { id: 'type', label: 'Type', icon: Type },
                { id: 'upload', label: 'Upload Image', icon: ImagePlus },
              ] as const).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={signMode === tab.id}
                    onClick={() => setSignMode(tab.id)}
                    className={`min-h-[42px] px-2.5 text-xs font-mono rounded border inline-flex items-center justify-center gap-1.5 transition-colors ${
                      signMode === tab.id
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {signMode === 'draw' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Ink:</span>
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        aria-label={c.label}
                        onClick={() => setInkHex(c.hex)}
                        style={{ backgroundColor: c.hex }}
                        className={`w-6 h-6 rounded-full border ${
                          inkHex === c.hex ? 'ring-2 ring-primary ring-offset-1 border-foreground' : 'border-foreground/30'
                        }`}
                      />
                    ))}
                    <label className="inline-flex items-center gap-1.5 ml-2 text-muted-foreground">
                      <span>Stroke</span>
                      <input
                        type="range"
                        min={2}
                        max={7}
                        value={strokePx}
                        onChange={(e) => setStrokePx(parseInt(e.target.value, 10))}
                        className="w-20 accent-lime-600 cursor-pointer"
                      />
                    </label>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={clearPad} className="min-h-[34px]">
                    <Eraser className="w-3.5 h-3.5 mr-1" />
                    Clear Pad
                  </Button>
                </div>

                <canvas
                  ref={padRef}
                  width={560}
                  height={180}
                  onPointerDown={handlePadDown}
                  onPointerMove={handlePadMove}
                  onPointerUp={handlePadUp}
                  onPointerCancel={handlePadUp}
                  className="w-full max-w-[560px] aspect-[28/9] mx-auto block bg-white border border-dashed border-foreground/30 rounded-md touch-none cursor-crosshair"
                />
              </div>
            )}

            {signMode === 'type' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    maxLength={40}
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    placeholder="Type full name or initials..."
                    className="w-full h-11 px-3 text-sm bg-card border border-border rounded-md"
                  />
                  <div className="grid grid-cols-3 gap-1 rounded border border-border bg-card p-1">
                    {([
                      { id: 'script', label: 'Script' },
                      { id: 'serif', label: 'Serif' },
                      { id: 'sans', label: 'Sans' },
                    ] as const).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        aria-pressed={typeStyle === st.id}
                        onClick={() => setTypeStyle(st.id)}
                        className={`min-h-[36px] text-xs font-mono rounded-sm transition-colors ${
                          typeStyle === st.id
                            ? 'bg-accent text-accent-foreground font-semibold'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
                {typedDataUrl && (
                  <div className="h-20 bg-white border border-border rounded flex items-center justify-center p-2">
                    <img src={typedDataUrl} alt="Typed signature preview" className="max-h-full w-auto" />
                  </div>
                )}
              </div>
            )}

            {signMode === 'upload' && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded border border-border bg-card">
                <span className="text-xs font-mono text-muted-foreground truncate">
                  {uploadedSig ? `Selected: ${uploadedSig.name}` : 'Choose a transparent PNG or JPG signature scan'}
                </span>
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleUploadSig(f);
                  }}
                />
                <Button type="button" size="sm" variant="outline" onClick={() => uploadInputRef.current?.click()} className="min-h-[38px]">
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {uploadedSig ? 'Change Signature' : 'Choose Image'}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-border/60">
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Width</span>
                  <span className="font-semibold">{widthPct}%</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={65}
                  value={widthPct}
                  onChange={(e) => setWidthPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Rotation</span>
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
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Left → Right</span>
                  <span className="font-semibold">{posXPct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={posXPct}
                  onChange={(e) => setPosXPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Top → Bottom</span>
                  <span className="font-semibold">{posYPct}%</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={92}
                  value={posYPct}
                  onChange={(e) => setPosYPct(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Signature Application Mode: Single Page vs Different Per Page */}
          {pageCount > 1 && (
            <div className="space-y-2.5 p-3.5 rounded-md bg-background border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="grid grid-cols-2 rounded border border-border bg-card p-1">
                  {([
                    { id: 'single', label: `Current page only (p.${targetPage})` },
                    { id: 'per-page', label: 'Different per page' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={signScope === opt.id}
                      onClick={() => setSignScope(opt.id)}
                      className={`min-h-[34px] px-2.5 text-xs font-mono rounded-sm transition-colors ${
                        signScope === opt.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {signScope === 'per-page' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleSavePageSignature}
                    className="min-h-[36px] text-xs font-mono"
                  >
                    <Check className="w-3.5 h-3.5 mr-1" />
                    {pinnedForCurrent ? `Update Page ${targetPage} Signature` : `Pin Signature to Page ${targetPage}`}
                  </Button>
                )}
              </div>

              {signScope === 'per-page' && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono text-muted-foreground">
                  <span>Pinned pages:</span>
                  {Object.keys(pageSignatures).length === 0 ? (
                    <span>None yet. Navigate pages above, set your signature, and click Pin.</span>
                  ) : (
                    Object.entries(pageSignatures)
                      .sort((a, b) => Number(a[0]) - Number(b[0]))
                      .map(([pStr, sig]) => {
                        const pNum = Number(pStr);
                        return (
                          <span
                            key={pStr}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border ${
                              pNum === targetPage
                                ? 'bg-accent text-accent-foreground border-foreground/30'
                                : 'bg-card text-foreground border-border'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handlePageChange(pNum)}
                              className="hover:underline"
                            >
                              p.{pNum} ({sig.label})
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove signature from page ${pNum}`}
                              onClick={() => handleRemovePageSignature(pNum)}
                              className="text-muted-foreground hover:text-destructive ml-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })
                  )}
                </div>
              )}
            </div>
          )}

          <EstimatePanel
            items={[
              {
                label: 'Signed page(s)',
                value:
                  signScope === 'per-page'
                    ? Object.keys(pageSignatures).length > 0
                      ? Object.keys(pageSignatures)
                          .sort((a, b) => Number(a) - Number(b))
                          .map((p) => `p.${p}`)
                          .join(', ')
                      : 'None pinned'
                    : `Page ${targetPage} of ${pageCount}`,
              },
              { label: 'Signature mode', value: signMode.toUpperCase() },
              { label: 'Width & angle', value: `${widthPct}% · ${angleDeg}°` },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || (signScope === 'per-page' && Object.keys(pageSignatures).length === 0)}
              onClick={handleApplySign}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <PenTool className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Signing PDF...' : 'Apply Signature & Export PDF'}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar status={job.statusText} progress={job.progress} onCancel={() => job.cancel()} />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Signed PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Signed PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SignPdfTool;
