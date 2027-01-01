import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  Layers,
  RotateCcw,
} from 'lucide-react';
import { triggerDownload } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { Spinner } from '@/components/ui/spinner';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import {
  loadPdfJs,
  MAX_PDF_PAGES,
  renderSinglePdfPagePreview,
  validatePdfFile,
} from '@/lib/pdfJsLoader';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview, PdfPageScopeSelector } from './PdfPreviewBar';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';

type FlattenMode = 'form' | 'visual';

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const FlattenPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const [fieldCount, setFieldCount] = useState(0);
  const [mode, setMode] = useState<FlattenMode>('form');
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const previewThumb = useObjectUrl();
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const flattenBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const job = useToolJob<{ mode: FlattenMode }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${mode}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    const defaultMode: FlattenMode = fieldCount > 0 ? 'form' : 'visual';
    if (mode !== defaultMode) n += 1;
    if (pageScope.mode !== 'all') n += 1;
    return n;
  }, [fieldCount, mode, pageScope.mode]);

  const busy = job.processing || inspecting;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      job.setError(msg);
      toast.error(msg, { id: 'flatten-error' });
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const [doc, info] = await Promise.all([
        PDFDocument.load(await file.arrayBuffer()),
        renderSinglePdfPagePreview(file, 1, 560),
      ]);
      const fields = doc.getForm().getFields();
      job.clearResult();
      toast.dismiss('flatten-error');
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setFieldCount(fields.length);
      setMode(fields.length > 0 ? 'form' : 'visual');
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      const msg = `"${file.name}" could not be inspected. Encrypted or corrupted PDFs must be unlocked first.`;
      job.setError(msg);
      toast.error(msg, { id: 'flatten-error' });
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

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };
  const currentIncluded = resolvedScope.pages.includes(currentPage);

  const handleFlatten = async () => {
    if (!sourceFile) return;
    const parsed = resolvePdfPageScope(pageScope, pageCount);
    if (parsed.error) {
      job.setError(parsed.error);
      setCustomizeOpen(true);
      toast.error(parsed.error, { id: 'flatten-error' });
      return;
    }
    const targetSet = new Set(parsed.pages);
    const base = stripExtension(sourceFile.name);
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel:
        mode === 'form'
          ? `PDF · Form Fields Flattened (${parsed.pages.length}/${pageCount}p)`
          : `PDF · Visually Flattened (${parsed.pages.length}/${pageCount}p)`,
      filename: `${base}_flattened.pdf`,
      verifyKind: 'pdf',
      meta: { mode },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        const bytes = await sourceFile.arrayBuffer();
        if (mode === 'form') {
          setStatus('Flattening interactive form fields…');
          setProgress(35);
          setProcessingStage('process');
          const { PDFDocument } = await import('pdf-lib');
          if (parsed.pages.length === pageCount) {
            const doc = await PDFDocument.load(bytes);
            doc.getForm().flatten();
            setProcessingStage('verify');
            setProgress(85);
            const out = await doc.save();
            setProgress(100);
            return new Blob([out.buffer as ArrayBuffer], { type: 'application/pdf' });
          }

          const srcDoc = await PDFDocument.load(bytes.slice(0));
          const flatDoc = await PDFDocument.load(bytes.slice(0));
          flatDoc.getForm().flatten();
          const outDoc = await PDFDocument.create();
          for (let i = 1; i <= pageCount; i++) {
            if (isCancelled()) throw new Error('Processing cancelled.');
            const donor = targetSet.has(i) ? flatDoc : srcDoc;
            const [copied] = await outDoc.copyPages(donor, [i - 1]);
            outDoc.addPage(copied);
          }
          setProcessingStage('verify');
          setProgress(85);
          const out = await outDoc.save();
          setProgress(100);
          return new Blob([out.buffer as ArrayBuffer], { type: 'application/pdf' });
        }

        let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
        try {
          setStatus('Loading PDF pages…');
          setProgress(5);
          const data = new Uint8Array(bytes);
          const pdfjs = await loadPdfJs();
          loadingTask = pdfjs.getDocument({ data });
          const doc = await loadingTask.promise;

          if (doc.numPages > MAX_PDF_PAGES) {
            throw new Error(
              `PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported).`
            );
          }

          setProcessingStage('process');
          const { PDFDocument } = await import('pdf-lib');
          const srcPdfDoc = await PDFDocument.load(bytes);
          const outDoc = await PDFDocument.create();

          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Processing cancelled.');
            if (!targetSet.has(i)) {
              const [copied] = await outDoc.copyPages(srcPdfDoc, [i - 1]);
              outDoc.addPage(copied);
              setProgress(10 + Math.round((i / doc.numPages) * 80));
              continue;
            }

            setStatus(`Flattening page ${i} of ${doc.numPages}…`);
            const page = await doc.getPage(i);
            const rawVp = page.getViewport({ scale: 1 });
            const vp = page.getViewport({ scale: 2.0 });

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable.');

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
            page.cleanup();

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Failed to encode flattened page.'))),
                'image/jpeg',
                0.92
              );
            });
            const jpgBytes = new Uint8Array(await blob.arrayBuffer());
            const img = await outDoc.embedJpg(jpgBytes);
            const outPage = outDoc.addPage([rawVp.width, rawVp.height]);
            outPage.drawImage(img, { x: 0, y: 0, width: rawVp.width, height: rawVp.height });
            setProgress(10 + Math.round((i / doc.numPages) * 80));
          }

          setProcessingStage('verify');
          setStatus('Building flattened PDF…');
          const saved = await outDoc.save();
          setProgress(100);
          return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
        } finally {
          await loadingTask?.destroy();
        }
      },
    });

    if (snap) {
      toast.success('Flattened PDF ready');
    }
  };

  const handleResetDefaults = () => {
    setMode(fieldCount > 0 ? 'form' : 'visual');
    setPageScope(createInitialPdfPageScope(pageCount || 1));
    job.setError('');
    toast.info('Reset options to defaults');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    toast.dismiss('flatten-error');
    previewThumb.clear();
    setSourceFile(null);
    setPageCount(0);
    setCurrentPage(1);
    setFieldCount(0);
    setPageScope(createInitialPdfPageScope(1));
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
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <span className="text-xs font-semibold text-foreground">Flatten method</span>
          <HelpTooltip
            label="Compare flatten methods"
            text="Form fields locks typed inputs while keeping text selectable. Visual flatten saves pages as images so signatures and highlights stay baked in."
          />
        </div>
        <SegmentedControl
          value={mode}
          onValueChange={setMode}
          ariaLabel="Flatten method"
          size="sm"
          options={[
            { value: 'form', label: 'Form fields (vector)' },
            { value: 'visual', label: 'Visual read-only (2×)' },
          ]}
        />
        <p className="text-[11px] text-muted-foreground">
          {mode === 'form'
            ? `Locks fillable inputs (${fieldCount} detected) while keeping text selectable.`
            : 'Renders selected pages into flat images with annotations and signatures baked in.'}
        </p>
        {mode === 'visual' && (
          <p className="inline-flex items-center gap-1.5 text-xs text-warning-ink pt-0.5">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>Text on flattened pages will not be selectable and sticky notes are removed.</span>
          </p>
        )}
      </div>

      <PdfPageScopeSelector
        pageCount={pageCount}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => job.setError('')}
      />

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleResetDefaults}>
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
            accept=".pdf,application/pdf"
            title={inspecting ? 'Scanning PDF form fields…' : 'Drop a PDF file here or click to browse'}
            formatsHint="PDF · Form flatten or visual flatten"
            limitHint="Max 50 MB"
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
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {plural(fieldCount, 'form field')} ·{' '}
                  {mode === 'form' ? 'Vector' : 'Visual 2×'}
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
                  controlsId="flatten-customize-panel"
                  modifiedCount={modifiedCustomCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    ref={flattenBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy || Boolean(resolvedScope.error)}
                    onClick={handleFlatten}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Layers className="size-4" />}
                    Flatten PDF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="flatten-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {(job.error || (job.snapshot && job.isStale) || (previewThumb.url && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-2.5">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Flatten settings changed. Run again to refresh the download.
                  </p>
                )}

                {previewThumb.url && !hasFreshResult && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground min-w-0">
                        <span className="truncate">{pageSizePt.w}×{pageSizePt.h} pt</span>
                        {pageLoading && <Spinner size="xs" className="text-foreground shrink-0" />}
                      </div>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {currentPage} / {pageCount}
                      </span>
                    </div>

                    {!currentIncluded && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>Page {currentPage} is excluded under Customize and remains editable.</span>
                      </p>
                    )}

                    <div className="relative flex items-center justify-center rounded-lg bg-surface-sunken px-12 sm:px-14 py-4 min-h-[240px]">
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

                      <img
                        src={previewThumb.url}
                        alt={`PDF page ${currentPage} preview`}
                        className="max-h-[360px] max-w-full w-auto block rounded-[3px] bg-white shadow-[var(--shadow-bench)]"
                      />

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
                  </>
                )}
              </div>
            )}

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
                  <ActionTooltip label="Download flattened PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download flattened PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <PdfOutputPreview blob={job.snapshot.blob} label="Flattened PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Flattening PDF…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Flattening ${plural(resolvedScope.pages.length, 'page')} in your browser`}
            onCancel={() => {
              job.cancel();
              toast.info('Flatten cancelled');
            }}
            returnFocusRef={flattenBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize flatten"
          description="Choose form or visual flatten and target pages."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default FlattenPdfTool;
