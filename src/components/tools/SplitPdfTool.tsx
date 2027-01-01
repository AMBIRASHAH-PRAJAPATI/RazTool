import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FilePlus2,
  PackageCheck,
  RotateCcw,
  RotateCw,
  Scissors,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { SegmentedControl } from '@/components/ui/segmented';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { MAX_PDF_PAGES, renderPdfThumbnails, validatePdfFile } from '@/lib/pdfJsLoader';
import { formatPageListCompact, parsePageRanges } from '@/lib/pdfPageRanges';
import { buildZipBlob } from '@/lib/zipBuilder';
import { PdfOutputPreview } from './PdfPreviewBar';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';
import { VisualPageBoard, type BoardPageItem } from './VisualPageBoard';

interface SplitFileOutput {
  name: string;
  blob: Blob;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const SplitPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pages, setPages] = useState<BoardPageItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rangeDraft, setRangeDraft] = useState('');
  const [rangeError, setRangeError] = useState('');
  const [exportMode, setExportMode] = useState<'single' | 'split'>('single');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const [inspecting, setInspecting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [lastOutcome, setLastOutcome] = useState<'success' | 'cancelled' | 'error' | null>(null);

  const [singleBlob, setSingleBlob] = useState<Blob | null>(null);
  const [splitFiles, setSplitFiles] = useState<SplitFileOutput[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [completedKey, setCompletedKey] = useState('');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const loadSeqRef = useRef(0);
  const cancelledRef = useRef(false);
  const urlsRef = useRef<string[]>([]);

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
      cancelledRef.current = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
    };
  }, []);

  const selectedPages = useMemo(
    () => pages.filter((p) => selectedIds.has(p.id)),
    [pages, selectedIds]
  );

  const settingsKey = useMemo(() => {
    if (!sourceFile) return '';
    const sig = pages
      .map((p) => `${p.sourcePageNum}:${selectedIds.has(p.id) ? 1 : 0}:${p.rotation}`)
      .join('|');
    return `${sourceFile.name}:${sourceFile.size}:${exportMode}:${sig}`;
  }, [sourceFile, pages, selectedIds, exportMode]);

  const hasResult = Boolean(singleBlob || zipBlob);
  const isStale = Boolean(hasResult && completedKey && settingsKey && completedKey !== settingsKey);
  const hasFreshResult = hasResult && !isStale;
  const busy = processing || inspecting;

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (exportMode !== 'single') n += 1;
    if (pages.length > 0 && selectedIds.size !== pages.length) n += 1;
    return n;
  }, [exportMode, pages.length, selectedIds.size]);

  const clearOutputs = useCallback(() => {
    setSingleBlob(null);
    setSplitFiles([]);
    setZipBlob(null);
    setCompletedKey('');
    setLastOutcome(null);
  }, []);

  const syncDraftFromSelection = useCallback((nextSet: Set<string>, list: BoardPageItem[]) => {
    const nums = list.filter((p) => nextSet.has(p.id)).map((p) => p.sourcePageNum);
    setRangeDraft(formatPageListCompact(nums));
    setRangeError('');
  }, []);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      setError(msg);
      toast.error(msg, { id: 'split-error' });
      return;
    }

    const mySeq = ++loadSeqRef.current;
    setError('');
    setRangeError('');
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

      const loaded: BoardPageItem[] = thumbs.map((t) => ({
        id: `sp_${t.pageNum}_${Date.now()}`,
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

      clearOutputs();
      toast.dismiss('split-error');
      setPages(loaded);
      const allIds = new Set(loaded.map((p) => p.id));
      setSelectedIds(allIds);
      setSourceFile(file);
      setRangeDraft(formatPageListCompact(loaded.map((p) => p.sourcePageNum)));
      setAnnouncement(`Loaded ${plural(loaded.length, 'page')} from ${file.name}.`);
    } catch (e) {
      if (loadSeqRef.current === mySeq) {
        const msg =
          e instanceof Error
            ? `"${file.name}": Could not open PDF (${e.message}). Encrypted PDFs are not supported.`
            : `"${file.name}": Failed to load PDF.`;
        setError(msg);
        toast.error(msg, { id: 'split-error' });
      }
    } finally {
      if (loadSeqRef.current === mySeq) setInspecting(false);
    }
  };

  const handleToggleSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      syncDraftFromSelection(next, pages);
      return next;
    });
  };

  const handleRotate = (ids: string[]) => {
    const idSet = new Set(ids);
    setPages((prev) =>
      prev.map((p) =>
        idSet.has(p.id)
          ? { ...p, rotation: ((p.rotation + 90) % 360) as BoardPageItem['rotation'] }
          : p
      )
    );
    setAnnouncement(`Rotated ${plural(ids.length, 'page')} 90 degrees.`);
  };

  const handleRotateAll = () => {
    if (busy || pages.length === 0) return;
    setPages((prev) =>
      prev.map((p) => ({
        ...p,
        rotation: ((p.rotation + 90) % 360) as BoardPageItem['rotation'],
      }))
    );
    setAnnouncement('Rotated all pages 90 degrees.');
  };

  const handleApplyRange = (override?: string) => {
    const raw = (override ?? rangeDraft).trim();
    if (!raw) {
      setSelectedIds(new Set());
      setRangeDraft('');
      setRangeError('');
      setAnnouncement('Cleared page selection.');
      return;
    }
    const parsed = parsePageRanges(raw, pages.length);
    if (parsed.error) {
      setRangeError(parsed.error);
      return;
    }
    const chosen = new Set(parsed.pages);
    const nextIds = new Set(pages.filter((p) => chosen.has(p.sourcePageNum)).map((p) => p.id));
    setSelectedIds(nextIds);
    setRangeDraft(formatPageListCompact(parsed.pages));
    setRangeError('');
    setAnnouncement(`Selected ${plural(nextIds.size, 'page')}.`);
    toast.success(`Selected ${plural(nextIds.size, 'page')}`);
  };

  const handleSelectAll = () => {
    const allIds = new Set(pages.map((p) => p.id));
    setSelectedIds(allIds);
    syncDraftFromSelection(allIds, pages);
  };

  const handleClearSelection = () => {
    const empty = new Set<string>();
    setSelectedIds(empty);
    syncDraftFromSelection(empty, pages);
  };

  const handleResetSettings = () => {
    setExportMode('single');
    setRangeError('');
    setPages((prev) => prev.map((p) => ({ ...p, rotation: 0 })));
    handleSelectAll();
    toast.info('Reset options to defaults');
  };

  const handleReset = () => {
    cancelledRef.current = true;
    setProcessing(false);
    setError('');
    setRangeError('');
    toast.dismiss('split-error');
    clearOutputs();
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
    setPages([]);
    setSelectedIds(new Set());
    setSourceFile(null);
    setRangeDraft('');
  };

  const handleExport = async () => {
    if (!sourceFile) return;
    if (selectedPages.length === 0) {
      const msg = 'Select at least 1 page to export.';
      setError(msg);
      toast.error(msg, { id: 'split-error' });
      return;
    }

    cancelledRef.current = false;
    setProcessing(true);
    setProcessingStage('engine');
    setError('');
    setProgress(0);
    setStatusText('Loading PDF engine…');
    clearOutputs();

    try {
      const { PDFDocument, degrees } = await import('pdf-lib');
      const srcBytes = await sourceFile.arrayBuffer();
      const srcDoc = await PDFDocument.load(srcBytes);
      const base = stripExtension(sourceFile.name);
      setProcessingStage('process');

      if (exportMode === 'single') {
        setStatusText(`Extracting ${plural(selectedPages.length, 'page')}…`);
        const outDoc = await PDFDocument.create();
        const indices = selectedPages.map((p) => p.sourcePageNum - 1);
        const copied = await outDoc.copyPages(srcDoc, indices);

        copied.forEach((copiedPage, idx) => {
          const card = selectedPages[idx];
          if (card.rotation !== 0) {
            const existingAngle = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((existingAngle + card.rotation) % 360));
          }
          outDoc.addPage(copiedPage);
        });

        setProgress(85);
        setProcessingStage('verify');
        setStatusText('Saving PDF…');
        const saved = await outDoc.save();
        if (cancelledRef.current) return;
        setSingleBlob(new Blob([new Uint8Array(saved)], { type: 'application/pdf' }));
        setProgress(100);
        setCompletedKey(settingsKey);
        setLastOutcome('success');
        toast.success(`Exported ${plural(selectedPages.length, 'page')}`);
      } else {
        const outFiles: SplitFileOutput[] = [];
        for (let i = 0; i < selectedPages.length; i++) {
          if (cancelledRef.current) return;
          const card = selectedPages[i];
          setStatusText(`Splitting page ${card.sourcePageNum} (${i + 1} of ${selectedPages.length})…`);

          const singleDoc = await PDFDocument.create();
          const [copiedPage] = await singleDoc.copyPages(srcDoc, [card.sourcePageNum - 1]);
          if (card.rotation !== 0) {
            const existingAngle = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((existingAngle + card.rotation) % 360));
          }
          singleDoc.addPage(copiedPage);

          const saved = await singleDoc.save();
          outFiles.push({
            name: `${base}_page-${String(card.sourcePageNum).padStart(2, '0')}.pdf`,
            blob: new Blob([new Uint8Array(saved)], { type: 'application/pdf' }),
          });
          setProgress(Math.round(((i + 1) / selectedPages.length) * 90));
        }

        if (cancelledRef.current) return;
        setProcessingStage('verify');
        setStatusText('Packaging ZIP archive…');
        const archive = await buildZipBlob(outFiles);
        if (cancelledRef.current) return;
        setSplitFiles(outFiles);
        setZipBlob(archive);
        setProgress(100);
        setCompletedKey(settingsKey);
        setLastOutcome('success');
        toast.success(`Split into ${plural(outFiles.length, 'PDF')}`);
      }
    } catch (e) {
      if (!cancelledRef.current) {
        const msg = e instanceof Error ? e.message : 'PDF split failed.';
        setError(msg);
        setLastOutcome('error');
        toast.error(msg, { id: 'split-error' });
      }
    } finally {
      if (!cancelledRef.current) setProcessing(false);
    }
  };

  const baseName = sourceFile ? stripExtension(sourceFile.name) : 'document';
  const appliedCompact = formatPageListCompact(
    selectedPages.map((p) => p.sourcePageNum)
  );
  const rangeIsDirty = rangeDraft.trim() !== appliedCompact.trim();

  const handlePrimaryDownload = () => {
    if (!hasFreshResult) return;
    if (singleBlob) {
      downloadBlob(singleBlob, `${baseName}_edited.pdf`);
      toast.success('Download started');
    } else if (zipBlob) {
      downloadBlob(zipBlob, `${baseName}_split_pdfs.zip`);
      toast.success('ZIP download started');
    }
  };

  const customizeContent = (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Export mode</span>
          <SegmentedControl
            value={exportMode}
            onValueChange={setExportMode}
            ariaLabel="Export mode"
            size="sm"
            options={[
              { value: 'single', label: 'Single PDF' },
              { value: 'split', label: '1 per page (ZIP)' },
            ]}
          />
          <p className="text-[11px] text-muted-foreground">
            {exportMode === 'single'
              ? 'Combines checked pages into one PDF.'
              : 'Exports each checked page as its own PDF inside a ZIP.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="split-page-ranges" className="text-xs font-semibold text-foreground block">
            Select pages by range
          </label>
          <div className="flex items-center gap-1.5">
            <Input
              id="split-page-ranges"
              type="text"
              disabled={busy}
              value={rangeDraft}
              aria-invalid={Boolean(rangeError)}
              placeholder={`1-${pages.length}`}
              onChange={(e) => {
                setRangeDraft(e.target.value);
                if (rangeError) setRangeError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyRange();
                }
              }}
              className="font-mono text-xs flex-1 min-w-0"
            />
            <ActionTooltip label="Apply page range">
              <Button
                type="button"
                size="icon"
                variant={rangeIsDirty ? 'default' : 'outline'}
                aria-label="Apply page range"
                disabled={busy || !rangeIsDirty}
                onClick={() => handleApplyRange()}
              >
                <Check className="size-4" />
              </Button>
            </ActionTooltip>
            {rangeDraft.trim() && (
              <ActionTooltip label="Clear selection">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label="Clear selection"
                  disabled={busy}
                  onClick={() => handleApplyRange('')}
                >
                  <X className="size-4" />
                </Button>
              </ActionTooltip>
            )}
          </div>
          {rangeError && (
            <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive-ink">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>{rangeError}</span>
            </p>
          )}
        </div>
      </div>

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
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={processing || undefined}
            aria-hidden={processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {selectedPages.length} of {pages.length} selected · {exportMode === 'single' ? 'Single PDF' : 'ZIP'}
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
                  <ActionTooltip label="Rotate all pages 90°">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Rotate all pages 90 degrees"
                      disabled={busy}
                      onClick={handleRotateAll}
                    >
                      <RotateCw className="size-4" />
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
                  controlsId="split-customize-panel"
                  modifiedCount={modifiedCustomCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handlePrimaryDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    {singleBlob ? 'Download PDF' : 'Download ZIP'}
                  </Button>
                ) : (
                  <Button
                    ref={exportBtnRef}
                    type="button"
                    loading={processing}
                    disabled={busy || selectedPages.length === 0}
                    onClick={handleExport}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!processing && <Scissors className="size-4" />}
                    {exportMode === 'single'
                      ? `Extract ${plural(selectedPages.length, 'page')}`
                      : `Split ${plural(selectedPages.length, 'page')}`}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="split-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-3">
              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

              {isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Selection or rotation changed. Export again to refresh the download.
                </p>
              )}

              <VisualPageBoard
                pages={pages}
                selectedIds={selectedIds}
                busy={busy}
                showAddTile={false}
                selectionMode="include"
                allowReorder={false}
                boardKey="split-pdf-board"
                announcement={announcement}
                onToggleSelect={handleToggleSelect}
                onSelectAll={handleSelectAll}
                onClearSelection={handleClearSelection}
                onRotate={handleRotate}
              />
            </div>

            {hasFreshResult && singleBlob && (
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
                        {baseName}_edited.pdf · {plural(selectedPages.length, 'page')} · {formatBytes(singleBlob.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download PDF"
                      onClick={handlePrimaryDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <PdfOutputPreview blob={singleBlob} label="Split PDF preview" />
              </div>
            )}

            {hasFreshResult && zipBlob && splitFiles.length > 0 && (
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
                      <p className="text-sm font-semibold text-foreground">
                        {plural(splitFiles.length, 'split PDF')} ready
                      </p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                        {baseName}_split_pdfs.zip · {formatBytes(zipBlob.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download all as ZIP">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download all as ZIP"
                      onClick={handlePrimaryDownload}
                      className="shrink-0"
                    >
                      <PackageCheck className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <ul className="divide-y divide-border-subtle max-h-[260px] overflow-y-auto">
                  {splitFiles.map((f) => (
                    <li key={f.name} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-medium text-foreground" title={f.name}>
                          {f.name}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {formatBytes(f.blob.size)}
                        </p>
                      </div>
                      <ActionTooltip label={`Download ${f.name}`}>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Download ${f.name}`}
                          onClick={() => downloadBlob(f.blob, f.name)}
                        >
                          <Download className="size-4" />
                        </Button>
                      </ActionTooltip>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={processing}
            title={statusText || 'Splitting PDF…'}
            progress={progress}
            stage={processingStage}
            detail={`Processing ${plural(selectedPages.length, 'page')} in your browser`}
            onCancel={() => {
              cancelledRef.current = true;
              setProcessing(false);
              setLastOutcome('cancelled');
              toast.info('Split cancelled');
            }}
            returnFocusRef={exportBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize split"
          description="Choose export mode or select pages by range."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default SplitPdfTool;
