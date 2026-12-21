import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Hash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  computePdfPageNumberCoords,
  formatPageNumberLabel,
  hexToPdfRgb,
  type PdfPageCornerPosition,
  type PdfPageNumberFormat,
} from '@/lib/pdfLibHelpers';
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

const POSITIONS: { id: PdfPageCornerPosition; label: string }[] = [
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'top-left', label: 'Top Left' },
];

const PdfPageNumbersTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);

  const [position, setPosition] = useState<PdfPageCornerPosition>('bottom-center');
  const [format, setFormat] = useState<PdfPageNumberFormat>('of');
  const [prefix, setPrefix] = useState('');
  const [startFromPage, setStartFromPage] = useState(1);
  const [startNum, setStartNum] = useState(1);
  const [fontSizePt, setFontSizePt] = useState(11);
  const [marginPt, setMarginPt] = useState(24);
  const [colorHex, setColorHex] = useState('#141413');

  const job = useToolJob<{ numberedCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${position}:${format}:${prefix}:${startFromPage}:${startNum}:${fontSizePt}:${marginPt}:${colorHex}`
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
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setStartFromPage(1);
      setStartNum(1);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`);
    } finally {
      setInspecting(false);
    }
  };

  const numberedCount = Math.max(0, pageCount - Math.max(1, startFromPage) + 1);
  const sampleLabel = formatPageNumberLabel(
    startNum,
    startNum + Math.max(0, numberedCount - 1),
    format,
    prefix
  );

  const handleExport = async () => {
    if (!sourceFile || pageCount === 0) return;
    if (startFromPage > pageCount) {
      job.setError(`"Start numbering on page" (${startFromPage}) exceeds total pages (${pageCount}).`);
      return;
    }

    const base = stripExtension(sourceFile.name);
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${numberedCount} pages numbered`,
      filename: `${base}_numbered.pdf`,
      verifyKind: 'pdf',
      meta: { numberedCount },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF document...');
        setProgress(12);
        const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes);
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const pdfRgb = hexToPdfRgb(colorHex);
        const color = rgb(pdfRgb.r, pdfRgb.g, pdfRgb.b);

        const pages = doc.getPages();
        const firstIdx = Math.max(0, startFromPage - 1);
        const displayedTotal = startNum + Math.max(0, pages.length - firstIdx - 1);

        for (let i = firstIdx; i < pages.length; i++) {
          if (isCancelled()) throw new Error('Cancelled');
          const page = pages[i];
          const crop = page.getCropBox();
          const displayedNum = startNum + (i - firstIdx);
          const label = formatPageNumberLabel(displayedNum, displayedTotal, format, prefix);
          const textW = font.widthOfTextAtSize(label, fontSizePt);
          const coords = computePdfPageNumberCoords(
            crop.width,
            crop.height,
            position,
            marginPt,
            textW,
            fontSizePt
          );

          page.drawText(label, {
            x: crop.x + coords.x,
            y: crop.y + coords.y,
            size: fontSizePt,
            font,
            color,
          });
          setProgress(15 + Math.round(((i + 1) / pages.length) * 75));
        }

        setStatus('Saving numbered PDF...');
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
          title="Drop a PDF to add custom page numbers"
          formatsLabel="PDF · Vector text preserved losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Reading PDF dimensions..." progress={null} />}
      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${pageSizePt.w}×${pageSizePt.h} pt`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Live Position Preview */}
          {previewThumb.url && (
            <div className="flex justify-center bg-secondary/40 rounded-md p-4">
              <div className="relative inline-block max-w-[260px] border border-border rounded overflow-hidden bg-white shadow-sm">
                <img src={previewThumb.url} alt="Page number placement preview" className="w-full h-auto block" />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 p-3 flex ${
                    position.startsWith('top-') ? 'items-start' : 'items-end'
                  } ${
                    position.endsWith('-left')
                      ? 'justify-start'
                      : position.endsWith('-right')
                        ? 'justify-end'
                        : 'justify-center'
                  }`}
                >
                  <span
                    style={{ color: colorHex }}
                    className="font-mono font-semibold text-[11px] bg-white/85 px-1.5 py-0.5 rounded shadow-xs"
                  >
                    {sampleLabel}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Position</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {POSITIONS.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    aria-pressed={position === pos.id}
                    onClick={() => setPosition(pos.id)}
                    className={`min-h-[38px] px-3 text-xs font-mono rounded border transition-colors ${
                      position === pos.id
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <span className="text-xs font-mono text-muted-foreground block">Format</span>
                <div className="grid grid-cols-3 gap-1 rounded border border-border bg-card p-1">
                  {([
                    { id: 'number', label: '1' },
                    { id: 'of', label: '1 of N' },
                    { id: 'page', label: 'Page 1' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={format === opt.id}
                      onClick={() => setFormat(opt.id)}
                      className={`min-h-[36px] text-xs font-mono rounded-sm transition-colors ${
                        format === opt.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Optional prefix</label>
                <input
                  type="text"
                  maxLength={24}
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="e.g. Draft ·"
                  className="w-full h-11 px-3 text-xs font-mono bg-card border border-border rounded-md"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Page number color"
                    value={colorHex}
                    onChange={(e) => setColorHex(e.target.value)}
                    className="h-11 w-14 p-1 bg-card border border-border rounded-md cursor-pointer"
                  />
                  <span className="text-xs font-mono font-semibold">{colorHex.toUpperCase()}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Start on page</label>
                <input
                  type="number"
                  min={1}
                  max={pageCount}
                  value={startFromPage}
                  onChange={(e) => setStartFromPage(Math.max(1, Math.min(pageCount, parseInt(e.target.value, 10) || 1)))}
                  className="w-full h-10 px-2.5 text-sm font-mono bg-card border border-border rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Start number</label>
                <input
                  type="number"
                  min={1}
                  max={9999}
                  value={startNum}
                  onChange={(e) => setStartNum(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full h-10 px-2.5 text-sm font-mono bg-card border border-border rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Font ({fontSizePt}pt)</label>
                <input
                  type="range"
                  min={8}
                  max={20}
                  value={fontSizePt}
                  onChange={(e) => setFontSizePt(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer mt-2"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Margin ({marginPt}pt)</label>
                <input
                  type="range"
                  min={12}
                  max={56}
                  step={2}
                  value={marginPt}
                  onChange={(e) => setMarginPt(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer mt-2"
                />
              </div>
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Pages numbered', value: `${numberedCount} of ${pageCount}` },
              { label: 'First label', value: sampleLabel },
              { label: 'Position', value: position },
              { label: 'Output', value: 'Lossless PDF' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
              onClick={handleExport}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Hash className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Adding Numbers...' : 'Add Page Numbers & Export'}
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
              Download Numbered PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfPageNumbersTool;
