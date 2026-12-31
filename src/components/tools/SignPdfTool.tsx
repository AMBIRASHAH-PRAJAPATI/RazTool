import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Eraser,
  ImagePlus,
  PenTool,
  RotateCcw,
  RotateCw,
  Type,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension, validateImageFile } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import {
  PdfOutputPreview,
  PdfPageNavigator,
  PdfPageSummaryDrawer,
  summarizePdfItemsByPage,
} from './PdfPreviewBar';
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

type SignSourceMode = 'draw' | 'type' | 'upload';
type TypeStyle = 'script' | 'serif' | 'sans';

interface PlacedSignature {
  id: string;
  pageNum: number;
  dataUrl: string;
  source?: SignSourceMode;
  label: string;
  posXPct: number;
  posYPct: number;
  widthPct: number;
  angleDeg: number;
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

async function fileToPngDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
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
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const SignPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [targetPage, setTargetPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [signatures, setSignatures] = useState<PlacedSignature[]>([]);
  const [history, setHistory] = useState<PlacedSignature[][]>([]);
  const [selectedSigId, setSelectedSigId] = useState<string | null>(null);
  const [copiedSig, setCopiedSig] = useState<Omit<PlacedSignature, 'id' | 'pageNum'> | null>(null);
  const [justCopiedId, setJustCopiedId] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const [signMode, setSignMode] = useState<SignSourceMode>('draw');
  const [inkHex, setInkHex] = useState('#141413');
  const [strokePx, setStrokePx] = useState(3);
  const [drawPreviewUrl, setDrawPreviewUrl] = useState('');

  const [typedName, setTypedName] = useState('');
  const [typeStyle, setTypeStyle] = useState<TypeStyle>('script');
  const [typedDataUrl, setTypedDataUrl] = useState('');

  const [uploadedSig, setUploadedSig] = useState<File | null>(null);
  const [uploadedPngDataUrl, setUploadedPngDataUrl] = useState('');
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
  const nextSigSeqRef = useRef(2);
  const overlayDragRef = useRef<
    | {
        kind: 'move' | 'resize';
        boxId: string;
        startClientX: number;
        startClientY: number;
        origSig: PlacedSignature;
      }
    | {
        kind: 'rotate';
        boxId: string;
        centerX: number;
        centerY: number;
        origSig: PlacedSignature;
      }
    | null
  >(null);

  const job = useToolJob<{ pageCount: number; signedBoxes: number }>();
  const { syncSettingsKey } = job;

  const activeSigPreviewUrl =
    signMode === 'draw'
      ? drawPreviewUrl
      : signMode === 'type'
        ? typedDataUrl
        : signMode === 'upload'
          ? uploadedPngDataUrl
          : '';

  const activeLabel =
    signMode === 'draw'
      ? 'Drawn'
      : signMode === 'type'
        ? typedName.trim().slice(0, 14) || 'Typed'
        : uploadedSig
          ? uploadedSig.name.slice(0, 14)
          : 'Uploaded';

  const currentPageSignatures = useMemo(
    () => signatures.filter((s) => s.pageNum === targetPage),
    [signatures, targetPage]
  );

  const pageSummaryEntries = useMemo(
    () => summarizePdfItemsByPage(signatures),
    [signatures]
  );

  const signatureSummaryLabel = `${signatures.length} ${
    signatures.length === 1 ? 'sign' : 'signs'
  } on ${pageSummaryEntries.length} ${pageSummaryEntries.length === 1 ? 'page' : 'pages'}`;

  const selectedSig = useMemo(
    () => signatures.find((s) => s.id === selectedSigId) ?? null,
    [signatures, selectedSigId]
  );

  const pushHistory = (nextList: PlacedSignature[]) => {
    setHistory((prev) => [...prev.slice(-29), signatures]);
    setSignatures(nextList);
  };

  const handleSelectMode = (nextMode: SignSourceMode) => {
    if (nextMode === signMode) return;
    if (signMode === 'draw') {
      // The draw canvas unmounts when leaving Draw, so discard its stale preview URL too.
      setDrawPreviewUrl('');
    }
    if (nextMode === 'type') {
      const trimmed = typedName.trim();
      setTypedDataUrl(trimmed ? renderTypedSignaturePngDataUrl(typedName, typeStyle, inkHex) : '');
    }
    if (selectedSig && selectedSig.dataUrl && selectedSig.source !== nextMode) {
      setSelectedSigId(null);
    }
    setSignMode(nextMode);
  };

  const applyTypeDraft = (nextName: string, nextStyle: TypeStyle) => {
    const trimmed = nextName.trim();
    const url = trimmed ? renderTypedSignaturePngDataUrl(nextName, nextStyle, inkHex) : '';
    setTypedDataUrl(url);
    if (!selectedSigId) return;
    setSignatures((prev) =>
      prev.map((s) => {
        if (s.id !== selectedSigId) return s;
        if (s.dataUrl && s.source && s.source !== 'type') return s;
        return {
          ...s,
          dataUrl: url,
          source: url ? 'type' : undefined,
          label: url ? trimmed.slice(0, 14) : 'Typed',
        };
      })
    );
  };

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${activeSigPreviewUrl.length}:${signatures
        .map(
          (s) =>
            `${s.id}@p${s.pageNum}:${s.posXPct},${s.posYPct},${s.widthPct},${s.angleDeg},${s.dataUrl.length}`
        )
        .join('|')}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const syncSlidersFromSig = (sig: PlacedSignature) => {
    setPosXPct(sig.posXPct);
    setPosYPct(sig.posYPct);
    setWidthPct(sig.widthPct);
    setAngleDeg(sig.angleDeg);
  };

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
      const initialBox: PlacedSignature = {
        id: 'sig-1',
        pageNum: 1,
        dataUrl: activeSigPreviewUrl,
        source: activeSigPreviewUrl ? signMode : undefined,
        label: activeLabel,
        posXPct: 72,
        posYPct: 82,
        widthPct: 26,
        angleDeg: 0,
      };
      nextSigSeqRef.current = 2;
      setSignatures([initialBox]);
      setHistory([]);
      setSelectedSigId(initialBox.id);
      syncSlidersFromSig(initialBox);
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs must be unlocked first.`);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setTargetPage(clamped);
    const firstOnPage = signatures.find((s) => s.pageNum === clamped) ?? null;
    setSelectedSigId(firstOnPage?.id ?? null);
    if (firstOnPage) {
      syncSlidersFromSig(firstOnPage);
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

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setSignatures(prev);
    const stillSelected = selectedSigId ? prev.find((s) => s.id === selectedSigId) : null;
    if (stillSelected) {
      syncSlidersFromSig(stillSelected);
    } else {
      const firstOnPage = prev.find((s) => s.pageNum === targetPage) ?? null;
      setSelectedSigId(firstOnPage?.id ?? null);
      if (firstOnPage) syncSlidersFromSig(firstOnPage);
    }
  };

  const handleDeleteBox = (boxId: string) => {
    const remaining = signatures.filter((s) => s.id !== boxId);
    pushHistory(remaining);
    if (selectedSigId === boxId) {
      const nextOnPage = remaining.find((s) => s.pageNum === targetPage) ?? null;
      setSelectedSigId(nextOnPage?.id ?? null);
      if (nextOnPage) syncSlidersFromSig(nextOnPage);
    }
  };

  const handleClearSpecificPage = (pageNum: number) => {
    const remaining = signatures.filter((s) => s.pageNum !== pageNum);
    if (remaining.length === signatures.length) return;
    pushHistory(remaining);
    if (selectedSig && selectedSig.pageNum === pageNum) {
      setSelectedSigId(null);
    }
  };

  const handleClearCurrentPage = () => {
    handleClearSpecificPage(targetPage);
  };

  const handleCopySignature = (sig: PlacedSignature) => {
    if (!sig.dataUrl) return;
    setCopiedSig({
      dataUrl: sig.dataUrl,
      source: sig.source,
      label: sig.label,
      posXPct: sig.posXPct,
      posYPct: sig.posYPct,
      widthPct: sig.widthPct,
      angleDeg: sig.angleDeg,
    });
    setJustCopiedId(sig.id);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setJustCopiedId(null);
      copiedTimerRef.current = null;
    }, 1200);
  };

  const handlePasteSignature = () => {
    if (!copiedSig || job.processing) return;
    let nextX = copiedSig.posXPct;
    let nextY = copiedSig.posYPct;
    // Nudge slightly on the same page if an identical spot already has a box.
    for (let step = 0; step < 5; step++) {
      const collides = currentPageSignatures.some(
        (s) => Math.abs(s.posXPct - nextX) <= 3 && Math.abs(s.posYPct - nextY) <= 3
      );
      if (!collides) break;
      nextX = Math.max(8, Math.min(92, nextX + 4));
      nextY = Math.max(6, Math.min(94, nextY + 4));
    }
    const pastedBox: PlacedSignature = {
      id: `sig-${nextSigSeqRef.current++}`,
      pageNum: targetPage,
      dataUrl: copiedSig.dataUrl,
      source: copiedSig.source,
      label: copiedSig.label,
      posXPct: nextX,
      posYPct: nextY,
      widthPct: copiedSig.widthPct,
      angleDeg: copiedSig.angleDeg,
    };
    pushHistory([...signatures, pastedBox]);
    setSelectedSigId(pastedBox.id);
    syncSlidersFromSig(pastedBox);
  };

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const syncDrawPreview = (force = false) => {
    const now = performance.now();
    if (!force && now - lastSyncRef.current < 45) return;
    lastSyncRef.current = now;
    const canvas = padRef.current;
    if (canvas) {
      const url = canvas.toDataURL('image/png');
      setDrawPreviewUrl(url);
      if (selectedSigId) {
        setSignatures((prev) =>
          prev.map((s) => {
            if (s.id !== selectedSigId) return s;
            if (s.dataUrl && s.source && s.source !== 'draw') return s;
            return { ...s, dataUrl: url, source: 'draw', label: 'Drawn' };
          })
        );
      }
    }
  };

  const getPadCoords = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width),
      y: ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height),
    };
  };

  const handlePadDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPadCoords(e);
    lastPtRef.current = pt;
    ctx.strokeStyle = inkHex;
    ctx.lineWidth = strokePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, strokePx / 2, 0, Math.PI * 2);
    ctx.fillStyle = inkHex;
    ctx.fill();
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
    syncDrawPreview(true);
  };

  const clearPad = () => {
    const canvas = padRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setDrawPreviewUrl('');
    if (selectedSigId && signMode === 'draw') {
      setSignatures((prev) =>
        prev.map((s) => {
          if (s.id !== selectedSigId) return s;
          if (s.dataUrl && s.source && s.source !== 'draw') return s;
          return { ...s, dataUrl: '', source: undefined };
        })
      );
    }
  };

  const handleUploadSig = (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      job.setError(`Signature image: ${err}`);
      return;
    }
    job.setError('');
    setUploadedSig(file);
    if (signMode === 'draw') setDrawPreviewUrl('');
    setSignMode('upload');
    void fileToPngDataUrl(file)
      .then((dataUrl) => {
        setUploadedPngDataUrl(dataUrl);
        if (selectedSigId) {
          setSignatures((prev) =>
            prev.map((s) => {
              if (s.id !== selectedSigId) return s;
              if (s.dataUrl && s.source && s.source !== 'upload') return s;
              return { ...s, dataUrl, source: 'upload', label: file.name.slice(0, 14) };
            })
          );
        }
      })
      .catch((e) => {
        job.setError(e instanceof Error ? e.message : 'Could not decode uploaded signature.');
      });
  };

  const handleStageClick = (e: PointerEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextX = Math.max(8, Math.min(92, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const nextY = Math.max(6, Math.min(94, Math.round(((e.clientY - rect.top) / rect.height) * 100)));

    // Place a new signature box using only the active mode's current input (empty if blank).
    const newBox: PlacedSignature = {
      id: `sig-${nextSigSeqRef.current++}`,
      pageNum: targetPage,
      dataUrl: activeSigPreviewUrl,
      source: activeSigPreviewUrl ? signMode : undefined,
      label: activeLabel,
      posXPct: nextX,
      posYPct: nextY,
      widthPct,
      angleDeg,
    };
    pushHistory([...signatures, newBox]);
    setSelectedSigId(newBox.id);
    setPosXPct(nextX);
    setPosYPct(nextY);
  };

  const beginOverlayDrag = (
    kind: 'move' | 'resize' | 'rotate',
    sig: PlacedSignature,
    e: PointerEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedSigId(sig.id);
    syncSlidersFromSig(sig);

    if (kind === 'rotate') {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      overlayDragRef.current = {
        kind: 'rotate',
        boxId: sig.id,
        centerX: rect.left + (rect.width * sig.posXPct) / 100,
        centerY: rect.top + (rect.height * sig.posYPct) / 100,
        origSig: sig,
      };
      return;
    }
    overlayDragRef.current = {
      kind,
      boxId: sig.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origSig: sig,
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
      const clampedDeg = Math.max(-180, Math.min(180, deg));
      setAngleDeg(clampedDeg);
      setSignatures((prev) =>
        prev.map((s) => (s.id === drag.boxId ? { ...s, angleDeg: clampedDeg } : s))
      );
      return;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
    if (drag.kind === 'move') {
      const nextX = Math.max(8, Math.min(92, Math.round(drag.origSig.posXPct + dxPct)));
      const nextY = Math.max(6, Math.min(94, Math.round(drag.origSig.posYPct + dyPct)));
      setPosXPct(nextX);
      setPosYPct(nextY);
      setSignatures((prev) =>
        prev.map((s) => (s.id === drag.boxId ? { ...s, posXPct: nextX, posYPct: nextY } : s))
      );
    } else {
      const nextW = Math.max(12, Math.min(65, Math.round(drag.origSig.widthPct + dxPct * 1.4)));
      setWidthPct(nextW);
      setSignatures((prev) =>
        prev.map((s) => (s.id === drag.boxId ? { ...s, widthPct: nextW } : s))
      );
    }
  };

  const endOverlayDrag = (e: PointerEvent<HTMLElement>) => {
    const drag = overlayDragRef.current;
    if (!drag) return;
    const finalSig = signatures.find((s) => s.id === drag.boxId);
    const orig = drag.origSig;
    if (
      finalSig &&
      (finalSig.posXPct !== orig.posXPct ||
        finalSig.posYPct !== orig.posYPct ||
        finalSig.widthPct !== orig.widthPct ||
        finalSig.angleDeg !== orig.angleDeg)
    ) {
      const snapshotBefore = signatures.map((s) => (s.id === drag.boxId ? orig : s));
      setHistory((prev) => [...prev.slice(-29), snapshotBefore]);
    }
    overlayDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const updateSelectedGeometry = (
    patch: Partial<Pick<PlacedSignature, 'posXPct' | 'posYPct' | 'widthPct' | 'angleDeg'>>
  ) => {
    if (!selectedSigId) return;
    setSignatures((prev) =>
      prev.map((s) => (s.id === selectedSigId ? { ...s, ...patch } : s))
    );
  };

  const readySignatures = useMemo(
    () =>
      signatures
        .filter((s) => Boolean(s.dataUrl))
        .map((s) => ({ ...s, resolvedUrl: s.dataUrl })),
    [signatures]
  );

  const handleApplySign = async () => {
    if (!sourceFile) return;

    if (signatures.length === 0) {
      job.setError('Click anywhere on a PDF page to add a signature box first.');
      return;
    }
    if (readySignatures.length === 0) {
      job.setError('Draw, type, or upload your signature before exporting.');
      return;
    }

    const signedPageSet = new Set(readySignatures.map((s) => s.pageNum));
    const base = stripExtension(sourceFile.name);
    const labelSuffix =
      readySignatures.length === 1
        ? `Signed page ${readySignatures[0].pageNum}`
        : `${readySignatures.length} signatures across ${signedPageSet.size} page(s)`;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${labelSuffix}`,
      filename: `${base}_signed.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount, signedBoxes: readySignatures.length },
      execute: async ({ setStatus, setProgress }) => {
        setStatus('Embedding signatures cleanly...');
        setProgress(25);
        const { PDFDocument, degrees } = await import('pdf-lib');
        const doc = await PDFDocument.load(await sourceFile.arrayBuffer());
        const pages = doc.getPages();

        for (let i = 0; i < readySignatures.length; i++) {
          const item = readySignatures[i];
          const page = pages[item.pageNum - 1];
          if (!page) continue;

          const pngBytes = await dataUrlToBytes(item.resolvedUrl);
          const sigImg = await doc.embedPng(pngBytes);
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
          setProgress(25 + Math.round(((i + 1) / readySignatures.length) * 60));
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
    setSourceFile(null);
    setTypedName('');
    setTypedDataUrl('');
    setUploadedSig(null);
    setUploadedPngDataUrl('');
    setCopiedSig(null);
    setJustCopiedId(null);
    setPageCount(0);
    setSignatures([]);
    setHistory([]);
    setSelectedSigId(null);
    clearPad();
  };

  return (
    <div
      className="space-y-5"
      onKeyDown={(e) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        ) {
          return;
        }
        if (!(e.metaKey || e.ctrlKey)) return;
        const k = e.key.toLowerCase();
        if (k === 'c' && selectedSig?.dataUrl) {
          e.preventDefault();
          handleCopySignature(selectedSig);
        } else if (k === 'v' && copiedSig) {
          e.preventDefault();
          handlePasteSignature();
        }
      }}
    >
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to draw, type, or stamp signatures locally"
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
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${
              pageCount === 1 ? 'page' : 'pages'
            } · ${pageSizePt.w}×${pageSizePt.h} pt · ${signatures.length} ${
              signatures.length === 1 ? 'signature box' : 'signature boxes'
            }`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Interactive Page Placement Stage */}
          {previewThumb.url && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      variant="outline"
                      aria-label="Undo"
                      disabled={history.length === 0 || job.processing}
                      onClick={handleUndo}
                      className="min-h-[44px] w-11 p-0"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Clear page">
                    <Button
                      type="button"
                      variant="outline"
                      aria-label="Clear page"
                      disabled={currentPageSignatures.length === 0 || job.processing}
                      onClick={handleClearCurrentPage}
                      className="min-h-[44px] w-11 p-0"
                    >
                      <Eraser className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip
                    label={
                      copiedSig
                        ? 'Paste copied signature onto this page (Ctrl/Cmd+V)'
                        : 'Copy a signature box first'
                    }
                  >
                    <Button
                      type="button"
                      variant={copiedSig ? 'secondary' : 'outline'}
                      aria-label="Paste copied signature"
                      disabled={!copiedSig || job.processing}
                      onClick={handlePasteSignature}
                      className={`min-h-[44px] w-11 p-0 ${
                        copiedSig ? 'border-primary/60 text-foreground' : ''
                      }`}
                    >
                      <ClipboardPaste className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <PdfPageNavigator
                    page={targetPage}
                    pageCount={pageCount}
                    loading={pageLoading}
                    onChangePage={handlePageChange}
                  />
                  <PrecisionControlsMenu
                    label="Controls"
                    title="Box Position & Size"
                    disabled={!selectedSig || job.processing}
                  >
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Width</span>
                        <strong className="text-foreground">{widthPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={12}
                        max={65}
                        disabled={!selectedSig}
                        value={widthPct}
                        onChange={(e) => {
                          const nextW = parseInt(e.target.value, 10);
                          setWidthPct(nextW);
                          updateSelectedGeometry({ widthPct: nextW });
                        }}
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Rotation</span>
                        <strong className="text-foreground">{angleDeg}°</strong>
                      </span>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        step={5}
                        disabled={!selectedSig}
                        value={angleDeg}
                        onChange={(e) => {
                          const nextA = parseInt(e.target.value, 10);
                          setAngleDeg(nextA);
                          updateSelectedGeometry({ angleDeg: nextA });
                        }}
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Horizontal</span>
                        <strong className="text-foreground">{posXPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={10}
                        max={90}
                        disabled={!selectedSig}
                        value={posXPct}
                        onChange={(e) => {
                          const nextX = parseInt(e.target.value, 10);
                          setPosXPct(nextX);
                          updateSelectedGeometry({ posXPct: nextX });
                        }}
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                    <label className="block space-y-1 text-xs font-mono">
                      <span className="flex justify-between text-muted-foreground">
                        <span>Vertical</span>
                        <strong className="text-foreground">{posYPct}%</strong>
                      </span>
                      <input
                        type="range"
                        min={8}
                        max={92}
                        disabled={!selectedSig}
                        value={posYPct}
                        onChange={(e) => {
                          const nextY = parseInt(e.target.value, 10);
                          setPosYPct(nextY);
                          updateSelectedGeometry({ posYPct: nextY });
                        }}
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </label>
                  </PrecisionControlsMenu>
                </div>
              </div>

              <div className="relative overflow-hidden flex justify-center bg-secondary/40 rounded-md p-6 sm:p-8">
                <PdfPageSummaryDrawer
                  open={summaryOpen}
                  onOpenChange={setSummaryOpen}
                  summaryLabel={signatureSummaryLabel}
                  emptyLabel="No signature boxes placed yet."
                  activePage={targetPage}
                  entries={pageSummaryEntries}
                  onJumpPage={handlePageChange}
                  onClearPage={handleClearSpecificPage}
                />

                <div
                  ref={stageRef}
                  onPointerDown={handleStageClick}
                  className="relative inline-block max-w-[360px] bg-white rounded shadow-sm cursor-crosshair select-none touch-none"
                >
                  <img
                    src={previewThumb.url}
                    alt={`PDF page ${targetPage} signature placement`}
                    className="max-h-[420px] max-w-full w-auto block rounded border border-border pointer-events-none"
                  />
                  {currentPageSignatures.map((sig) => {
                    const isSelected = sig.id === selectedSigId;
                    const sigPreview = sig.dataUrl;
                    return (
                      <div
                        key={sig.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Signature box on page ${targetPage}`}
                        onPointerDown={(e) => beginOverlayDrag('move', sig, e)}
                        onPointerMove={moveOverlayDrag}
                        onPointerUp={endOverlayDrag}
                        onPointerCancel={endOverlayDrag}
                        onKeyDown={(e) => {
                          if (e.key === 'Delete' || e.key === 'Backspace') {
                            e.preventDefault();
                            pushHistory(signatures.filter((s) => s.id !== sig.id));
                            if (selectedSigId === sig.id) setSelectedSigId(null);
                          }
                        }}
                        style={{
                          left: `${sig.posXPct}%`,
                          top: `${sig.posYPct}%`,
                          width: `${sig.widthPct}%`,
                          transform: `translate(-50%, -50%) rotate(${-sig.angleDeg}deg)`,
                        }}
                        className={`absolute border-2 rounded px-1 py-0.5 flex items-center justify-center min-h-[28px] cursor-grab active:cursor-grabbing touch-none ${
                          isSelected
                            ? 'border-solid border-primary bg-primary/15 ring-2 ring-primary/40'
                            : 'border-dashed border-foreground/60 bg-primary/10'
                        }`}
                      >
                        {isSelected && sig.dataUrl && (
                          <button
                            type="button"
                            aria-label="Copy signature"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopySignature(sig);
                            }}
                            className="absolute top-0 left-0 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-card text-foreground border-2 border-foreground shadow flex items-center justify-center cursor-pointer hover:bg-secondary z-10 after:absolute after:-inset-2 after:content-['']"
                            title="Copy signature to paste elsewhere"
                          >
                            {justCopiedId === sig.id ? (
                              <Check className="w-3.5 h-3.5 text-success-ink" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {isSelected && (
                          <button
                            type="button"
                            aria-label="Delete signature box"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteBox(sig.id);
                            }}
                            className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground border-2 border-white shadow flex items-center justify-center cursor-pointer hover:brightness-95 z-10 after:absolute after:-inset-2 after:content-['']"
                            title="Delete signature box"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isSelected && (
                          <button
                            type="button"
                            aria-label={`Rotate signature (${sig.angleDeg}°)`}
                            onPointerDown={(e) => beginOverlayDrag('rotate', sig, e)}
                            onPointerMove={moveOverlayDrag}
                            onPointerUp={endOverlayDrag}
                            onPointerCancel={endOverlayDrag}
                            className="absolute -top-8 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-primary text-primary-foreground border border-foreground shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none after:absolute after:-inset-2 after:content-['']"
                            title={`Drag to rotate signature (${sig.angleDeg}°)`}
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {sigPreview ? (
                          <img
                            src={sigPreview}
                            alt="Live signature preview"
                            className="w-full h-auto object-contain pointer-events-none"
                          />
                        ) : (
                          <span className="text-[10px] font-mono font-semibold text-foreground pointer-events-none">
                            Signature Box
                          </span>
                        )}
                        {isSelected && (
                          <span
                            role="slider"
                            aria-label="Resize signature width"
                            aria-valuemin={12}
                            aria-valuemax={65}
                            aria-valuenow={sig.widthPct}
                            onPointerDown={(e) => beginOverlayDrag('resize', sig, e)}
                            onPointerMove={moveOverlayDrag}
                            onPointerUp={endOverlayDrag}
                            onPointerCancel={endOverlayDrag}
                            className="absolute -bottom-2.5 -right-2.5 w-6 h-6 rounded-full bg-primary border-2 border-foreground shadow cursor-nwse-resize flex items-center justify-center touch-none after:absolute after:-inset-2.5 after:content-['']"
                            title="Drag corner to resize signature"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-xs font-mono text-muted-foreground">
                <span>
                  {currentPageSignatures.length === 0
                    ? `Click anywhere on Page ${targetPage} to place a signature here.`
                    : 'Click empty page space to add another signature, or drag a box to move, resize, or rotate.'}
                </span>
                <HelpTooltip
                  label="Multi-page and multi-signature placement"
                  text="Page 1 starts with one box ready. Switch pages above and click anywhere to add another signature, or use Copy (top-left of a selected box) and Paste above to reuse a signature across pages."
                />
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
                    onClick={() => handleSelectMode(tab.id)}
                    className={`min-h-[44px] px-2.5 text-xs font-mono rounded border inline-flex items-center justify-center gap-1.5 transition-colors ${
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
                    onChange={(e) => {
                      const next = e.target.value;
                      setTypedName(next);
                      applyTypeDraft(next, typeStyle);
                    }}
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
                        onClick={() => {
                          setTypeStyle(st.id);
                          applyTypeDraft(typedName, st.id);
                        }}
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
                <Button type="button" size="sm" variant="outline" onClick={() => uploadInputRef.current?.click()} className="min-h-[44px]">
                  <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                  {uploadedSig ? 'Change Signature' : 'Choose Image'}
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              Boxes: <strong className="text-foreground">{signatures.length} ({new Set(signatures.map((s) => s.pageNum)).size} page(s))</strong>
            </span>
            <span>
              Mode: <strong className="text-foreground">{signMode.toUpperCase()}</strong>
            </span>
            <span>
              Box: <strong className="text-foreground">{widthPct}% · {angleDeg}°</strong>
            </span>
            <span>Lossless PDF</span>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || readySignatures.length === 0}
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
