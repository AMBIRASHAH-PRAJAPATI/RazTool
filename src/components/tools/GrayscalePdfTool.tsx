import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Download,
  FilePlus2,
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
import { loadPdfJs, MAX_PDF_PAGES, renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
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

type ToneMode = 'grayscale' | 'high-contrast';
type PrintDpiMode = 'standard' | 'print';

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const GrayscalePdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const previewThumb = useObjectUrl();
  const [pageLoading, setPageLoading] = useState(false);
  const [toneMode, setToneMode] = useState<ToneMode>('grayscale');
  const [dpiMode, setDpiMode] = useState<PrintDpiMode>('print');
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const convertBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const job = useToolJob<{ pageCount: number }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${toneMode}:${dpiMode}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (toneMode !== 'grayscale') n += 1;
    if (dpiMode !== 'print') n += 1;
    if (pageScope.mode !== 'all') n += 1;
    return n;
  }, [toneMode, dpiMode, pageScope.mode]);

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      job.setError(msg);
      toast.error(msg, { id: 'gray-error' });
      return;
    }
    job.clearResult();
    job.setError('');
    toast.dismiss('gray-error');
    setSourceFile(file);
    setCurrentPage(1);
    setPageLoading(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 560);
      setPageCount(info.pageCount);
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      setPageCount(0);
      previewThumb.clear();
    } finally {
      setPageLoading(false);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setCurrentPage(clamped);
    setPageLoading(true);
    try {
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 560);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Keep prior preview
    } finally {
      setPageLoading(false);
    }
  };

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const effPageCount = Math.max(1, pageCount);
    const scope = resolvePdfPageScope(pageScope, effPageCount);
    if (scope.error) {
      job.setError(scope.error);
      setCustomizeOpen(true);
      toast.error(scope.error, { id: 'gray-error' });
      return;
    }
    const targetSet = new Set(scope.pages);
    const base = stripExtension(sourceFile.name);
    const renderScale = dpiMode === 'print' ? 2.0 : 1.5;
    const jpegQuality = dpiMode === 'print' ? 0.9 : 0.84;
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel:
        toneMode === 'high-contrast'
          ? `PDF · B&W High Contrast (${scope.pages.length}/${effPageCount}p)`
          : `PDF · Grayscale (${scope.pages.length}/${effPageCount}p)`,
      filename: `${base}_${toneMode === 'high-contrast' ? 'bw' : 'grayscale'}.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: effPageCount },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
        try {
          setStatus('Loading PDF pages…');
          setProgress(5);
          const data = new Uint8Array(await sourceFile.arrayBuffer());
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
          const srcPdfDoc = await PDFDocument.load(data.slice().buffer);
          const outDoc = await PDFDocument.create();
          const highContrast = toneMode === 'high-contrast';

          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Processing cancelled.');
            if (!targetSet.has(i)) {
              const [copied] = await outDoc.copyPages(srcPdfDoc, [i - 1]);
              outDoc.addPage(copied);
              setProgress(10 + Math.round((i / doc.numPages) * 80));
              continue;
            }

            setStatus(`Converting page ${i} of ${doc.numPages}…`);

            const page = await doc.getPage(i);
            const rawVp = page.getViewport({ scale: 1 });
            const vp = page.getViewport({ scale: renderScale });

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable.');

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
            page.cleanup();

            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            for (let p = 0; p < d.length; p += 4) {
              const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
              const v = highContrast ? (lum >= 165 ? 255 : 0) : Math.round(lum);
              d[p] = v;
              d[p + 1] = v;
              d[p + 2] = v;
            }
            ctx.putImageData(imgData, 0, 0);

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Failed to encode converted page.'))),
                highContrast ? 'image/png' : 'image/jpeg',
                highContrast ? undefined : jpegQuality
              );
            });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const img = highContrast ? await outDoc.embedPng(bytes) : await outDoc.embedJpg(bytes);
            const outPage = outDoc.addPage([rawVp.width, rawVp.height]);
            outPage.drawImage(img, { x: 0, y: 0, width: rawVp.width, height: rawVp.height });

            setProgress(10 + Math.round((i / doc.numPages) * 80));
          }

          setProcessingStage('verify');
          setStatus(highContrast ? 'Building B&W PDF…' : 'Building grayscale PDF…');
          const saved = await outDoc.save();
          setProgress(100);
          return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
        } finally {
          await loadingTask?.destroy();
        }
      },
    });

    if (snap) {
      toast.success(toneMode === 'high-contrast' ? 'B&W PDF ready' : 'Grayscale PDF ready');
    }
  };

  const handleResetDefaults = () => {
    setToneMode('grayscale');
    setDpiMode('print');
    setPageScope(createInitialPdfPageScope(pageCount || 1));
    job.setError('');
    toast.info('Reset options to defaults');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    toast.dismiss('gray-error');
    previewThumb.clear();
    setSourceFile(null);
    setPageCount(0);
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
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-foreground">Tone preset</span>
            <HelpTooltip
              label="About tone presets"
              text="Grayscale keeps smooth shading for photos. High-Contrast B&W darkens ink for crisp scanning and printing."
            />
          </div>
          <SegmentedControl
            value={toneMode}
            onValueChange={setToneMode}
            ariaLabel="Tone preset"
            size="sm"
            options={[
              { value: 'grayscale', label: 'Grayscale' },
              { value: 'high-contrast', label: 'High-Contrast B&W' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-foreground">Print clarity</span>
            <HelpTooltip
              label="About print clarity"
              text="Print Sharp renders pages at 2× scale for crisp fine text. Smaller File renders at 1.5×."
            />
          </div>
          <SegmentedControl
            value={dpiMode}
            onValueChange={setDpiMode}
            ariaLabel="Print clarity"
            size="sm"
            options={[
              { value: 'print', label: 'Print Sharp (2×)' },
              { value: 'standard', label: 'Smaller (1.5×)' },
            ]}
          />
        </div>
      </div>

      {pageCount > 0 && (
        <PdfPageScopeSelector
          pageCount={pageCount}
          scope={pageScope}
          onChange={setPageScope}
          onClearError={() => job.setError('')}
        />
      )}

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
        disabled={job.processing}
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
            title="Drop a PDF file here or click to browse"
            formatsHint="PDF · Grayscale or high-contrast B&W"
            limitHint={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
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
                  {formatBytes(sourceFile.size)}
                  {pageCount > 0 ? ` · ${plural(pageCount, 'page')}` : ''} ·{' '}
                  {toneMode === 'high-contrast' ? 'B&W' : 'Grayscale'} · {dpiMode === 'print' ? '2×' : '1.5×'}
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

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((o) => !o)}
                  controlsId="grayscale-customize-panel"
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
                    ref={convertBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || Boolean(resolvedScope.error)}
                    onClick={handleConvert}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Contrast className="size-4" />}
                    Convert PDF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="grayscale-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {(job.error || (job.snapshot && job.isStale) || (previewThumb.url && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-2.5">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Tone or page settings changed. Convert again to refresh the download.
                  </p>
                )}

                {previewThumb.url && !hasFreshResult && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                        <span className="truncate">
                          Live {toneMode === 'high-contrast' ? 'B&W contrast' : 'grayscale'} preview
                        </span>
                        {pageLoading && <Spinner size="xs" className="text-foreground shrink-0" />}
                      </div>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {currentPage} / {pageCount}
                      </span>
                    </div>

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
                        alt={`PDF page ${currentPage} ${toneMode} preview`}
                        style={{
                          filter:
                            toneMode === 'high-contrast'
                              ? 'grayscale(100%) contrast(260%) brightness(106%)'
                              : 'grayscale(100%)',
                        }}
                        className="max-h-[360px] max-w-full w-auto rounded-[3px] bg-white shadow-[var(--shadow-bench)] block"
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

                    <p className="inline-flex items-center gap-1.5 text-xs text-warning-ink">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      <span>Pages become images, so text will not be selectable and file size may grow.</span>
                    </p>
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
                  <ActionTooltip label="Download grayscale PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download grayscale PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <PdfOutputPreview blob={job.snapshot.blob} label="Converted PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Converting PDF…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Rendering ${plural(resolvedScope.pages.length || pageCount, 'page')} in ${toneMode === 'high-contrast' ? 'B&W' : 'grayscale'}`}
            onCancel={() => {
              job.cancel();
              toast.info('Conversion cancelled');
            }}
            returnFocusRef={convertBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize grayscale"
          description="Set tone preset, print clarity, and target pages."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default GrayscalePdfTool;
