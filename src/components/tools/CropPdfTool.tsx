import { useEffect, useMemo, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crop,
  Download,
  FilePlus2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { Spinner } from '@/components/ui/spinner';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import { computePdfCropMarginsBox, type PdfCropMarginsPct } from '@/lib/pdfLibHelpers';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import CropCanvasOverlay from './CropCanvas';
import { PdfOutputPreview, PdfPageScopeSelector } from './PdfPreviewBar';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';

const INITIAL_MARGINS: PdfCropMarginsPct = { top: 5, right: 5, bottom: 5, left: 5 };

const MARGIN_PRESETS: { label: string; margins: PdfCropMarginsPct }[] = [
  { label: '0%', margins: { top: 0, right: 0, bottom: 0, left: 0 } },
  { label: '5%', margins: { top: 5, right: 5, bottom: 5, left: 5 } },
  { label: '10%', margins: { top: 10, right: 10, bottom: 10, left: 10 } },
  { label: 'Header / Footer', margins: { top: 10, right: 3, bottom: 10, left: 3 } },
];

function clampCropMarginPct(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(45, Math.round(val)));
}

function sameMargins(a: PdfCropMarginsPct, b: PdfCropMarginsPct): boolean {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const CropPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [margins, setMargins] = useState<PdfCropMarginsPct>(INITIAL_MARGINS);
  const [marginHistory, setMarginHistory] = useState<PdfCropMarginsPct[]>([]);
  const dragSnapshotRef = useRef<PdfCropMarginsPct | null>(null);

  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const cropBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const job = useToolJob<{ croppedCount: number }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${margins.top}:${margins.right}:${margins.bottom}:${margins.left}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (!sameMargins(margins, INITIAL_MARGINS)) n += 1;
    if (pageScope.mode !== 'all') n += 1;
    return n;
  }, [margins, pageScope.mode]);

  const busy = job.processing || inspecting;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const commitMargins = (next: PdfCropMarginsPct) => {
    if (sameMargins(next, margins)) return;
    setMarginHistory((prev) => [...prev.slice(-29), margins]);
    setMargins(next);
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      job.setError(msg);
      toast.error(msg, { id: 'crop-error' });
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 560);
      job.clearResult();
      toast.dismiss('crop-error');
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScope(createInitialPdfPageScope(info.pageCount));
      setMarginHistory([]);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      const msg = `"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`;
      job.setError(msg);
      toast.error(msg, { id: 'crop-error' });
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

  const handleUndoMargins = () => {
    if (marginHistory.length === 0 || busy) return;
    const prev = marginHistory[marginHistory.length - 1];
    setMarginHistory((h) => h.slice(0, -1));
    setMargins(prev);
  };

  const handleResetMargins = () => {
    commitMargins({ top: 0, right: 0, bottom: 0, left: 0 });
    setPageScope(createInitialPdfPageScope(pageCount || 1));
    toast.info('Reset margins to 0%');
  };

  const beginCaptureGesture = () => {
    if (!dragSnapshotRef.current) {
      dragSnapshotRef.current = { ...margins };
    }
  };

  const endCaptureGesture = () => {
    const before = dragSnapshotRef.current;
    dragSnapshotRef.current = null;
    if (before && !sameMargins(before, margins)) {
      setMarginHistory((prev) => [...prev.slice(-29), before]);
    }
  };

  const previewCropPt = computePdfCropMarginsBox(0, 0, pageSizePt.w, pageSizePt.h, margins);
  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };
  const currentIncluded = resolvedScope.pages.includes(currentPage);

  const handleCrop = async () => {
    if (!sourceFile) return;
    const parsed = resolvePdfPageScope(pageScope, pageCount);
    if (parsed.error) {
      job.setError(parsed.error);
      setCustomizeOpen(true);
      toast.error(parsed.error, { id: 'crop-error' });
      return;
    }
    const targetPages = parsed.pages;
    const base = stripExtension(sourceFile.name);
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${plural(targetPages.length, 'page')} cropped`,
      filename: `${base}_cropped.pdf`,
      verifyKind: 'pdf',
      meta: { croppedCount: targetPages.length },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF document…');
        setProgress(20);
        const { PDFDocument } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes);
        const allPages = doc.getPages();

        setProcessingStage('process');
        for (let idx = 0; idx < targetPages.length; idx++) {
          if (isCancelled()) throw new Error('Processing cancelled.');
          setStatus(`Cropping page ${targetPages[idx]} (${idx + 1} of ${targetPages.length})…`);
          const page = allPages[targetPages[idx] - 1];
          if (!page) continue;

          const cur = page.getCropBox();
          const nextBox = computePdfCropMarginsBox(cur.x, cur.y, cur.width, cur.height, margins);
          page.setCropBox(nextBox.x, nextBox.y, nextBox.width, nextBox.height);
          page.setMediaBox(nextBox.x, nextBox.y, nextBox.width, nextBox.height);
          setProgress(20 + Math.round(((idx + 1) / targetPages.length) * 65));
        }

        setProcessingStage('verify');
        setStatus('Saving cropped PDF…');
        const outBytes = await doc.save();
        setProgress(100);
        return new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      },
    });

    if (snap) {
      toast.success(`Cropped ${plural(targetPages.length, 'page')}`);
    }
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    toast.dismiss('crop-error');
    previewThumb.clear();
    setSourceFile(null);
    setPageCount(0);
    setCurrentPage(1);
    setMargins(INITIAL_MARGINS);
    setMarginHistory([]);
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
          <span className="text-xs font-semibold text-foreground">Margin presets</span>
          <HelpTooltip
            label="Crop margin range"
            text="Trim 0% to 45% from each edge without re-encoding PDF text or graphics."
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MARGIN_PRESETS.map((p) => {
            const active = sameMargins(margins, p.margins);
            return (
              <button
                key={p.label}
                type="button"
                aria-pressed={active}
                onClick={() => commitMargins({ ...p.margins })}
                className={`min-h-[36px] px-3 text-xs font-medium rounded-md border transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-foreground border-border-control/55 hover:border-border-strong'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {([
          { key: 'top', label: 'Top margin' },
          { key: 'bottom', label: 'Bottom margin' },
          { key: 'left', label: 'Left margin' },
          { key: 'right', label: 'Right margin' },
        ] as const).map((side) => (
          <SliderField
            key={side.key}
            id={`crop-margin-${side.key}`}
            label={side.label}
            min={0}
            max={45}
            step={1}
            value={margins[side.key]}
            unit="%"
            disabled={busy}
            onValueChange={(val) =>
              setMargins((prev) => ({ ...prev, [side.key]: clampCropMarginPct(val) }))
            }
          />
        ))}
      </div>

      <PdfPageScopeSelector
        pageCount={pageCount}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => job.setError('')}
      />

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleResetMargins}>
          Reset to 0%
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
            title={inspecting ? 'Rendering page preview…' : 'Drop a PDF file here or click to browse'}
            formatsHint="PDF · Lossless CropBox & MediaBox"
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
                  {Math.round(previewCropPt.width)}×{Math.round(previewCropPt.height)} pt · {resolvedScope.pages.length}/{pageCount}p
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
                  <ActionTooltip label="Undo margin change">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo margin change"
                      disabled={marginHistory.length === 0 || busy}
                      onClick={handleUndoMargins}
                    >
                      <Undo2 className="size-4" />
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
                  controlsId="crop-customize-panel"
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
                    ref={cropBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy || Boolean(resolvedScope.error)}
                    onClick={handleCrop}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Crop className="size-4" />}
                    Crop PDF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="crop-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {(job.error || (job.snapshot && job.isStale) || (previewThumb.url && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-2.5">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Margins or pages changed. Crop again to refresh the download.
                  </p>
                )}

                {previewThumb.url && !hasFreshResult && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                        <span className="truncate">Drag handles on the page to adjust crop</span>
                        {pageLoading && <Spinner size="xs" className="text-foreground shrink-0" />}
                      </div>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {currentPage} / {pageCount}
                      </span>
                    </div>

                    {!currentIncluded && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>Page {currentPage} is excluded under Customize and will not be cropped.</span>
                      </p>
                    )}

                    <div className="relative flex items-center justify-center rounded-lg bg-surface-sunken px-12 sm:px-14 py-4 min-h-[280px]">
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

                      <div
                        onPointerDown={beginCaptureGesture}
                        onPointerUp={endCaptureGesture}
                        onPointerCancel={endCaptureGesture}
                        className="relative inline-block max-w-[360px] rounded-[3px] overflow-hidden bg-white shadow-[var(--shadow-bench)] select-none"
                      >
                        <img
                          src={previewThumb.url}
                          alt={`PDF page ${currentPage} crop preview`}
                          className="max-h-[400px] max-w-full w-auto block"
                        />
                        <CropCanvasOverlay
                          mediaWidth={1000}
                          mediaHeight={1000}
                          minSize={100}
                          disabled={busy}
                          crop={{
                            x: Math.round(margins.left * 10),
                            y: Math.round(margins.top * 10),
                            w: Math.max(100, Math.round((100 - margins.left - margins.right) * 10)),
                            h: Math.max(100, Math.round((100 - margins.top - margins.bottom) * 10)),
                          }}
                          onChange={(next) => {
                            setMargins({
                              left: clampCropMarginPct(next.x / 10),
                              top: clampCropMarginPct(next.y / 10),
                              right: clampCropMarginPct((1000 - (next.x + next.w)) / 10),
                              bottom: clampCropMarginPct((1000 - (next.y + next.h)) / 10),
                            });
                          }}
                        />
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
                        {job.snapshot.filename} · {plural(job.snapshot.meta?.croppedCount ?? resolvedScope.pages.length, 'page')} ·{' '}
                        {formatBytes(job.snapshot.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download cropped PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download cropped PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <PdfOutputPreview blob={job.snapshot.blob} label="Cropped PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Cropping PDF…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Trimming ${plural(resolvedScope.pages.length, 'page')} in your browser`}
            onCancel={() => {
              job.cancel();
              toast.info('Crop cancelled');
            }}
            returnFocusRef={cropBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize crop"
          description="Use margin presets, edge sliders, or pick target pages."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default CropPdfTool;
