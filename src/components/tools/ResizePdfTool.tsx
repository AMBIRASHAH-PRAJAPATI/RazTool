import { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  RotateCcw,
  Scaling,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { Spinner } from '@/components/ui/spinner';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  PDF_PAPER_DIMS_PT,
  computePdfResizePlacement,
  type StandardPdfPaper,
} from '@/lib/pdfLibHelpers';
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

const DEFAULT_PAPER: StandardPdfPaper = 'a4';
const DEFAULT_ORIENTATION = 'auto' as const;
const DEFAULT_FIT = 'contain' as const;
const DEFAULT_MARGIN = 12;

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const ResizePdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [srcPagePt, setSrcPagePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [paper, setPaper] = useState<StandardPdfPaper>(DEFAULT_PAPER);
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>(DEFAULT_ORIENTATION);
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>(DEFAULT_FIT);
  const [marginPt, setMarginPt] = useState(DEFAULT_MARGIN);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const resizeBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const job = useToolJob<{ pageCount: number }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${paper}:${orientation}:${fitMode}:${marginPt}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (paper !== DEFAULT_PAPER) n += 1;
    if (orientation !== DEFAULT_ORIENTATION) n += 1;
    if (fitMode !== DEFAULT_FIT) n += 1;
    if (fitMode === 'contain' && marginPt !== DEFAULT_MARGIN) n += 1;
    if (pageScope.mode !== 'all') n += 1;
    return n;
  }, [paper, orientation, fitMode, marginPt, pageScope.mode]);

  const busy = job.processing || inspecting;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      job.setError(msg);
      toast.error(msg, { id: 'resize-error' });
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 560);
      job.clearResult();
      toast.dismiss('resize-error');
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageScope(createInitialPdfPageScope(info.pageCount));
      setSrcPagePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      const msg = `"${file.name}" could not be read. Encrypted or corrupted PDFs must be unlocked first.`;
      job.setError(msg);
      toast.error(msg, { id: 'resize-error' });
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
      setSrcPagePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Keep prior preview if transient decode error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const previewPlacement = computePdfResizePlacement(
    srcPagePt.w,
    srcPagePt.h,
    paper,
    orientation,
    fitMode,
    marginPt
  );
  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };
  const currentIncluded = resolvedScope.pages.includes(currentPage);

  const handleResize = async () => {
    if (!sourceFile) return;
    const parsed = resolvePdfPageScope(pageScope, pageCount);
    if (parsed.error) {
      job.setError(parsed.error);
      setCustomizeOpen(true);
      toast.error(parsed.error, { id: 'resize-error' });
      return;
    }
    const targetSet = new Set(parsed.pages);
    const base = stripExtension(sourceFile.name);
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${paper.toUpperCase()} (${parsed.pages.length}/${pageCount}p)`,
      filename: `${base}_${paper}.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: parsed.pages.length },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF document…');
        setProgress(15);
        const { PDFDocument } = await import('pdf-lib');
        const srcDoc = await PDFDocument.load(await sourceFile.arrayBuffer());
        const outDoc = await PDFDocument.create();
        const srcPages = srcDoc.getPages();

        setProcessingStage('process');
        for (let i = 0; i < srcPages.length; i++) {
          if (isCancelled()) throw new Error('Processing cancelled.');
          setStatus(`Resizing page ${i + 1} of ${srcPages.length}…`);
          if (!targetSet.has(i + 1)) {
            const [copied] = await outDoc.copyPages(srcDoc, [i]);
            outDoc.addPage(copied);
          } else {
            const srcPage = srcPages[i];
            const crop = srcPage.getCropBox();
            const placement = computePdfResizePlacement(
              crop.width,
              crop.height,
              paper,
              orientation,
              fitMode,
              marginPt
            );
            const embedded = await outDoc.embedPage(srcPage, {
              left: crop.x,
              bottom: crop.y,
              right: crop.x + crop.width,
              top: crop.y + crop.height,
            });
            const outPage = outDoc.addPage([placement.targetW, placement.targetH]);
            outPage.drawPage(embedded, {
              x: placement.x,
              y: placement.y,
              width: placement.drawW,
              height: placement.drawH,
            });
          }
          setProgress(20 + Math.round(((i + 1) / srcPages.length) * 70));
        }

        setProcessingStage('verify');
        setStatus('Saving resized PDF…');
        const outBytes = await outDoc.save();
        setProgress(100);
        return new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      },
    });

    if (snap) {
      toast.success(`Resized PDF to ${paper.toUpperCase()}`);
    }
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    toast.dismiss('resize-error');
    previewThumb.clear();
    setSourceFile(null);
    setPageCount(0);
    setCurrentPage(1);
    setPageScope(createInitialPdfPageScope(1));
  };

  const handleResetSettings = () => {
    setPaper(DEFAULT_PAPER);
    setOrientation(DEFAULT_ORIENTATION);
    setFitMode(DEFAULT_FIT);
    setMarginPt(DEFAULT_MARGIN);
    setPageScope(createInitialPdfPageScope(pageCount));
    job.setError('');
    toast.info('Reset options to defaults');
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
      <div className="space-y-1.5">
        <span className="text-xs font-semibold text-foreground block">Paper size</span>
        <SegmentedControl
          value={paper}
          onValueChange={setPaper}
          ariaLabel="Target paper size"
          size="sm"
          className="flex-wrap"
          options={(Object.keys(PDF_PAPER_DIMS_PT) as StandardPdfPaper[]).map((p) => ({
            value: p,
            label: PDF_PAPER_DIMS_PT[p].label,
          }))}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3 items-start">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-foreground">Orientation</span>
            <HelpTooltip
              label="How orientation works"
              text="Auto keeps each page portrait or landscape as it is now. Portrait or Landscape forces every page to match."
            />
          </div>
          <SegmentedControl
            value={orientation}
            onValueChange={setOrientation}
            ariaLabel="Page orientation"
            size="sm"
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'portrait', label: 'Portrait' },
              { value: 'landscape', label: 'Landscape' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-foreground">Scaling</span>
            <HelpTooltip
              label="Fit cleanly vs Fill page"
              text="Fit keeps the whole page visible inside the target sheet. Fill covers the whole sheet and crops overhang."
            />
          </div>
          <SegmentedControl
            value={fitMode}
            onValueChange={setFitMode}
            ariaLabel="Scaling mode"
            size="sm"
            options={[
              { value: 'contain', label: 'Fit' },
              { value: 'cover', label: 'Fill' },
            ]}
          />
        </div>

        {fitMode === 'contain' && (
          <SliderField
            id="resize-padding"
            label="Padding"
            min={0}
            max={48}
            step={4}
            value={marginPt}
            unit=" pt"
            disabled={busy}
            onValueChange={setMarginPt}
          />
        )}
      </div>

      {fitMode === 'cover' && (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>Fill crops overhanging outer edges outside the dashed preview frame.</span>
        </p>
      )}

      <PdfPageScopeSelector
        pageCount={pageCount}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => job.setError('')}
      />

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
          Reset defaults
        </Button>
      </div>
    </div>
  );

  const scale = 240 / Math.max(previewPlacement.targetW, previewPlacement.targetH);
  const sheetW = Math.max(120, Math.round(previewPlacement.targetW * scale));
  const sheetH = Math.max(120, Math.round(previewPlacement.targetH * scale));
  const drawW = Math.round(previewPlacement.drawW * scale);
  const drawH = Math.round(previewPlacement.drawH * scale);
  const left = Math.round(previewPlacement.x * scale);
  const bottom = Math.round(previewPlacement.y * scale);
  const padPx = Math.round(marginPt * scale);
  const trimXPt = Math.max(0, Math.round(previewPlacement.drawW - previewPlacement.targetW));
  const trimYPt = Math.max(0, Math.round(previewPlacement.drawH - previewPlacement.targetH));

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
            title={inspecting ? 'Reading page dimensions…' : 'Drop a PDF file here or click to browse'}
            formatsHint="PDF · A4, Letter, Legal, A5"
            limitHint="Max 50 MB · Vector text preserved"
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
                  {formatBytes(sourceFile.size)} · {paper.toUpperCase()} · {fitMode === 'contain' ? `Fit ${marginPt}pt` : 'Fill'} · {resolvedScope.pages.length}/{pageCount}p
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
                  controlsId="resize-customize-panel"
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
                    ref={resizeBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy || Boolean(resolvedScope.error)}
                    onClick={handleResize}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Scaling className="size-4" />}
                    {`Resize to ${paper.toUpperCase()}`}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="resize-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {(job.error || (job.snapshot && job.isStale) || (previewThumb.url && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-2.5">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Resize settings changed. Run again to refresh the download.
                  </p>
                )}

                {previewThumb.url && !hasFreshResult && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground min-w-0">
                        <span className="truncate">
                          {paper.toUpperCase()} ({Math.round(previewPlacement.targetW)}×{Math.round(previewPlacement.targetH)} pt)
                          {fitMode === 'cover' && (trimXPt > 0 || trimYPt > 0)
                            ? ` · crops ${trimXPt > 0 ? `${trimXPt}pt W` : `${trimYPt}pt H`}`
                            : ''}
                        </span>
                        {pageLoading && <Spinner size="xs" className="text-foreground shrink-0" />}
                      </div>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {currentPage} / {pageCount}
                      </span>
                    </div>

                    {!currentIncluded && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>Page {currentPage} is excluded under Customize and keeps its original size.</span>
                      </p>
                    )}

                    <div className="relative flex items-center justify-center rounded-lg bg-surface-sunken px-12 sm:px-14 py-6 min-h-[280px] overflow-hidden">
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

                      <div className="relative" style={{ width: `${sheetW}px`, height: `${sheetH}px` }}>
                        {fitMode === 'cover' && (trimXPt > 0 || trimYPt > 0) && (
                          <img
                            src={previewThumb.url}
                            alt=""
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              left: `${left}px`,
                              bottom: `${bottom}px`,
                              width: `${drawW}px`,
                              height: `${drawH}px`,
                              maxWidth: 'none',
                            }}
                            className="opacity-25 pointer-events-none select-none"
                          />
                        )}
                        <div
                          style={{ width: `${sheetW}px`, height: `${sheetH}px` }}
                          className={`relative bg-white rounded-[3px] shadow-[var(--shadow-bench)] overflow-hidden ${
                            fitMode === 'cover' ? 'border-2 border-dashed border-warning' : ''
                          }`}
                        >
                          <img
                            src={previewThumb.url}
                            alt={`PDF page ${currentPage} resized preview`}
                            style={{
                              position: 'absolute',
                              left: `${left}px`,
                              bottom: `${bottom}px`,
                              width: `${drawW}px`,
                              height: `${drawH}px`,
                              maxWidth: 'none',
                            }}
                          />
                          {fitMode === 'contain' && padPx > 0 && (
                            <div
                              aria-hidden="true"
                              style={{ inset: `${padPx}px` }}
                              className="pointer-events-none absolute border border-dashed border-primary/55"
                            />
                          )}
                        </div>
                      </div>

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
                        {job.snapshot.filename} · {plural(job.snapshot.meta?.pageCount ?? resolvedScope.pages.length, 'page')} ·{' '}
                        {formatBytes(job.snapshot.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download resized PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download resized PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <PdfOutputPreview blob={job.snapshot.blob} label="Resized PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Resizing PDF…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Formatting ${plural(resolvedScope.pages.length, 'page')} to ${paper.toUpperCase()}`}
            onCancel={() => {
              job.cancel();
              toast.info('Resize cancelled');
            }}
            returnFocusRef={resizeBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize resize"
          description="Set paper size, orientation, scaling, padding, and pages."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default ResizePdfTool;
