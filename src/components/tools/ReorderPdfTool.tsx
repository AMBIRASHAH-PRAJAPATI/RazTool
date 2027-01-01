import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
} from 'lucide-react';
import { triggerDownload } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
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
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';
import { VisualPageBoard, type BoardPageItem } from './VisualPageBoard';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const ReorderPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [board, setBoard] = useState<ReorderHistoryState<BoardPageItem>>({ items: [], past: [] });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const [swapPosA, setSwapPosA] = useState(1);
  const [swapPosB, setSwapPosB] = useState(2);
  const [deleteRangeText, setDeleteRangeText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const loadSeqRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const origPagesRef = useRef<BoardPageItem[]>([]);

  const pages = board.items;
  const history = board.past;
  const job = useToolJob<{ pageCount: number }>();
  const { syncSettingsKey } = job;

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
    };
  }, []);

  const commitPages = useCallback((updater: (prev: BoardPageItem[]) => BoardPageItem[]) => {
    setBoard((prev) => commitReorderStep(prev, updater));
  }, []);

  const clampSwapInputs = (nextCount: number) => {
    const safeMax = Math.max(1, nextCount);
    setSwapPosA((cur) => Math.min(safeMax, Math.max(1, cur)));
    setSwapPosB((cur) => Math.min(safeMax, Math.max(1, cur)));
  };

  const orderKey = useMemo(
    () => pages.map((p) => `${p.sourcePageNum}:${p.rotation}`).join(','),
    [pages]
  );
  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${orderKey}` : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const busy = job.processing || inspecting;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleFileSelected = useCallback(
    async (file: File) => {
      const err = validatePdfFile(file);
      if (err) {
        const msg = `"${file.name}": ${err}`;
        job.setError(msg);
        toast.error(msg, { id: 'reorder-error' });
        return;
      }

      const mySeq = ++loadSeqRef.current;
      job.setError('');
      setDeleteError('');
      setSelectedIds(new Set());
      setInspecting(true);

      try {
        const thumbs = await renderPdfThumbnails(
          file,
          260,
          () => loadSeqRef.current !== mySeq
        );
        if (loadSeqRef.current !== mySeq) {
          thumbs.forEach((t) => {
            if (t.thumbUrl) URL.revokeObjectURL(t.thumbUrl);
          });
          return;
        }

        const nextPages: BoardPageItem[] = thumbs.map((t) => ({
          id: makeId(`p${t.pageNum}`),
          sourceId: 'src',
          sourceFile: file,
          sourceName: file.name,
          sourcePageNum: t.pageNum,
          rotation: 0,
          thumbUrl: t.thumbUrl,
          thumbLoading: false,
        }));

        urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        urlsRef.current = thumbs.map((t) => t.thumbUrl).filter(Boolean);
        origPagesRef.current = nextPages;

        job.clearResult();
        toast.dismiss('reorder-error');
        setSourceFile(file);
        setBoard({ items: nextPages, past: [] });
        setDeleteRangeText('');
        setDeleteError('');
        setSwapPosA(1);
        setSwapPosB(nextPages.length > 1 ? 2 : 1);
        setAnnouncement(`Loaded ${plural(nextPages.length, 'page')} from ${file.name}.`);
      } catch (e) {
        if (loadSeqRef.current === mySeq) {
          const msg =
            e instanceof Error
              ? `"${file.name}": Could not open PDF (${e.message}). Encrypted PDFs are not supported.`
              : `"${file.name}": Failed to load PDF.`;
          job.setError(msg);
          toast.error(msg, { id: 'reorder-error' });
        }
      } finally {
        if (loadSeqRef.current === mySeq) setInspecting(false);
      }
    },
    [job]
  );

  const handleReorder = useCallback(
    (fromId: string, toId: string) => {
      commitPages((prev) => {
        const fromIdx = prev.findIndex((p) => p.id === fromId);
        const toIdx = prev.findIndex((p) => p.id === toId);
        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
        setAnnouncement(`Moved page ${fromIdx + 1} to position ${toIdx + 1}.`);
        return moveArrayItem(prev, fromIdx, toIdx);
      });
    },
    [commitPages]
  );

  const handleMoveRelative = useCallback(
    (id: string, delta: -1 | 1) => {
      commitPages((prev) => {
        const idx = prev.findIndex((p) => p.id === id);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= prev.length) return prev;
        setAnnouncement(`Moved page ${idx + 1} to position ${target + 1}.`);
        return moveArrayItem(prev, idx, target);
      });
    },
    [commitPages]
  );

  const handleRotate = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      commitPages((prev) =>
        prev.map((p) =>
          idSet.has(p.id)
            ? { ...p, rotation: ((p.rotation + 90) % 360) as BoardPageItem['rotation'] }
            : p
        )
      );
      setAnnouncement(`Rotated ${plural(ids.length, 'page')} 90 degrees.`);
    },
    [commitPages]
  );

  const handleDuplicate = useCallback(
    (id: string) => {
      commitPages((prev) => {
        const idx = prev.findIndex((p) => p.id === id);
        if (idx < 0) return prev;
        const copy: BoardPageItem = { ...prev[idx], id: makeId('dup') };
        const next = [...prev];
        next.splice(idx + 1, 0, copy);
        setAnnouncement(`Duplicated page ${idx + 1}.`);
        return next;
      });
    },
    [commitPages]
  );

  const handleDelete = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      if (pages.length - ids.length < 1) {
        toast.error('Keep at least 1 page in the PDF.', { id: 'reorder-error' });
        return;
      }
      commitPages((prev) => prev.filter((p) => !idSet.has(p.id)));
      clampSwapInputs(pages.length - ids.length);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setDeleteError('');
      setAnnouncement(`Removed ${plural(ids.length, 'page')}.`);
      toast.info(`Removed ${plural(ids.length, 'page')}`, {
        actionLabel: 'Undo',
        onAction: () => {
          setBoard((prev) => undoReorderStep(prev));
          setAnnouncement('Restored removed pages.');
        },
      });
    },
    [commitPages, pages.length]
  );

  const handleSwapPositions = () => {
    if (swapPosA < 1 || swapPosB < 1 || swapPosA > pages.length || swapPosB > pages.length) {
      setDeleteError(`Enter valid positions between 1 and ${pages.length}.`);
      return;
    }
    if (swapPosA === swapPosB) {
      setDeleteError('Choose two different positions to swap.');
      return;
    }
    setDeleteError('');
    commitPages((prev) => swapArrayItems(prev, swapPosA - 1, swapPosB - 1));
    setAnnouncement(`Swapped position ${swapPosA} and position ${swapPosB}.`);
    toast.success(`Swapped positions ${swapPosA} and ${swapPosB}`);
  };

  const handleBulkDelete = () => {
    const result = removePositionsByRange(pages, deleteRangeText);
    if (result.error) {
      setDeleteError(result.error);
      return;
    }
    setDeleteError('');
    commitPages(() => result.nextList);
    clampSwapInputs(result.nextList.length);
    setSelectedIds(new Set());
    setDeleteRangeText('');
    setAnnouncement(`Removed ${plural(result.removedCount, 'page')}.`);
    toast.info(`Removed ${plural(result.removedCount, 'page')}`, {
      actionLabel: 'Undo',
      onAction: () => setBoard((prev) => undoReorderStep(prev)),
    });
  };

  const handleUndo = () => {
    if (history.length === 0 || busy) return;
    setBoard((prev) => undoReorderStep(prev));
    setSelectedIds(new Set());
    setDeleteError('');
    setAnnouncement('Undid last change.');
  };

  const handleReverseAll = () => {
    if (busy || pages.length < 2) return;
    commitPages((prev) => [...prev].reverse());
    setAnnouncement('Reversed all page positions.');
  };

  const handleRestoreOriginal = () => {
    const original = origPagesRef.current;
    if (original.length === 0) return;
    commitPages(() => original.map((p) => ({ ...p, rotation: 0 })));
    setSelectedIds(new Set());
    setDeleteRangeText('');
    setDeleteError('');
    setSwapPosA(1);
    setSwapPosB(original.length > 1 ? 2 : 1);
    setAnnouncement('Restored original page order.');
    toast.info('Restored original page order');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    toast.dismiss('reorder-error');
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
    origPagesRef.current = [];
    setBoard({ items: [], past: [] });
    setSelectedIds(new Set());
    setSourceFile(null);
    setDeleteRangeText('');
    setDeleteError('');
  };

  const handleExport = async () => {
    if (!sourceFile || pages.length === 0) return;
    const base = stripExtension(sourceFile.name);
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${plural(pages.length, 'page')}`,
      filename: `${base}_reordered.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: pages.length },
      execute: async ({ isCancelled, setStatus, setProgress }) => {
        setStatus('Loading PDF engine…');
        const { PDFDocument, degrees } = await import('pdf-lib');
        if (isCancelled()) return new Blob();

        setProcessingStage('process');
        const srcDoc = await PDFDocument.load(await sourceFile.arrayBuffer());
        if (isCancelled()) return new Blob();
        const outDoc = await PDFDocument.create();

        for (let i = 0; i < pages.length; i++) {
          if (isCancelled()) return new Blob();
          const item = pages[i];
          setStatus(`Copying page ${i + 1} of ${pages.length}…`);
          const [copiedPage] = await outDoc.copyPages(srcDoc, [item.sourcePageNum - 1]);
          if (item.rotation !== 0) {
            const cur = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((cur + item.rotation) % 360));
          }
          outDoc.addPage(copiedPage);
          setProgress(Math.round(((i + 1) / pages.length) * 92));
        }

        if (isCancelled()) return new Blob();
        setProcessingStage('verify');
        setStatus('Saving and checking PDF…');
        const saved = await outDoc.save();
        setProgress(100);
        return new Blob([new Uint8Array(saved)], { type: 'application/pdf' });
      },
    });

    if (snap) {
      toast.success(`Reordered PDF ready (${plural(pages.length, 'page')})`);
    }
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const lastOutcome: 'success' | 'cancelled' | 'error' | null =
    job.snapshot && !job.isStale
      ? 'success'
      : job.error === 'Processing cancelled.'
        ? 'cancelled'
        : job.error
          ? 'error'
          : null;

  const customizeContent = (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">Swap two positions</p>
          <div className="flex flex-wrap items-center gap-2">
            <NumberField
              value={swapPosA}
              min={1}
              max={Math.max(1, pages.length)}
              ariaLabel="First page position"
              disabled={busy || pages.length < 2}
              onValueChange={setSwapPosA}
            />
            <ArrowLeftRight className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <NumberField
              value={swapPosB}
              min={1}
              max={Math.max(1, pages.length)}
              ariaLabel="Second page position"
              disabled={busy || pages.length < 2}
              onValueChange={setSwapPosB}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || pages.length < 2}
              onClick={handleSwapPositions}
            >
              Swap
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor="delete-pages-range" className="text-xs font-semibold text-foreground">
              Delete positions
            </label>
            <HelpTooltip
              label="How bulk delete works"
              text="Enter positions such as 2, 5-7. At least 1 page must remain."
            />
          </div>
          <div className="flex gap-2">
            <Input
              id="delete-pages-range"
              type="text"
              value={deleteRangeText}
              disabled={busy || pages.length <= 1}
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
              className="flex-1 min-w-0 font-mono text-xs"
            />
            <Button
              type="button"
              variant="outline"
              disabled={busy || pages.length <= 1 || !deleteRangeText.trim()}
              onClick={handleBulkDelete}
              className="text-destructive-ink hover:bg-destructive-soft"
            >
              <Trash2 className="size-4" />
              Delete
            </Button>
          </div>
        </div>
      </div>

      {deleteError && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive-ink" role="alert">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>{deleteError}</span>
        </p>
      )}

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleRestoreOriginal}>
          Restore original order
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <input
        ref={replaceInputRef}
        type="file"
        accept="application/pdf,.pdf"
        disabled={busy}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile ? (
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept="application/pdf,.pdf"
            title={inspecting ? 'Rendering PDF pages…' : 'Drop a PDF file here or click to browse'}
            formatsHint="PDF"
            limitHint={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
            disabled={busy}
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {plural(pages.length, 'page')}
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
                      disabled={busy}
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
                      disabled={busy || history.length === 0}
                      onClick={handleUndo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reverse order">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reverse order"
                      disabled={busy || pages.length < 2}
                      onClick={handleReverseAll}
                    >
                      <ArrowUpDown className="size-4" />
                    </Button>
                  </ActionTooltip>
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
                  onToggle={() => setCustomizeOpen((o) => !o)}
                  controlsId="reorder-customize-panel"
                  label="Swap & range"
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[140px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    ref={saveBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy || pages.length === 0}
                    onClick={handleExport}
                    className="w-full sm:w-auto sm:min-w-[140px]"
                  >
                    {!job.processing && <Save className="size-4" />}
                    {`Save ${plural(pages.length, 'page')}`}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="reorder-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-3">
              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

              {job.snapshot && job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Page order changed. Save again to refresh the download.
                </p>
              )}

              <VisualPageBoard
                pages={pages}
                selectedIds={selectedIds}
                busy={busy}
                showAddTile={false}
                boardKey="reorder-pdf-board"
                announcement={announcement}
                onToggleSelect={(id, checked) =>
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (checked) next.add(id);
                    else next.delete(id);
                    return next;
                  })
                }
                onSelectAll={() => setSelectedIds(new Set(pages.map((p) => p.id)))}
                onClearSelection={() => setSelectedIds(new Set())}
                onReorder={handleReorder}
                onMoveRelative={handleMoveRelative}
                onRotate={handleRotate}
                onDuplicate={handleDuplicate}
                onDelete={handleDelete}
              />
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
                        {job.snapshot.filename} · {plural(job.snapshot.meta?.pageCount ?? pages.length, 'page')} ·{' '}
                        {formatBytes(job.snapshot.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <PdfOutputPreview blob={job.snapshot.blob} label="Reordered PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Saving PDF…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Rebuilding ${plural(pages.length, 'page')} in your browser`}
            onCancel={() => {
              job.cancel();
              toast.info('Save cancelled');
            }}
            returnFocusRef={saveBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Swap & delete range"
          description="Swap two positions or delete a range of pages."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default ReorderPdfTool;
