import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Crop, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import { computePdfCropMarginsBox, type PdfCropMarginsPct } from '@/lib/pdfLibHelpers';
import { parsePageRanges } from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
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
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);

  const [margins, setMargins] = useState<PdfCropMarginsPct>({
    top: 5,
    right: 5,
    bottom: 5,
    left: 5,
  });
  const [scope, setScope] = useState<'all' | 'range'>('all');
  const [rangeText, setRangeText] = useState('');

  const job = useToolJob<{ croppedCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${margins.top}:${margins.right}:${margins.bottom}:${margins.left}:${scope}:${rangeText}`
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
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setRangeText(`1-${info.pageCount}`);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`);
    } finally {
      setInspecting(false);
    }
  };

  const previewCropPt = computePdfCropMarginsBox(0, 0, pageSizePt.w, pageSizePt.h, margins);

  const handleCrop = async () => {
    if (!sourceFile) return;

    let targetPages: number[] = [];
    if (scope === 'all') {
      targetPages = Array.from({ length: pageCount }, (_, i) => i + 1);
    } else {
      const parsed = parsePageRanges(rangeText, pageCount);
      if (parsed.error) {
        job.setError(parsed.error);
        return;
      }
      targetPages = parsed.pages;
    }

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
      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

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

          {/* Live Margin Crop Overlay Preview */}
          {previewThumb.url && (
            <div className="flex justify-center bg-secondary/40 rounded-md p-4">
              <div className="relative inline-block max-w-[300px] border border-border rounded overflow-hidden bg-white shadow-sm">
                <img src={previewThumb.url} alt="PDF crop margin preview" className="w-full h-auto block" />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                >
                  {/* Shaded trimmed margins */}
                  <div
                    className="absolute top-0 left-0 right-0 bg-black/40"
                    style={{ height: `${margins.top}%` }}
                  />
                  <div
                    className="absolute bottom-0 left-0 right-0 bg-black/40"
                    style={{ height: `${margins.bottom}%` }}
                  />
                  <div
                    className="absolute left-0 bg-black/40"
                    style={{ top: `${margins.top}%`, bottom: `${margins.bottom}%`, width: `${margins.left}%` }}
                  />
                  <div
                    className="absolute right-0 bg-black/40"
                    style={{ top: `${margins.top}%`, bottom: `${margins.bottom}%`, width: `${margins.right}%` }}
                  />
                  {/* Active crop frame */}
                  <div
                    className="absolute border-2 border-primary"
                    style={{
                      top: `${margins.top}%`,
                      right: `${margins.right}%`,
                      bottom: `${margins.bottom}%`,
                      left: `${margins.left}%`,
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
                    max={40}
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

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-border/60">
              <div className="inline-flex rounded-md border border-border bg-card p-1 shrink-0">
                {([
                  { id: 'all', label: `All pages (${pageCount})` },
                  { id: 'range', label: 'Page range' },
                ] as const).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={scope === s.id}
                    onClick={() => setScope(s.id)}
                    className={`min-h-[36px] px-3 text-xs font-mono rounded-sm transition-colors ${
                      scope === s.id
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {scope === 'range' && (
                <input
                  type="text"
                  value={rangeText}
                  onChange={(e) => setRangeText(e.target.value)}
                  placeholder={`e.g. 1-3, ${pageCount}`}
                  className="flex-1 h-10 px-3 text-xs font-mono bg-card border border-border rounded-md"
                />
              )}
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Source box', value: `${pageSizePt.w}×${pageSizePt.h} pt` },
              {
                label: 'Cropped box',
                value: `${Math.round(previewCropPt.width)}×${Math.round(previewCropPt.height)} pt`,
              },
              { label: 'Target pages', value: scope === 'all' ? `All (${pageCount})` : rangeText || 'Custom' },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
              onClick={handleCrop}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Crop className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Cropping PDF...' : 'Crop & Export PDF'}
            </Button>
          </div>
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
