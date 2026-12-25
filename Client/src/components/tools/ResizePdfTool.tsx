import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Scaling } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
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
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview, PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const ResizePdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [srcPagePt, setSrcPagePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [paper, setPaper] = useState<StandardPdfPaper>('a4');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [fitMode, setFitMode] = useState<'contain' | 'cover'>('contain');
  const [marginPt, setMarginPt] = useState(12);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ pageCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${paper}:${orientation}:${fitMode}:${marginPt}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 480);
      job.clearResult();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageScope(createInitialPdfPageScope(info.pageCount));
      setSrcPagePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs must be unlocked first.`);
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
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 480);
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

  const handleResize = async () => {
    if (!sourceFile) return;
    const resolvedScope = resolvePdfPageScope(pageScope, pageCount);
    if (resolvedScope.error) {
      job.setError(resolvedScope.error);
      return;
    }
    const targetSet = new Set(resolvedScope.pages);
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${paper.toUpperCase()} (${resolvedScope.pages.length}/${pageCount}p)`,
      filename: `${base}_${paper}.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: resolvedScope.pages.length },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Resizing PDF pages losslessly...');
        setProgress(15);
        const { PDFDocument } = await import('pdf-lib');
        const srcDoc = await PDFDocument.load(await sourceFile.arrayBuffer());
        const outDoc = await PDFDocument.create();
        const srcPages = srcDoc.getPages();

        for (let i = 0; i < srcPages.length; i++) {
          if (isCancelled()) throw new Error('Cancelled');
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

        setStatus('Saving standardized PDF...');
        const outBytes = await outDoc.save();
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
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to resize pages to A4, US Letter, Legal, or A5"
          formatsLabel="PDF · Preserves vector text losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Reading PDF page dimensions..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · Page ${currentPage}: ${srcPagePt.w}×${srcPagePt.h} pt`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Live Target Sheet Fit / Fill Preview */}
          {previewThumb.url && (() => {
            const scale = 240 / Math.max(previewPlacement.targetW, previewPlacement.targetH);
            const sheetW = Math.max(120, Math.round(previewPlacement.targetW * scale));
            const sheetH = Math.max(120, Math.round(previewPlacement.targetH * scale));
            const drawW = Math.round(previewPlacement.drawW * scale);
            const drawH = Math.round(previewPlacement.drawH * scale);
            const left = Math.round(previewPlacement.x * scale);
            const bottom = Math.round(previewPlacement.y * scale);
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                  <span>
                    Target sheet preview ({paper.toUpperCase()} · {Math.round(previewPlacement.targetW)}×{Math.round(previewPlacement.targetH)} pt)
                  </span>
                  <PdfPageNavigator
                    page={currentPage}
                    pageCount={pageCount}
                    loading={pageLoading}
                    onChangePage={handlePageChange}
                  />
                </div>
                <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                  <div
                    style={{ width: `${sheetW}px`, height: `${sheetH}px` }}
                    className="relative bg-white border border-border rounded shadow-sm overflow-hidden"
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
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Target paper size</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(Object.keys(PDF_PAPER_DIMS_PT) as StandardPdfPaper[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={paper === p}
                    onClick={() => setPaper(p)}
                    className={`min-h-[42px] px-3 text-xs font-mono rounded border transition-colors ${
                      paper === p
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {PDF_PAPER_DIMS_PT[p].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">Orientation</span>
                  <HelpTooltip
                    label="How orientation works"
                    text="Auto keeps each page portrait or landscape as it is now. Choose Portrait or Landscape to force every page to match."
                  />
                </div>
                <div className="grid grid-cols-3 gap-1 rounded border border-border bg-card p-1">
                  {(['auto', 'portrait', 'landscape'] as const).map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={orientation === o}
                      onClick={() => setOrientation(o)}
                      className={`min-h-[36px] text-xs font-mono capitalize rounded-sm transition-colors ${
                        orientation === o
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">Scaling</span>
                  <HelpTooltip
                    label="Fit cleanly vs Fill page"
                    text="Fit cleanly keeps the whole page visible inside the target sheet. Fill page stretches to cover the whole sheet and crops overhanging edges."
                  />
                </div>
                <div className="grid grid-cols-2 gap-1 rounded border border-border bg-card p-1">
                  {([
                    { id: 'contain', label: 'Fit cleanly' },
                    { id: 'cover', label: 'Fill page' },
                  ] as const).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={fitMode === f.id}
                      onClick={() => setFitMode(f.id)}
                      className={`min-h-[36px] text-xs font-mono rounded-sm transition-colors ${
                        fitMode === f.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {fitMode === 'contain' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Padding</span>
                    <span className="font-semibold">{marginPt} pt</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={4}
                    value={marginPt}
                    onChange={(e) => setMarginPt(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>

            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => job.setError('')}
            />
          </div>

          {fitMode === 'cover' && (
            <WarningBanner message="Fill page covers the target sheet and crops overhanging edges. Check the sheet preview above before exporting." />
          )}

          <EstimatePanel
            items={[
              { label: 'Target sheet', value: `${Math.round(previewPlacement.targetW)}×${Math.round(previewPlacement.targetH)} pt` },
              { label: 'Paper', value: paper.toUpperCase() },
              { label: 'Target pages', value: `${resolvedScope.pages.length} of ${pageCount}` },
              { label: 'Mode', value: 'Lossless vector scale' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || Boolean(resolvedScope.error)}
              onClick={handleResize}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Scaling className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Resizing PDF...' : `Resize PDF to ${paper.toUpperCase()}`}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar status={job.statusText} progress={job.progress} onCancel={() => job.cancel()} />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Resized PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Resized PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ResizePdfTool;
