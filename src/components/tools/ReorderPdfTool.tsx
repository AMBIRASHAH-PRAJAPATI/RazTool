import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Copy,
  Download,
  FlipHorizontal2,
  GripVertical,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip, ActionTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import { MAX_PDF_PAGES, renderPdfThumbnails, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  type ReorderHistoryState,
  commitReorderStep,
  moveArrayItem,
  removePositionsByRange,
  swapArrayItems,
  undoReorderStep,
} from '@/lib/pdfPageRanges';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface ReorderCard {
  id: string;
  origPageNum: number;
  rotateDeg: 0 | 90 | 180 | 270;
  thumbUrl: string;
}

const ReorderPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [board, setBoard] = useState<ReorderHistoryState<ReorderCard>>({ items: [], past: [] });
  const [thumbUrlsToRevoke, setThumbUrlsToRevoke] = useState<string[]>([]);

  const [swapPickIdx, setSwapPickIdx] = useState<number | null>(null);
  const [swapStatus, setSwapStatus] = useState('');
  const [swapPosA, setSwapPosA] = useState('1');
  const [swapPosB, setSwapPosB] = useState('2');
  const [deleteRangeText, setDeleteRangeText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [showMoreTools, setShowMoreTools] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const loadSeqRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const origCardsRef = useRef<ReorderCard[]>([]);
  urlsRef.current = thumbUrlsToRevoke;

  const cards = board.items;
  const history = board.past;
  const job = useToolJob<{ pageCount: number }>();

  const commitCards = (updater: (prev: ReorderCard[]) => ReorderCard[]) => {
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const clampSwapInputs = (nextCount: number) => {
    const safeMax = Math.max(1, nextCount);
    setSwapPosA((cur) => {
      const n = parseInt(cur, 10);
      return Number.isFinite(n) && n > safeMax ? String(safeMax) : cur;
    });
    setSwapPosB((cur) => {
      const n = parseInt(cur, 10);
      return Number.isFinite(n) && n > safeMax ? String(safeMax) : cur;
    });
  };

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const orderKey = cards.map((c) => `${c.origPageNum}:${c.rotateDeg}`).join(',');
  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${orderKey}` : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    const mySeq = ++loadSeqRef.current;
    job.setError('');
    setSwapStatus('');
    setDeleteError('');
    setSwapPickIdx(null);
    setInspecting(true);

    try {
      const thumbs = await renderPdfThumbnails(
        file,
        240,
        () => loadSeqRef.current !== mySeq
      );
      if (loadSeqRef.current !== mySeq) return;

      const nextCards: ReorderCard[] = thumbs.map((t) => ({
        id: `p_${t.pageNum}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        origPageNum: t.pageNum,
        rotateDeg: 0,
        thumbUrl: t.thumbUrl,
      }));
      const nextUrls = thumbs.map((t) => t.thumbUrl).filter(Boolean);

      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      origCardsRef.current = nextCards;

      job.clearResult();
      setThumbUrlsToRevoke(nextUrls);
      setSourceFile(file);
      setBoard({ items: nextCards, past: [] });
      setDeleteRangeText('');
      setDeleteError('');
      setSwapPosA('1');
      setSwapPosB(nextCards.length > 1 ? '2' : '1');
    } catch (e) {
      if (loadSeqRef.current === mySeq) {
        job.setError(
          e instanceof Error
            ? `"${file.name}": Could not open PDF (${e.message}). Encrypted PDFs are not supported.`
            : `"${file.name}": Failed to load PDF.`
        );
      }
    } finally {
      if (loadSeqRef.current === mySeq) setInspecting(false);
    }
  };

  const handleSwapClick = (idx: number) => {
    if (swapPickIdx === null) {
      setSwapPickIdx(idx);
      setSwapStatus(`Selected position ${idx + 1} (Page ${cards[idx].origPageNum}). Click another page to swap.`);
      return;
    }
    if (swapPickIdx === idx) {
      setSwapPickIdx(null);
      setSwapStatus('');
      return;
    }
    const pageA = cards[swapPickIdx];
    const pageB = cards[idx];
    commitCards((prev) => swapArrayItems(prev, swapPickIdx, idx));
    setSwapPickIdx(null);
    setSwapStatus(
      `Swapped pos ${swapPickIdx + 1} (Page ${pageA.origPageNum}) ↔ pos ${idx + 1} (Page ${pageB.origPageNum})`
    );
  };

  const handleSwapPositions = () => {
    const a = parseInt(swapPosA, 10);
    const b = parseInt(swapPosB, 10);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < 1 || a > cards.length || b > cards.length) {
      setSwapStatus(`Enter valid positions between 1 and ${cards.length}.`);
      return;
    }
    if (a === b) {
      setSwapStatus('Choose two different positions to swap.');
      return;
    }
    commitCards((prev) => swapArrayItems(prev, a - 1, b - 1));
    setSwapPickIdx(null);
    setSwapStatus(`Swapped position ${a} ↔ position ${b}`);
  };

  const handleMove = (from: number, delta: -1 | 1) => {
    const to = from + delta;
    if (to < 0 || to >= cards.length) return;
    commitCards((prev) => moveArrayItem(prev, from, to));
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleRotate = (idx: number) => {
    commitCards((prev) =>
      prev.map((c, i) =>
        i === idx
          ? { ...c, rotateDeg: ((c.rotateDeg + 90) % 360) as ReorderCard['rotateDeg'] }
          : c
      )
    );
  };

  const handleDuplicate = (idx: number) => {
    commitCards((prev) => {
      const copy = [...prev];
      const item = copy[idx];
      copy.splice(idx + 1, 0, {
        ...item,
        id: `dup_${item.origPageNum}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      });
      return copy;
    });
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleRemove = (idx: number) => {
    if (cards.length <= 1) {
      setDeleteError('Keep at least 1 page in the PDF.');
      return;
    }
    const nextLen = cards.length - 1;
    commitCards((prev) => prev.filter((_, i) => i !== idx));
    clampSwapInputs(nextLen);
    setSwapPickIdx(null);
    setDeleteError('');
    setSwapStatus('');
  };

  const handleBulkDelete = () => {
    const result = removePositionsByRange(cards, deleteRangeText);
    if (result.error) {
      setDeleteError(result.error);
      return;
    }
    setDeleteError('');
    commitCards(() => result.nextList);
    clampSwapInputs(result.nextList.length);
    setSwapPickIdx(null);
    setDeleteRangeText('');
    setSwapStatus(
      `Removed ${result.removedCount} ${result.removedCount === 1 ? 'page' : 'pages'}. ${result.nextList.length} remaining.`
    );
  };

  const handleUndo = () => {
    if (history.length === 0 || job.processing) return;
    setBoard((prev) => undoReorderStep(prev));
    setDeleteError('');
    setSwapPickIdx(null);
    setSwapStatus('Undid last change.');
  };

  const handleReverseAll = () => {
    commitCards((prev) => [...prev].reverse());
    setSwapPickIdx(null);
    setSwapStatus('Reversed all page positions.');
  };

  const handleResetSettings = () => {
    const original = origCardsRef.current;
    if (original.length === 0) return;
    commitCards((prev) => {
      const unchanged =
        prev.length === original.length &&
        prev.every((c, i) => c.origPageNum === original[i].origPageNum && c.rotateDeg === 0);
      return unchanged ? prev : original.map((c) => ({ ...c, rotateDeg: 0 }));
    });
    setDeleteRangeText('');
    setDeleteError('');
    setSwapPickIdx(null);
    setSwapPosA('1');
    setSwapPosB(original.length > 1 ? '2' : '1');
    setSwapStatus('Restored original page order.');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    origCardsRef.current = [];
    setThumbUrlsToRevoke([]);
    setBoard({ items: [], past: [] });
    setSourceFile(null);
    setDeleteRangeText('');
    setDeleteError('');
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleExport = async () => {
    if (!sourceFile || cards.length === 0) return;
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${cards.length} ${cards.length === 1 ? 'page' : 'pages'}`,
      filename: `${base}_reordered.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: cards.length },
      execute: async ({ isCancelled, setStatus, setProgress }) => {
        setStatus('Copying PDF pages in new order...');
        const { PDFDocument, degrees } = await import('pdf-lib');
        const srcDoc = await PDFDocument.load(await sourceFile.arrayBuffer());
        if (isCancelled()) throw new Error('Processing cancelled.');
        const outDoc = await PDFDocument.create();

        for (let i = 0; i < cards.length; i++) {
          if (isCancelled()) throw new Error('Processing cancelled.');
          const item = cards[i];
          const [copiedPage] = await outDoc.copyPages(srcDoc, [item.origPageNum - 1]);
          if (item.rotateDeg !== 0) {
            const cur = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((cur + item.rotateDeg) % 360));
          }
          outDoc.addPage(copiedPage);
          setProgress(Math.round(((i + 1) / cards.length) * 90));
        }

        if (isCancelled()) throw new Error('Processing cancelled.');
        setStatus('Saving reordered PDF...');
        const saved = await outDoc.save();
        setProgress(100);
        return new Blob([new Uint8Array(saved)], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept="application/pdf,.pdf"
          title={inspecting ? 'Rendering PDF pages locally...' : 'Drop a PDF file to swap, drag, reverse, or delete pages'}
          formatsLabel="PDF"
          maxSizeLabel={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
          disabled={inspecting || job.processing}
          onFileSelected={handleFileSelected}
        />
      )}

      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && cards.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${cards.length} ${cards.length === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="application/pdf,.pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Minimal single-line action bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle">
            <div className="flex items-center gap-1.5">
              <ActionTooltip label="Undo">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Undo"
                  disabled={job.processing || history.length === 0}
                  onClick={handleUndo}
                  className="min-h-[40px] min-w-[40px]"
                >
                  <Undo2 className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Reverse order">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Reverse order"
                  disabled={job.processing || cards.length < 2}
                  onClick={handleReverseAll}
                  className="min-h-[40px] min-w-[40px]"
                >
                  <FlipHorizontal2 className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <Button
                type="button"
                size="sm"
                variant={showMoreTools ? 'secondary' : 'ghost'}
                aria-expanded={showMoreTools}
                onClick={() => setShowMoreTools((v) => !v)}
                className="min-h-[40px] text-xs"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Swap / Range</span>
              </Button>
            </div>

            <Button
              type="button"
              loading={job.processing}
              disabled={job.processing || inspecting}
              onClick={handleExport}
              className="min-h-[40px]"
            >
              {!job.processing && <Download className="w-4 h-4" />}
              {job.processing ? 'Saving…' : `Save PDF (${cards.length})`}
            </Button>
          </div>

          {swapStatus && (
            <p className="text-xs font-mono text-muted-foreground" role="status" aria-live="polite">
              {swapStatus}
            </p>
          )}

          {/* Collapsible advanced Swap & Bulk Delete panel (hidden by default) */}
          {showMoreTools && (
            <div className="py-3 border-b border-border-subtle space-y-3 animate-rb-fade-in">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <label htmlFor="swap-pos-a" className="text-[11px] font-mono text-muted-foreground block">
                    Pos A
                  </label>
                  <input
                    id="swap-pos-a"
                    type="number"
                    min={1}
                    max={cards.length}
                    value={swapPosA}
                    disabled={job.processing}
                    onChange={(e) => setSwapPosA(e.target.value)}
                    className="w-16 h-10 px-2.5 text-xs font-mono bg-card border border-border rounded-md tabular-nums"
                  />
                </div>
                <span className="h-10 inline-flex items-center text-muted-foreground">
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </span>
                <div className="space-y-1">
                  <label htmlFor="swap-pos-b" className="text-[11px] font-mono text-muted-foreground block">
                    Pos B
                  </label>
                  <input
                    id="swap-pos-b"
                    type="number"
                    min={1}
                    max={cards.length}
                    value={swapPosB}
                    disabled={job.processing}
                    onChange={(e) => setSwapPosB(e.target.value)}
                    className="w-16 h-10 px-2.5 text-xs font-mono bg-card border border-border rounded-md tabular-nums"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={job.processing || cards.length < 2}
                  onClick={handleSwapPositions}
                  className="min-h-[40px]"
                >
                  Swap
                </Button>

                <div className="flex-1 min-w-[180px] space-y-1 sm:pl-4">
                  <div className="flex items-center gap-1">
                    <label htmlFor="delete-pages-range" className="text-[11px] font-mono text-muted-foreground">
                      Delete positions
                    </label>
                    <HelpTooltip
                      label="How bulk delete works"
                      text="Enter positions such as 2, 5-7. At least 1 page must remain."
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      id="delete-pages-range"
                      type="text"
                      value={deleteRangeText}
                      disabled={job.processing || cards.length <= 1}
                      placeholder="e.g. 2, 4-6"
                      onChange={(e) => {
                        setDeleteRangeText(e.target.value);
                        if (deleteError) setDeleteError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleBulkDelete();
                        }
                      }}
                      className="flex-1 min-w-0 h-10 px-3 text-xs font-mono bg-card border border-border rounded-md"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={job.processing || cards.length <= 1 || !deleteRangeText.trim()}
                      onClick={handleBulkDelete}
                      className="min-h-[40px] text-destructive-ink border-destructive/30 hover:bg-destructive-soft"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
              {deleteError && (
                <p className="text-xs font-medium text-destructive-ink" role="alert">
                  {deleteError}
                </p>
              )}
            </div>
          )}

          {/* Clean page grid with floating hover/focus action dock */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 max-h-[560px] overflow-y-auto p-1">
            {cards.map((card, idx) => {
              const isSwapSource = swapPickIdx === idx;
              return (
                <div
                  key={card.id}
                  draggable={!job.processing}
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null && dragIdx !== idx) {
                      commitCards((prev) => moveArrayItem(prev, dragIdx, idx));
                      setSwapPickIdx(null);
                      setSwapStatus(`Moved page ${dragIdx + 1} to position ${idx + 1}`);
                    }
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={`group relative rounded-lg border overflow-hidden bg-surface-sunken transition-[border-color,opacity,box-shadow] duration-150 ${
                    isSwapSource
                      ? 'border-primary ring-2 ring-primary/35'
                      : dragIdx === idx
                        ? 'opacity-45 border-primary'
                        : 'border-border hover:border-border-strong'
                  }`}
                >
                  {/* Top-left position pill */}
                  <div className="absolute top-2 left-2 z-10 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-surface-elevated/92 border border-border-subtle text-[11px] font-mono font-semibold text-foreground shadow-[var(--shadow-bench)] tabular-nums">
                    <GripVertical className="w-3 h-3 text-muted-foreground cursor-grab" />
                    <span>{idx + 1}</span>
                  </div>

                  {/* Rotation pill if rotated */}
                  {card.rotateDeg !== 0 && (
                    <span className="absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded-[5px] bg-foreground/85 text-background text-[10px] font-mono tabular-nums">
                      {card.rotateDeg}°
                    </span>
                  )}

                  {/* Page preview fills frame cleanly */}
                  <div className="aspect-[3/4] w-full p-2 flex items-center justify-center">
                    {card.thumbUrl ? (
                      <img
                        src={card.thumbUrl}
                        alt={`Position ${idx + 1} (Original page ${card.origPageNum})`}
                        draggable={false}
                        style={{ transform: `rotate(${card.rotateDeg}deg)` }}
                        className="w-full h-full object-contain pointer-events-none transition-transform duration-200 rounded-[3px] bg-white shadow-[var(--shadow-bench)]"
                      />
                    ) : (
                      <span className="text-xs font-mono text-muted-foreground">Page {card.origPageNum}</span>
                    )}
                  </div>

                  {/* Sleek floating hover/focus action dock (always visible on selected/swap or coarse touch) */}
                  <div
                    className={`absolute inset-x-2 bottom-2 z-10 flex items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg bg-foreground/92 text-background shadow-[var(--shadow-floating)] transition-opacity duration-150 ${
                      isSwapSource
                        ? 'opacity-100'
                        : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                    }`}
                  >
                    <ActionTooltip label="Move left">
                      <button
                        type="button"
                        aria-label={`Move position ${idx + 1} earlier`}
                        disabled={job.processing || idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-background/15 disabled:opacity-35 transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                    <ActionTooltip label="Swap">
                      <button
                        type="button"
                        aria-pressed={isSwapSource}
                        aria-label={`Swap position ${idx + 1}`}
                        disabled={job.processing || cards.length < 2}
                        onClick={() => handleSwapClick(idx)}
                        className={`w-7 h-7 inline-flex items-center justify-center rounded-md transition-colors ${
                          isSwapSource ? 'bg-primary text-primary-foreground' : 'hover:bg-background/15'
                        }`}
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                    <ActionTooltip label="Move right">
                      <button
                        type="button"
                        aria-label={`Move position ${idx + 1} later`}
                        disabled={job.processing || idx === cards.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-background/15 disabled:opacity-35 transition-colors"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                    <ActionTooltip label="Rotate 90°">
                      <button
                        type="button"
                        aria-label={`Rotate position ${idx + 1} clockwise`}
                        disabled={job.processing}
                        onClick={() => handleRotate(idx)}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-background/15 transition-colors"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                    <ActionTooltip label="Duplicate">
                      <button
                        type="button"
                        aria-label={`Duplicate position ${idx + 1}`}
                        disabled={job.processing}
                        onClick={() => handleDuplicate(idx)}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-background/15 transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                    <ActionTooltip label="Delete">
                      <button
                        type="button"
                        aria-label={`Remove position ${idx + 1}`}
                        disabled={job.processing || cards.length <= 1}
                        onClick={() => handleRemove(idx)}
                        className="w-7 h-7 inline-flex items-center justify-center rounded-md hover:bg-destructive/80 disabled:opacity-35 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                  </div>
                </div>
              );
            })}
          </div>

          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Saving PDF…'}
              progress={job.progress}
              onCancel={() => job.cancel()}
            />
          )}
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.snapshot && job.isStale && (
        <StaleResultNotice message="Page order changed. Save again to generate an updated PDF." />
      )}

      {job.snapshot && !job.isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Reordered PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Reordered PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReorderPdfTool;
