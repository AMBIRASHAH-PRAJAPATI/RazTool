import React, { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  FileText,
  Files,
  GripVertical,
  Plus,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  commitReorderStep,
  formatPageListCompact,
  moveArrayItem,
  resolveOptionalPageRange,
  undoReorderStep,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { useDragReorder } from '@/lib/useDragReorder';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface PdfItem {
  id: string;
  file: File;
  pageCount: number;
  pageRange: string;
  thumbUrl?: string;
}

const MergePdfTool = () => {
  const [board, setBoard] = useState<ReorderHistoryState<PdfItem>>({ items: [], past: [] });
  const pdfs = board.items;
  const history = board.past;

  const [loadingCount, setLoadingCount] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const thumbUrlsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);
  const job = useToolJob<{ pageCount: number; totalInputBytes: number }>();
  const { syncSettingsKey } = job;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      thumbUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      thumbUrlsRef.current = [];
    };
  }, []);

  const settingsKey = pdfs
    .map((p) => `${p.id}:${p.file.size}:${p.pageCount}:${p.pageRange.trim()}`)
    .join('|');

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const commitPdfs = (updater: (prev: PdfItem[]) => PdfItem[]) => {
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const busy = job.processing || loadingCount;

  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(busy, (from, to) => {
    job.setError('');
    commitPdfs((prev) => moveArrayItem(prev, from, to));
  });

  const handleAddFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    job.setError('');

    const incoming = Array.from(files);
    const currentTotal = pdfs.reduce((acc, p) => acc + p.file.size, 0);
    const nextTotal = currentTotal + incoming.reduce((acc, f) => acc + f.size, 0);
    if (nextTotal > MAX_MEDIA_FILE_BYTES) {
      job.setError('Total combined PDF size exceeds the 250 MB browser safety limit.');
      return;
    }

    for (const file of incoming) {
      const err = validatePdfFile(file);
      if (err) {
        job.setError(`"${file.name}": ${err}`);
        return;
      }
    }

    setLoadingCount(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const loaded: PdfItem[] = [];
      for (const file of incoming) {
        try {
          const buf = await file.arrayBuffer();
          const doc = await PDFDocument.load(buf);
          loaded.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
            file,
            pageCount: doc.getPageCount(),
            pageRange: '',
          });
        } catch {
          job.setError(
            `"${file.name}": Could not read PDF. Encrypted or password-protected PDFs cannot be merged locally.`
          );
          return;
        }
      }

      commitPdfs((prev) => [...prev, ...loaded]);

      // Lazy-render Page 1 thumbnails in background without blocking the workspace.
      for (const item of loaded) {
        try {
          const preview = await renderSinglePdfPagePreview(item.file, 1, 160);
          if (!mountedRef.current) {
            if (preview.thumbUrl) URL.revokeObjectURL(preview.thumbUrl);
            break;
          }
          if (preview.thumbUrl) {
            thumbUrlsRef.current.push(preview.thumbUrl);
            setBoard((prev) => ({
              items: prev.items.map((p) =>
                p.id === item.id ? { ...p, thumbUrl: preview.thumbUrl } : p
              ),
              past: prev.past.map((snap) =>
                snap.map((p) => (p.id === item.id ? { ...p, thumbUrl: preview.thumbUrl } : p))
              ),
            }));
          }
        } catch {
          // Fallback to FileText icon if thumbnail rendering fails.
        }
      }
    } finally {
      if (mountedRef.current) setLoadingCount(false);
    }
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pdfs.length) return;
    commitPdfs((prev) => moveArrayItem(prev, index, target));
  };

  const removeItem = (id: string) => {
    commitPdfs((prev) => prev.filter((x) => x.id !== id));
  };

  const updateItemRange = (id: string, nextRange: string) => {
    setBoard((prev) => ({
      ...prev,
      items: prev.items.map((p) => (p.id === id ? { ...p, pageRange: nextRange } : p)),
    }));
  };

  const handleUndo = () => {
    if (history.length === 0 || busy) return;
    job.setError('');
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleReverseOrder = () => {
    if (pdfs.length < 2 || busy) return;
    commitPdfs((prev) => [...prev].reverse());
  };

  const resolvedRows = useMemo(
    () => pdfs.map((item) => ({ item, resolved: resolveOptionalPageRange(item.pageRange, item.pageCount) })),
    [pdfs]
  );

  const hasRangeError = resolvedRows.some((r) => Boolean(r.resolved.error));
  const totalSelectedPages = resolvedRows.reduce(
    (acc, r) => acc + (r.resolved.error ? 0 : r.resolved.pages.length),
    0
  );
  const totalSourcePages = pdfs.reduce((acc, p) => acc + p.pageCount, 0);
  const totalInputBytes = pdfs.reduce((acc, p) => acc + p.file.size, 0);

  const handleMerge = async () => {
    if (pdfs.length < 2) {
      job.setError('Add at least 2 PDF files to merge.');
      return;
    }
    if (hasRangeError || totalSelectedPages === 0) {
      job.setError('Fix the highlighted page range before merging.');
      return;
    }

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${totalSelectedPages} ${totalSelectedPages === 1 ? 'page' : 'pages'}`,
      filename: `razwebtools_merged_${pdfs.length}files_${totalSelectedPages}p.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: totalSelectedPages, totalInputBytes },
      execute: async ({ setStatus, setProgress }) => {
        const { PDFDocument } = await import('pdf-lib');
        const merged = await PDFDocument.create();

        for (let i = 0; i < resolvedRows.length; i++) {
          const { item, resolved } = resolvedRows[i];
          setStatus(`Copying pages from ${item.file.name} (${i + 1}/${resolvedRows.length})...`);
          const bytes = await item.file.arrayBuffer();
          const srcDoc = await PDFDocument.load(bytes);
          const zeroIndexed = resolved.pages.map((p) => p - 1);
          const copied = await merged.copyPages(srcDoc, zeroIndexed);
          copied.forEach((page) => merged.addPage(page));
          setProgress(Math.round(((i + 1) / resolvedRows.length) * 100));
        }

        setStatus('Saving merged PDF...');
        const savedBytes = await merged.save();
        return new Blob([new Uint8Array(savedBytes)], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    thumbUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    thumbUrlsRef.current = [];
    setBoard({ items: [], past: [] });
  };

  return (
    <div className="space-y-5">
      <div
        role="button"
        tabIndex={busy ? -1 : 0}
        aria-disabled={busy}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!busy && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          if (!busy) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          busy ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center mb-2">
          <Plus className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-foreground">
          {loadingCount
            ? 'Inspecting PDF pages...'
            : pdfs.length === 0
              ? 'Add 2 or more PDF files to combine'
              : 'Add more PDF files'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple PDFs · Preserves vector text, fonts, and links locally
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="application/pdf,.pdf"
          disabled={busy}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </div>

      {pdfs.length === 0 && job.error && (
        <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />
      )}

      {pdfs.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-4 sm:p-5 space-y-4">
          {/* Header Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-foreground font-mono">
                Merge order ({pdfs.length} {pdfs.length === 1 ? 'file' : 'files'})
              </span>
              <HelpTooltip
                label="Reordering and page ranges"
                text="Drag rows to reorder PDFs. Leave Pages blank to include the whole PDF, or enter a subset like 1-3, 5."
              />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <ActionTooltip label="Undo last change">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Undo last change"
                  disabled={busy || history.length === 0}
                  onClick={handleUndo}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <Undo2 className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Reverse PDF order">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="Reverse PDF order"
                  disabled={busy || pdfs.length < 2}
                  onClick={handleReverseOrder}
                  className="min-h-[44px] min-w-[44px]"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label="Clear all PDFs">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Clear all PDFs"
                  disabled={busy}
                  onClick={handleReset}
                  className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
              </ActionTooltip>
            </div>
          </div>

          {/* Draggable PDF Rows with Page 1 Thumbnail & Page Range Filter */}
          <ul className="space-y-3 pt-1 pr-2">
            {resolvedRows.map(({ item, resolved }, idx) => {
              const isDragSource = dragIdx === idx;
              const isDragTarget = dragOverIdx === idx && dragIdx !== idx;

              return (
                <li
                  key={item.id}
                  {...getItemDragProps(idx)}
                  className={`relative rounded-md border px-3 py-3 space-y-2 bg-background transition-all ${
                    resolved.error
                      ? 'border-destructive/60'
                      : isDragTarget
                        ? 'border-primary ring-2 ring-primary/40'
                        : 'border-border'
                  } ${isDragSource ? 'opacity-50' : ''}`}
                >
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove ${item.file.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeItem(item.id);
                    }}
                    className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground border-2 border-card shadow flex items-center justify-center cursor-pointer hover:brightness-95 disabled:opacity-40 z-10 after:absolute after:-inset-2.5 after:content-['']"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 flex items-center gap-2.5">
                      <GripVertical
                        className="w-4 h-4 text-muted-foreground cursor-grab shrink-0"
                        aria-hidden="true"
                      />
                      <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                        {idx + 1}
                      </span>

                      <div className="w-10 h-13 rounded border border-border bg-white overflow-hidden flex items-center justify-center shrink-0">
                        {item.thumbUrl ? (
                          <img
                            src={item.thumbUrl}
                            alt={`${item.file.name} page 1`}
                            draggable={false}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        ) : (
                          <FileText className="w-4 h-4 text-muted-foreground" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs font-mono font-medium text-foreground truncate" title={item.file.name}>
                          {item.file.name}
                        </p>
                        <p className="text-[11px] font-mono text-muted-foreground">
                          {item.pageCount} {item.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                          {formatBytes(item.file.size)}
                          {item.pageRange.trim() && !resolved.error
                            ? ` · Selected: ${resolved.pages.length === 1 ? 'page' : 'pages'} ${formatPageListCompact(resolved.pages)}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 w-full sm:w-auto justify-between sm:justify-end">
                      <div className="flex items-start gap-1.5 min-w-0">
                        <label
                          htmlFor={`merge-range-${item.id}`}
                          className="h-10 inline-flex items-center text-[11px] font-mono text-muted-foreground shrink-0"
                        >
                          Pages
                        </label>
                        <div className="flex flex-col gap-1">
                          <input
                            id={`merge-range-${item.id}`}
                            type="text"
                            value={item.pageRange}
                            disabled={busy || item.pageCount <= 1}
                            placeholder={item.pageCount <= 1 ? 'Page 1' : `All (1-${item.pageCount})`}
                            aria-label={`Pages to include from ${item.file.name}`}
                            aria-invalid={Boolean(resolved.error)}
                            onChange={(e) => updateItemRange(item.id, e.target.value)}
                            className={`h-10 w-36 sm:w-40 px-2.5 text-xs font-mono bg-card border rounded-md focus-visible:outline-none focus-visible:ring-2 ${
                              resolved.error
                                ? 'border-destructive focus-visible:ring-destructive/40'
                                : 'border-border focus-visible:ring-ring'
                            }`}
                          />
                          {resolved.error && (
                            <p className="text-[11px] font-medium text-destructive max-w-[14rem]" role="alert">
                              {resolved.error}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <ActionTooltip label="Move up">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Move ${item.file.name} up`}
                            disabled={busy || idx === 0}
                            onClick={() => moveItem(idx, -1)}
                            className="min-h-[44px] min-w-[44px]"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </Button>
                        </ActionTooltip>
                        <ActionTooltip label="Move down">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Move ${item.file.name} down`}
                            disabled={busy || idx === pdfs.length - 1}
                            onClick={() => moveItem(idx, 1)}
                            className="min-h-[44px] min-w-[44px]"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </Button>
                        </ActionTooltip>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Unboxed Inline Summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              <strong className="text-foreground">{pdfs.length}</strong> PDFs (
              {formatBytes(totalInputBytes)})
            </span>
            <span>
              Output pages:{' '}
              <strong className="text-foreground">
                {totalSelectedPages} of {totalSourcePages}
              </strong>
            </span>
            <span>Lossless page copy</span>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              onClick={handleMerge}
              disabled={busy || pdfs.length < 2 || hasRangeError || totalSelectedPages === 0}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Files className="w-4 h-4 mr-1.5" />
              {job.processing
                ? 'Merging PDFs...'
                : `Merge ${pdfs.length} PDFs (${totalSelectedPages}p)`}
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

      {pdfs.length > 0 && job.snapshot && job.isStale && (
        <StaleResultNotice message="PDF list, order, or page range changed. Merge again to update." />
      )}

      {pdfs.length > 0 && job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Merged PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Merged PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MergePdfTool;
