import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FilePlus2,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, MAX_PDF_PAGES, renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  buildRedactedPdf,
  clampPct,
  findTextRedactionBoxes,
  moveRedactionBox,
  normalizeRedactionBox,
  type PdfRedactionBox,
  type RedactRawTextItem,
} from '@/lib/pdfRedactUtils';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import {
  PdfOutputPreview,
  PdfPageSummaryDrawer,
  summarizePdfItemsByPage,
} from './PdfPreviewBar';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const FILL_OPTIONS = [
  { id: '#141413', label: 'Solid Black', swatchClass: 'bg-neutral-900 border-neutral-950' },
  { id: '#ffffff', label: 'Solid White', swatchClass: 'bg-white border-neutral-400' },
] as const;

type DragMode =
  | { kind: 'draw'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'move'; boxId: string; startX: number; startY: number; origBox: PdfRedactionBox }
  | { kind: 'resize'; boxId: string; startX: number; startY: number; origBox: PdfRedactionBox };

const RedactPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [boxes, setBoxes] = useState<PdfRedactionBox[]>([]);
  const [history, setHistory] = useState<PdfRedactionBox[][]>([]);
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<DragMode | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);

  const [fillHex, setFillHex] = useState<string>('#141413');
  const [stripMetadata, setStripMetadata] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFeedback, setSearchFeedback] = useState('');
  const [searching, setSearching] = useState(false);

  const previewThumb = useObjectUrl();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const pageLoadSeqRef = useRef(0);
  const nextBoxSeqRef = useRef(1);
  const job = useToolJob<{ redactedPages: number[]; boxCount: number }>();

  const currentPageBoxes = useMemo(
    () => boxes.filter((b) => b.pageNum === currentPage),
    [boxes, currentPage]
  );

  const selectedBox = useMemo(
    () => boxes.find((b) => b.id === selectedBoxId) ?? null,
    [boxes, selectedBoxId]
  );
  const displayedFillHex = selectedBox ? selectedBox.fillHex || fillHex : fillHex;

  const redactedPageCount = useMemo(
    () => new Set(boxes.map((b) => b.pageNum)).size,
    [boxes]
  );

  const pageSummaryEntries = useMemo(() => summarizePdfItemsByPage(boxes), [boxes]);
  const redactionSummaryLabel = `${boxes.length} ${
    boxes.length === 1 ? 'box' : 'boxes'
  } on ${pageSummaryEntries.length} ${pageSummaryEntries.length === 1 ? 'page' : 'pages'}`;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${fillHex}:${stripMetadata}:${JSON.stringify(boxes)}`
    : '';

  const { syncSettingsKey } = job;

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const pushHistory = (nextBoxes: PdfRedactionBox[]) => {
    setHistory((prev) => [...prev.slice(-29), boxes]);
    setBoxes(nextBoxes);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setBoxes(prev);
    if (selectedBoxId && !prev.some((b) => b.id === selectedBoxId)) {
      setSelectedBoxId(null);
    }
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    setSearchFeedback('');
    setInspecting(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await renderSinglePdfPagePreview(new File([bytes], file.name, { type: file.type }), 1, 680);
      if (info.pageCount > MAX_PDF_PAGES) {
        job.setError(
          `This PDF has ${info.pageCount} pages. Browser Redact PDF supports up to ${MAX_PDF_PAGES} pages.`
        );
        return;
      }

      job.clearResult();
      setSourceFile(file);
      setSourceBytes(bytes);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setBoxes([]);
      setHistory([]);
      setSelectedBoxId(null);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be read. Unlock encrypted PDFs before redacting.`);
    } finally {
      setInspecting(false);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setCurrentPage(clamped);
    setSelectedBoxId(null);
    const seq = ++pageLoadSeqRef.current;
    setPageLoading(true);
    try {
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 680);
      if (pageLoadSeqRef.current !== seq) {
        if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
        return;
      }
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Retain existing preview if transient error occurs.
    } finally {
      if (pageLoadSeqRef.current === seq) setPageLoading(false);
    }
  };

  const handleReset = () => {
    pageLoadSeqRef.current += 1;
    previewThumb.clear();
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setSourceBytes(null);
    setPageCount(0);
    setCurrentPage(1);
    setBoxes([]);
    setHistory([]);
    setSelectedBoxId(null);
    setSearchQuery('');
    setSearchFeedback('');
  };

  const getPointerPct = (e: PointerEvent<HTMLElement>): { xPct: number; yPct: number } | null => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      xPct: clampPct(((e.clientX - rect.left) / rect.width) * 100, 0, 100),
      yPct: clampPct(((e.clientY - rect.top) / rect.height) * 100, 0, 100),
    };
  };

  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const pt = getPointerPct(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedBoxId(null);
    setDragState({
      kind: 'draw',
      startX: pt.xPct,
      startY: pt.yPct,
      curX: pt.xPct,
      curY: pt.yPct,
    });
  };

  const handleBoxPointerDown = (e: PointerEvent<HTMLDivElement>, box: PdfRedactionBox) => {
    e.stopPropagation();
    const pt = getPointerPct(e);
    if (!pt) return;
    stageRef.current?.setPointerCapture(e.pointerId);
    setSelectedBoxId(box.id);
    setDragState({
      kind: 'move',
      boxId: box.id,
      startX: pt.xPct,
      startY: pt.yPct,
      origBox: box,
    });
  };

  const handleResizePointerDown = (e: PointerEvent<HTMLButtonElement>, box: PdfRedactionBox) => {
    e.stopPropagation();
    const pt = getPointerPct(e);
    if (!pt) return;
    stageRef.current?.setPointerCapture(e.pointerId);
    setSelectedBoxId(box.id);
    setDragState({
      kind: 'resize',
      boxId: box.id,
      startX: pt.xPct,
      startY: pt.yPct,
      origBox: box,
    });
  };

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const pt = getPointerPct(e);
    if (!pt) return;

    if (dragState.kind === 'draw') {
      setDragState({ ...dragState, curX: pt.xPct, curY: pt.yPct });
      return;
    }

    if (dragState.kind === 'move') {
      const moved = moveRedactionBox(
        dragState.origBox,
        pt.xPct - dragState.startX,
        pt.yPct - dragState.startY
      );
      setBoxes((prev) => prev.map((b) => (b.id === dragState.boxId ? moved : b)));
      return;
    }

    if (dragState.kind === 'resize') {
      const orig = dragState.origBox;
      const nextW = Math.max(1.2, Math.min(100 - orig.xPct, pt.xPct - orig.xPct));
      const nextH = Math.max(1.2, Math.min(100 - orig.yPct, pt.yPct - orig.yPct));
      setBoxes((prev) =>
        prev.map((b) =>
          b.id === dragState.boxId
            ? { ...b, wPct: Number(nextW.toFixed(3)), hPct: Number(nextH.toFixed(3)) }
            : b
        )
      );
    }
  };

  const handleStagePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Capture may already be released.
    }

    if (dragState.kind === 'draw') {
      const box = normalizeRedactionBox(
        dragState.startX,
        dragState.startY,
        dragState.curX,
        dragState.curY,
        currentPage,
        `redact-manual-${nextBoxSeqRef.current++}`,
        'manual',
        fillHex
      );
      if (box) {
        pushHistory([...boxes, box]);
        setSelectedBoxId(box.id);
      }
    } else if (dragState.kind === 'move' || dragState.kind === 'resize') {
      const orig = dragState.origBox;
      const finalBox = boxes.find((b) => b.id === orig.id);
      if (
        finalBox &&
        (finalBox.xPct !== orig.xPct ||
          finalBox.yPct !== orig.yPct ||
          finalBox.wPct !== orig.wPct ||
          finalBox.hPct !== orig.hPct)
      ) {
        // Record Undo snapshot representing before the move/resize gesture started.
        const beforeList = boxes.map((b) => (b.id === orig.id ? orig : b));
        setHistory((prev) => [...prev.slice(-29), beforeList]);
      }
    }
    setDragState(null);
  };

  const handleSelectFill = (nextHex: string) => {
    setFillHex(nextHex);
    if (selectedBoxId) {
      const currentSelected = boxes.find((b) => b.id === selectedBoxId);
      if (currentSelected && (currentSelected.fillHex || fillHex) !== nextHex) {
        pushHistory(
          boxes.map((b) => (b.id === selectedBoxId ? { ...b, fillHex: nextHex } : b))
        );
      }
    }
  };

  const handleDeleteBox = (boxId: string) => {
    pushHistory(boxes.filter((b) => b.id !== boxId));
    if (selectedBoxId === boxId) setSelectedBoxId(null);
  };

  const handleClearSpecificPage = (pageNum: number) => {
    const remaining = boxes.filter((b) => b.pageNum !== pageNum);
    if (remaining.length === boxes.length) return;
    pushHistory(remaining);
    if (selectedBox && selectedBox.pageNum === pageNum) {
      setSelectedBoxId(null);
    }
  };

  const handleClearCurrentPage = () => {
    handleClearSpecificPage(currentPage);
  };

  const handleSearchMark = async (scope: 'current' | 'all') => {
    if (!sourceBytes || !searchQuery.trim() || searching) return;
    setSearching(true);
    setSearchFeedback('');
    job.setError('');

    let loadingTask: {
      promise: Promise<{
        numPages: number;
        getPage: (p: number) => Promise<{
          getViewport: (opts: { scale: number }) => { width: number; height: number };
          getTextContent: () => Promise<{ items: unknown[] }>;
          cleanup: () => void;
        }>;
      }>;
      destroy: () => Promise<void>;
    } | null = null;
    try {
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data: sourceBytes.slice() });
      const doc = await loadingTask.promise;

      const targetPages =
        scope === 'current'
          ? [currentPage]
          : Array.from({ length: doc.numPages }, (_, idx) => idx + 1);

      const foundBoxes: PdfRedactionBox[] = [];
      for (const p of targetPages) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const matches = findTextRedactionBoxes(
          (content.items || []) as RedactRawTextItem[],
          vp.width,
          vp.height,
          p,
          searchQuery,
          fillHex
        ).map((m) => ({
          ...m,
          id: `redact-search-${nextBoxSeqRef.current++}`,
        }));
        foundBoxes.push(...matches);
        page.cleanup();
      }

      if (foundBoxes.length === 0) {
        setSearchFeedback(
          `No matching text found for "${searchQuery.trim()}" ${
            scope === 'current' ? `on page ${currentPage}` : 'across the PDF'
          }.`
        );
      } else {
        pushHistory([...boxes, ...foundBoxes]);
        setSearchFeedback(
          `Marked ${foundBoxes.length} ${foundBoxes.length === 1 ? 'match' : 'matches'} ${
            scope === 'current' ? `on page ${currentPage}` : `across ${targetPages.length} pages`
          }. Review the boxes before applying.`
        );
      }
    } catch {
      setSearchFeedback('Could not scan PDF text layers for that search query.');
    } finally {
      await loadingTask?.destroy();
      setSearching(false);
    }
  };

  const handleApplyRedactions = async () => {
    if (!sourceFile || !sourceBytes || boxes.length === 0) return;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: 'REDACTED PDF',
      filename: `${stripExtension(sourceFile.name)}-redacted.pdf`,
      verifyKind: 'pdf',
      meta: { redactedPages: Array.from(new Set(boxes.map((b) => b.pageNum))).sort((a, b) => a - b), boxCount: boxes.length },
      execute: async ({ isCancelled, setStatus, setProgress }) => {
        const out = await buildRedactedPdf({
          fileBytes: sourceBytes,
          boxes,
          fillHex,
          stripMetadata,
          isCancelled,
          onProgress: (pct, msg) => {
            setProgress(pct);
            setStatus(msg);
          },
        });
        return new Blob([out.bytes.slice()], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const draftRect =
    dragState && dragState.kind === 'draw'
      ? {
          left: Math.min(dragState.startX, dragState.curX),
          top: Math.min(dragState.startY, dragState.curY),
          width: Math.abs(dragState.curX - dragState.startX),
          height: Math.abs(dragState.curY - dragState.startY),
        }
      : null;

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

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
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF file to permanently redact sensitive text and areas"
            formatsHint="PDF · Burns redactions onto flattened pages"
            limitHint={`Up to 50 MB · Max ${MAX_PDF_PAGES} pages`}
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {inspecting && <ProcessingStatusBar status="Loading PDF pages locally..." progress={null} />}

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
                  {formatBytes(sourceFile.size)} · {redactedPageCount}/{pageCount}p · {boxes.length}{' '}
                  {boxes.length === 1 ? 'box' : 'boxes'}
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
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo"
                      disabled={history.length === 0 || job.processing}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Clear page">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Clear page"
                      disabled={currentPageBoxes.length === 0 || job.processing}
                      onClick={handleClearCurrentPage}
                    >
                      <Eraser className="size-4" />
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

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={() => {
                      handleDownload();
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={boxes.length === 0 || job.processing}
                    onClick={handleApplyRedactions}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <ShieldAlert className="size-4" />}
                    {boxes.length === 0 ? 'Mark areas' : `Redact (${boxes.length})`}
                  </Button>
                )}
              </div>
            </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle items-start">
            {/* Left column: interactive drag-to-redact PDF canvas (flat sunken well, zero nested boxes) */}
            <div className="lg:col-span-7 bg-surface-sunken/55 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Drag across the page to mark a redaction box
                </span>
                {pageCount > 0 && (
                  <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                    {currentPage} / {pageCount}
                  </span>
                )}
              </div>

              <div className="relative rounded-lg bg-surface-sunken px-12 sm:px-14 py-5 sm:py-6 flex items-center justify-center overflow-hidden">
                <PdfPageSummaryDrawer
                  open={summaryOpen}
                  onOpenChange={setSummaryOpen}
                  summaryLabel={redactionSummaryLabel}
                  emptyLabel="No redaction boxes marked yet."
                  activePage={currentPage}
                  entries={pageSummaryEntries}
                  onJumpPage={handlePageChange}
                  onClearPage={handleClearSpecificPage}
                />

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

                {previewThumb.url ? (
                  <div
                    ref={stageRef}
                    onPointerDown={handleStagePointerDown}
                    onPointerMove={handleStagePointerMove}
                    onPointerUp={handleStagePointerUp}
                    onPointerCancel={handleStagePointerUp}
                    className="relative inline-block select-none touch-none cursor-crosshair max-w-full"
                  >
                    <img
                      src={previewThumb.url}
                      alt={`PDF page ${currentPage} redaction canvas`}
                      draggable={false}
                      className="max-h-[500px] w-auto block rounded border border-border bg-white shadow-sm pointer-events-none"
                      style={{ opacity: pageLoading ? 0.6 : 1 }}
                    />

                    {currentPageBoxes.map((box) => {
                      const isSelected = box.id === selectedBoxId;
                      const boxFill = box.fillHex || fillHex;
                      return (
                        <div
                          key={box.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`Redaction box on page ${currentPage}`}
                          onPointerDown={(e) => handleBoxPointerDown(e, box)}
                          onKeyDown={(e) => {
                            if (e.key === 'Delete' || e.key === 'Backspace') {
                              e.preventDefault();
                              pushHistory(boxes.filter((b) => b.id !== box.id));
                              setSelectedBoxId(null);
                              return;
                            }
                            const step = e.shiftKey ? 4 : 1;
                            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                              e.preventDefault();
                              const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
                              const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
                              const moved = moveRedactionBox(box, dx, dy);
                              pushHistory(boxes.map((b) => (b.id === box.id ? moved : b)));
                            }
                          }}
                          style={{
                            left: `${box.xPct}%`,
                            top: `${box.yPct}%`,
                            width: `${box.wPct}%`,
                            height: `${box.hPct}%`,
                            backgroundColor: boxFill,
                          }}
                          className={`absolute cursor-move border ${
                            isSelected
                              ? 'ring-2 ring-primary border-primary'
                              : boxFill === '#ffffff'
                                ? 'border-neutral-500'
                                : 'border-neutral-950'
                          }`}
                        >
                          {isSelected && (
                            <button
                              type="button"
                              aria-label="Delete redaction box"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteBox(box.id);
                              }}
                              className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground border-2 border-white shadow flex items-center justify-center cursor-pointer hover:brightness-95 z-10 after:absolute after:-inset-2 after:content-['']"
                              title="Delete redaction box"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isSelected && (
                            <button
                              type="button"
                              aria-label="Resize redaction box"
                              onPointerDown={(e) => handleResizePointerDown(e, box)}
                              className="absolute -right-2 -bottom-2 w-5 h-5 rounded-full bg-primary text-primary-foreground border border-border shadow cursor-nwse-resize"
                            />
                          )}
                        </div>
                      );
                    })}

                    {draftRect && (
                      <div
                        style={{
                          left: `${draftRect.left}%`,
                          top: `${draftRect.top}%`,
                          width: `${draftRect.width}%`,
                          height: `${draftRect.height}%`,
                          backgroundColor: fillHex === '#ffffff' ? 'rgba(255,255,255,0.75)' : 'rgba(20,20,19,0.6)',
                        }}
                        className="absolute border-2 border-dashed border-primary pointer-events-none"
                      />
                    )}
                  </div>
                ) : (
                  <div className="h-[340px] flex items-center justify-center text-xs font-mono text-muted-foreground">
                    Rendering PDF page...
                  </div>
                )}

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
            </div>

            {/* Right column: flat hairline-divided controls (zero nested boxes) */}
            <div className="lg:col-span-5 divide-y divide-border-subtle">
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    Find &amp; mark text
                  </span>
                  <HelpTooltip
                    label="Text search redaction"
                    text="Scans selectable PDF text for an exact phrase (like a phone number, email, or name) and places redaction boxes automatically for you to review."
                  />
                </div>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchQuery.trim()) {
                        e.preventDefault();
                        void handleSearchMark('current');
                      }
                    }}
                    placeholder="Word, email, phone, or ID..."
                    aria-label="Text to search and redact"
                    className="flex-1 min-w-0"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!searchQuery.trim() || searching || job.processing}
                    onClick={() => void handleSearchMark('current')}
                    className="min-h-[44px] text-xs"
                  >
                    <Search className="w-3.5 h-3.5 mr-1.5" />
                    Mark page
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!searchQuery.trim() || searching || job.processing}
                    onClick={() => void handleSearchMark('all')}
                    className="min-h-[44px] text-xs"
                  >
                    <Search className="w-3.5 h-3.5 mr-1.5" />
                    Mark all pages
                  </Button>
                </div>
                {searchFeedback && (
                  <p className="text-xs font-mono text-foreground">{searchFeedback}</p>
                )}
              </div>

              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {selectedBox ? 'Selected box fill' : 'Default fill color'}
                  </span>
                  {selectedBox && (
                    <button
                      type="button"
                      onClick={() => setSelectedBoxId(null)}
                      className="text-[11px] font-mono text-muted-foreground hover:text-foreground underline"
                    >
                      Deselect
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {FILL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={displayedFillHex === opt.id}
                      onClick={() => handleSelectFill(opt.id)}
                      className={`min-h-[44px] px-3 rounded-md border text-xs inline-flex items-center justify-center gap-2 transition-colors ${
                        displayedFillHex === opt.id
                          ? 'bg-primary text-primary-foreground border-primary font-semibold'
                          : 'bg-card border-border-control text-muted-foreground hover:text-foreground hover:border-border-strong'
                      }`}
                    >
                      <span className={`w-3.5 h-3.5 rounded-sm border ${opt.swatchClass}`} />
                      {opt.label}
                    </button>
                  ))}
                </div>

                {selectedBox && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-subtle">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">Selected box</p>
                      <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        p.{selectedBox.pageNum} · {Math.round(selectedBox.wPct)}% × {Math.round(selectedBox.hPct)}%
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {currentPageBoxes.length > 1 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const nextFill = selectedBox.fillHex || fillHex;
                            pushHistory(
                              boxes.map((b) =>
                                b.pageNum === currentPage ? { ...b, fillHex: nextFill } : b
                              )
                            );
                            toast.success(`Applied fill to page ${currentPage}`);
                          }}
                          className="text-xs"
                        >
                          Fill page
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Delete selected box"
                        onClick={() => handleDeleteBox(selectedBox.id)}
                        className="text-muted-foreground hover:text-destructive-ink"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {boxes.length > 0 && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-subtle text-xs">
                    <button
                      type="button"
                      onClick={() => setSummaryOpen(true)}
                      className="font-medium text-primary-ink hover:underline"
                    >
                      {boxes.length === 1
                        ? 'View 1 box'
                        : `View all ${boxes.length} boxes (${redactedPageCount}p)`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushHistory([]);
                        setSelectedBoxId(null);
                      }}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      Clear all
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 min-h-[40px] text-xs">
                  <div className="flex items-center gap-2.5">
                    <Checkbox
                      id="redact-strip-meta"
                      checked={stripMetadata}
                      onCheckedChange={(checked) => setStripMetadata(checked === true)}
                    />
                    <label htmlFor="redact-strip-meta" className="font-medium text-foreground cursor-pointer">
                      Strip document metadata
                    </label>
                  </div>
                  <HelpTooltip
                    label="Metadata removal"
                    text="Clears Title, Author, Subject, Keywords, and creation dates so document properties do not reveal sensitive details."
                  />
                </div>
              </div>

              <div className="p-4 sm:p-5 space-y-3">
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    Redacted pages are rebuilt as flat images so hidden text and links are deleted permanently. Unredacted pages keep selectable text.
                  </span>
                </p>

                {job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Redactions changed. Apply again to update the download.
                  </p>
                )}
                {job.error && <ToolErrorBanner message={job.error} onRetry={handleApplyRedactions} />}
              </div>
            </div>
          </div>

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
                <ActionTooltip label="Download redacted PDF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download redacted PDF"
                    onClick={() => {
                      handleDownload();
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <PdfOutputPreview blob={job.snapshot.blob} label="Redacted PDF preview" />
            </div>
          )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Burning redactions…'}
            progress={job.progress}
            stage="process"
            detail={`Flattening ${redactedPageCount} redacted ${redactedPageCount === 1 ? 'page' : 'pages'}`}
            onCancel={() => {
              job.cancel();
              toast.info('Redaction cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default RedactPdfTool;
