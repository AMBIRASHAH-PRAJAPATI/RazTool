import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Crop, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const MARGIN_PRESETS: { label: string; margins: PdfCropMarginsPct }[] = [
  { label: 'Reset (0%)', margins: { top: 0, right: 0, bottom: 0, left: 0 } },
  { label: 'Trim 5%', margins: { top: 5, right: 5, bottom: 5, left: 5 } },
  { label: 'Trim 10%', margins: { top: 10, right: 10, bottom: 10, left: 10 } },
  { label: 'Trim Header/Footer', margins: { top: 10, right: 3, bottom: 10, left: 3 } },
];

const CropPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [margins, setMargins] = useState<PdfCropMarginsPct>({
    top: 5,
    right: 5,
    bottom: 5,
    left: 5,
  });
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ croppedCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${margins.top}:${margins.right}:${margins.bottom}:${margins.left}:${JSON.stringify(pageScope)}`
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
      const info = await renderSinglePdfPagePreview(file, 1, 520);
      job.clearResult();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScope(createInitialPdfPageScope(info.pageCount));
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

  const previewCropPt = computePdfCropMarginsBox(0, 0, pageSizePt.w, pageSizePt.h, margins);

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };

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
            onResetSettings={() => setMargins({ top: 0, right: 0, bottom: 0, left: 0 })}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Interactive Draggable Margin Crop Overlay + Page Navigation */}
          {previewThumb.url && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>Drag crop handles on the page or tune sliders below</span>
                <PdfPageNavigator
                  page={currentPage}
                  pageCount={pageCount}
                  loading={pageLoading}
                  onChangePage={handlePageChange}
                />
              </div>
              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <div className="relative inline-block max-w-[360px] border border-border rounded overflow-hidden bg-white shadow-sm select-none">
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
                      const clampEdge = (pct: number) => Math.max(0, Math.min(45, pct));
                      setMargins({
                        left: clampEdge(Math.round(next.x / 10)),
                        top: clampEdge(Math.round(next.y / 10)),
                        right: clampEdge(Math.round((1000 - (next.x + next.w)) / 10)),
                        bottom: clampEdge(Math.round((1000 - (next.y + next.h)) / 10)),
                      });
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="flex flex-wrap gap-2">
              {MARGIN_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setMargins({ ...p.margins })}
                  className="min-h-[36px] px-3 text-xs font-mono rounded border border-border bg-card text-foreground hover:border-foreground/45 transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {([
                { key: 'top', label: 'Top margin' },
                { key: 'bottom', label: 'Bottom margin' },
                { key: 'left', label: 'Left margin' },
                { key: 'right', label: 'Right margin' },
              ] as const).map((side) => (
                <div key={side.key} className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">{side.label}</span>
                    <span className="font-semibold">{margins[side.key]}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={45}
                    step={1}
                    value={margins[side.key]}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setMargins((prev) => ({ ...prev, [side.key]: val }));
                    }}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              ))}
            </div>

            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => job.setError('')}
            />
          </div>

          <EstimatePanel
            items={[
              { label: 'Source box', value: `${pageSizePt.w}×${pageSizePt.h} pt` },
              {
                label: 'Cropped box',
                value: `${Math.round(previewCropPt.width)}×${Math.round(previewCropPt.height)} pt`,
              },
              { label: 'Target pages', value: `${resolvedScope.pages.length} of ${pageCount}` },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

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
