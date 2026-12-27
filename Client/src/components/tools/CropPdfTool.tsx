import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { AlertTriangle, Crop, Download, RotateCcw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import { computePdfCropMarginsBox, type PdfCropMarginsPct } from '@/lib/pdfLibHelpers';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import CropCanvasOverlay from './CropCanvas';
import { PdfOutputPreview, PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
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

const INITIAL_MARGINS: PdfCropMarginsPct = { top: 5, right: 5, bottom: 5, left: 5 };

const MARGIN_PRESETS: { label: string; margins: PdfCropMarginsPct }[] = [
  { label: 'Reset (0%)', margins: { top: 0, right: 0, bottom: 0, left: 0 } },
  { label: 'Trim 5%', margins: { top: 5, right: 5, bottom: 5, left: 5 } },
  { label: 'Trim 10%', margins: { top: 10, right: 10, bottom: 10, left: 10 } },
  { label: 'Trim Header/Footer', margins: { top: 10, right: 3, bottom: 10, left: 3 } },
];

function clampCropMarginPct(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(45, Math.round(val)));
}

function sameMargins(a: PdfCropMarginsPct, b: PdfCropMarginsPct): boolean {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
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
  const [draftSide, setDraftSide] = useState<{ key: keyof PdfCropMarginsPct; value: string } | null>(
    null
  );
  const dragSnapshotRef = useRef<PdfCropMarginsPct | null>(null);

  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ croppedCount: number }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${margins.top}:${margins.right}:${margins.bottom}:${margins.left}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const commitMargins = (next: PdfCropMarginsPct) => {
    if (sameMargins(next, margins)) return;
    setMarginHistory((prev) => [...prev.slice(-29), margins]);
    setMargins(next);
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 520);
      job.clearResult();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScope(createInitialPdfPageScope(info.pageCount));
      setMarginHistory([]);
      setDraftSide(null);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`);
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
    if (marginHistory.length === 0 || job.processing) return;
    const prev = marginHistory[marginHistory.length - 1];
    setMarginHistory((h) => h.slice(0, -1));
    setDraftSide(null);
    setMargins(prev);
  };

  const handleResetMargins = () => {
    setDraftSide(null);
    commitMargins({ top: 0, right: 0, bottom: 0, left: 0 });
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
      return;
    }
    const targetPages = parsed.pages;

    const base = stripExtension(sourceFile.name);
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${targetPages.length} ${targetPages.length === 1 ? 'page' : 'pages'} cropped`,
      filename: `${base}_cropped.pdf`,
      verifyKind: 'pdf',
      meta: { croppedCount: targetPages.length },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Cropping PDF page bounds...');
        setProgress(20);
        const { PDFDocument } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes);
        const allPages = doc.getPages();

        for (let idx = 0; idx < targetPages.length; idx++) {
          if (isCancelled()) throw new Error('Cancelled');
          const page = allPages[targetPages[idx] - 1];
          if (!page) continue;

          const cur = page.getCropBox();
          const nextBox = computePdfCropMarginsBox(cur.x, cur.y, cur.width, cur.height, margins);
          page.setCropBox(nextBox.x, nextBox.y, nextBox.width, nextBox.height);
          page.setMediaBox(nextBox.x, nextBox.y, nextBox.width, nextBox.height);
          setProgress(20 + Math.round(((idx + 1) / targetPages.length) * 65));
        }

        setStatus('Saving cropped PDF...');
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
    setPageCount(0);
    setCurrentPage(1);
    setMargins(INITIAL_MARGINS);
    setMarginHistory([]);
    setDraftSide(null);
    setPageScope(createInitialPdfPageScope(1));
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to trim white margins or crop pages losslessly"
          formatsLabel="PDF · Updates CropBox & MediaBox without rasterizing"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Rendering page 1 preview..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${pageSizePt.w}×${pageSizePt.h} pt`}
            onReset={handleReset}
            onResetSettings={handleResetMargins}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Interactive Draggable Margin Crop Overlay + Page Navigation */}
          {previewThumb.url && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <ActionTooltip label="Undo margin change">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Undo margin change"
                      disabled={marginHistory.length === 0 || job.processing}
                      onClick={handleUndoMargins}
                      className="min-h-[44px] min-w-[44px]"
                    >
                      <Undo2 className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reset margins to 0%">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Reset margins to 0%"
                      disabled={job.processing}
                      onClick={handleResetMargins}
                      className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <span className="ml-1">Drag crop handles directly on the page</span>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <PdfPageNavigator
                    page={currentPage}
                    pageCount={pageCount}
                    loading={pageLoading}
                    onChangePage={handlePageChange}
                  />
                  <PrecisionControlsMenu
                    label="Controls"
                    title="Crop Margins (%)"
                    disabled={job.processing}
                  >
                    <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-border/60">
                      {MARGIN_PRESETS.map((p) => {
                        const active = sameMargins(margins, p.margins);
                        return (
                          <button
                            key={p.label}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setDraftSide(null);
                              commitMargins({ ...p.margins });
                            }}
                            className={`min-h-[36px] px-2.5 text-[11px] font-mono rounded border transition-colors ${
                              active
                                ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                                : 'bg-background text-foreground border-border hover:border-foreground/45'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                      <HelpTooltip
                        label="Crop margin range"
                        text="Trim 0% to 45% from each edge without re-encoding PDF text or graphics."
                      />
                    </div>
                    {([
                      { key: 'top', label: 'Top' },
                      { key: 'bottom', label: 'Bottom' },
                      { key: 'left', label: 'Left' },
                      { key: 'right', label: 'Right' },
                    ] as const).map((side) => {
                      const inputId = `crop-margin-${side.key}`;
                      const inputValue =
                        draftSide?.key === side.key ? draftSide.value : String(margins[side.key]);
                      return (
                        <div key={side.key} className="flex items-center gap-2.5 text-xs font-mono">
                          <label htmlFor={inputId} className="w-14 text-muted-foreground shrink-0">
                            {side.label}
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={45}
                            step={1}
                            aria-label={`${side.label} margin slider`}
                            value={margins[side.key]}
                            onPointerDown={beginCaptureGesture}
                            onPointerUp={endCaptureGesture}
                            onPointerCancel={endCaptureGesture}
                            onChange={(e) => {
                              setDraftSide(null);
                              const val = clampCropMarginPct(parseInt(e.target.value, 10));
                              setMargins((prev) => ({ ...prev, [side.key]: val }));
                            }}
                            className="flex-1 min-w-0 accent-lime-600 cursor-pointer"
                          />
                          <input
                            id={inputId}
                            type="number"
                            min={0}
                            max={45}
                            value={inputValue}
                            onFocus={() => {
                              beginCaptureGesture();
                              setDraftSide({ key: side.key, value: String(margins[side.key]) });
                            }}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setDraftSide({ key: side.key, value: raw });
                              const parsed = parseInt(raw, 10);
                              if (Number.isFinite(parsed)) {
                                setMargins((prev) => ({
                                  ...prev,
                                  [side.key]: clampCropMarginPct(parsed),
                                }));
                              }
                            }}
                            onBlur={() => {
                              const parsed = parseInt(
                                draftSide?.key === side.key ? draftSide.value : String(margins[side.key]),
                                10
                              );
                              setDraftSide(null);
                              const val = clampCropMarginPct(
                                Number.isFinite(parsed) ? parsed : margins[side.key]
                              );
                              const before = dragSnapshotRef.current;
                              dragSnapshotRef.current = null;
                              const next = { ...margins, [side.key]: val };
                              if (before && !sameMargins(before, next)) {
                                setMarginHistory((prev) => [...prev.slice(-29), before]);
                              }
                              setMargins(next);
                            }}
                            className="w-16 h-10 px-2 text-xs font-mono bg-background border border-border rounded-md shrink-0"
                          />
                        </div>
                      );
                    })}
                  </PrecisionControlsMenu>
                </div>
              </div>

              {!currentIncluded && (
                <p className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Page {currentPage} is excluded from Target pages below and will not be cropped.</span>
                </p>
              )}

              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <div
                  onPointerDown={beginCaptureGesture}
                  onPointerUp={endCaptureGesture}
                  onPointerCancel={endCaptureGesture}
                  className="relative inline-block max-w-[360px] border border-border rounded overflow-hidden bg-white shadow-sm select-none"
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
                    disabled={job.processing}
                    crop={{
                      x: Math.round(margins.left * 10),
                      y: Math.round(margins.top * 10),
                      w: Math.max(100, Math.round((100 - margins.left - margins.right) * 10)),
                      h: Math.max(100, Math.round((100 - margins.top - margins.bottom) * 10)),
                    }}
                    onChange={(next) => {
                      setDraftSide(null);
                      setMargins({
                        left: clampCropMarginPct(next.x / 10),
                        top: clampCropMarginPct(next.y / 10),
                        right: clampCropMarginPct((1000 - (next.x + next.w)) / 10),
                        bottom: clampCropMarginPct((1000 - (next.y + next.h)) / 10),
                      });
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Target Pages (margin presets & sliders live inside the top-right Controls menu) */}
          <div className={previewThumb.url ? 'pt-3 border-t border-border' : ''}>
            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => job.setError('')}
            />
          </div>

          {/* Unboxed Inline Summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              Source: <strong className="text-foreground">{pageSizePt.w}×{pageSizePt.h} pt</strong>
            </span>
            <span>
              Cropped:{' '}
              <strong className="text-foreground">
                {Math.round(previewCropPt.width)}×{Math.round(previewCropPt.height)} pt
              </strong>
            </span>
            <span>
              Target pages: <strong className="text-foreground">{resolvedScope.pages.length} of {pageCount}</strong>
            </span>
            <span>Lossless PDF</span>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || Boolean(resolvedScope.error)}
              onClick={handleCrop}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Crop className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Cropping PDF...' : 'Crop & Export PDF'}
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

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Cropped PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Cropped PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CropPdfTool;
