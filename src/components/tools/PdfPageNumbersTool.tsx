import { useEffect, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Hash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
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
import { PdfOutputPreview, PdfPageNavigator } from './PdfPreviewBar';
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
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [position, setPosition] = useState<PdfPageCornerPosition>('bottom-center');
  const [format, setFormat] = useState<PdfPageNumberFormat>('of');
  const [prefix, setPrefix] = useState('');
  const [pageScopeMode, setPageScopeMode] = useState<'all' | 'custom'>('all');
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(1);
  const [startNum, setStartNum] = useState(1);
  const [fontSizePt, setFontSizePt] = useState(5);
  const [fontDraft, setFontDraft] = useState<string | null>(null);
  const [marginPt, setMarginPt] = useState(0);
  const [colorHex, setColorHex] = useState('#141413');

  const job = useToolJob<{ numberedCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${position}:${format}:${prefix}:${pageScopeMode}:${rangeStart}:${rangeEnd}:${startNum}:${fontSizePt}:${marginPt}:${colorHex}`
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
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScopeMode('all');
      setRangeStart(1);
      setRangeEnd(info.pageCount);
      setStartNum(1);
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
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 520);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Keep prior preview if transient decode error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const handlePreviewZoneClick = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = (e.clientX - rect.left) / rect.width;
    const yRatio = (e.clientY - rect.top) / rect.height;
    const vert = yRatio < 0.5 ? 'top' : 'bottom';
    const horiz = xRatio < 0.33 ? 'left' : xRatio > 0.67 ? 'right' : 'center';
    setPosition(`${vert}-${horiz}` as PdfPageCornerPosition);
  };

  const effectiveStart = pageScopeMode === 'all' ? 1 : rangeStart;
  const effectiveEnd = pageScopeMode === 'all' ? pageCount : rangeEnd;
  const rangeError =
    pageScopeMode === 'custom' && pageCount > 0
      ? rangeStart < 1 || rangeEnd > pageCount
        ? `Start (>= 1) and End (<= ${pageCount}) must be within document pages.`
        : pageCount > 1 && rangeStart >= rangeEnd
          ? `Start page (${rangeStart}) must be strictly less than End page (${rangeEnd}).`
          : rangeStart > rangeEnd
            ? `Start page (${rangeStart}) cannot exceed End page (${rangeEnd}).`
            : ''
      : '';

  const numberedCount = rangeError ? 0 : Math.max(0, effectiveEnd - effectiveStart + 1);
  const previewTotal = Math.max(1, numberedCount);
  const sampleLabel = formatPageNumberLabel(
    startNum,
    previewTotal,
    format,
    prefix
  );
  const activePageSkipped = currentPage < effectiveStart || currentPage > effectiveEnd;
  const activePageLabel = activePageSkipped
    ? `Skipped (range: p.${effectiveStart}–${effectiveEnd})`
    : formatPageNumberLabel(startNum + (currentPage - effectiveStart), previewTotal, format, prefix);

  const handleExport = async () => {
    if (!sourceFile || pageCount === 0) return;
    if (rangeError) {
      job.setError(rangeError);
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
        const firstIdx = Math.max(0, effectiveStart - 1);
        const lastIdx = Math.min(pages.length - 1, effectiveEnd - 1);
        const displayedTotal = Math.max(1, lastIdx - firstIdx + 1);

        for (let i = firstIdx; i <= lastIdx; i++) {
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
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${pageSizePt.w}×${pageSizePt.h} pt`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Interactive Position Preview + Page Switcher */}
          {previewThumb.url && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>Click top/bottom zone on page to snap number placement</span>
                <PdfPageNavigator
                  page={currentPage}
                  pageCount={pageCount}
                  loading={pageLoading}
                  onChangePage={handlePageChange}
                />
              </div>
              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <div
                  onPointerDown={handlePreviewZoneClick}
                  className="relative inline-block max-w-[300px] border border-border rounded overflow-hidden bg-white shadow-sm cursor-pointer select-none"
                >
                  <img src={previewThumb.url} alt={`PDF page ${currentPage} number preview`} className="w-full h-auto block" />
                  <div
                    aria-hidden="true"
                    style={{ padding: `${Math.max(2, Math.round((marginPt / 595) * 280))}px` }}
                    className={`pointer-events-none absolute inset-0 flex ${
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
                      style={{
                        color: activePageSkipped ? '#78716c' : colorHex,
                        fontSize: `${Math.max(4, fontSizePt)}px`,
                      }}
                      className={`font-mono font-semibold bg-white/90 px-1.5 py-0.5 rounded shadow-xs border ${
                        activePageSkipped ? 'border-dashed border-border italic' : 'border-primary/40'
                      }`}
                    >
                      {activePageLabel}
                    </span>
                  </div>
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
                    { id: 'page', label: 'Page 1 of N' },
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

            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-muted-foreground">Pages to number</span>
                <div className="grid grid-cols-2 rounded border border-border bg-card p-1">
                  {([
                    { id: 'all', label: `All (${pageCount})` },
                    { id: 'custom', label: 'Custom (Start & End)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={pageScopeMode === opt.id}
                      onClick={() => {
                        setPageScopeMode(opt.id);
                        setRangeStart(1);
                        setRangeEnd(pageCount);
                        job.setError('');
                      }}
                      className={`min-h-[34px] px-2.5 text-xs font-mono rounded-sm transition-colors ${
                        pageScopeMode === opt.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {pageScopeMode === 'custom' && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono text-muted-foreground block">
                    Enter Start (&ge; 1) strictly less than End (&le; {pageCount}):
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-mono text-muted-foreground block">
                        Start page (&ge; 1)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={pageCount}
                        value={rangeStart}
                        onChange={(e) => setRangeStart(parseInt(e.target.value, 10) || 1)}
                        className="w-full h-10 px-2.5 text-sm font-mono bg-card border border-border rounded-md"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-mono text-muted-foreground block">
                        End page (&le; {pageCount})
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={pageCount}
                        value={rangeEnd}
                        onChange={(e) => setRangeEnd(parseInt(e.target.value, 10) || pageCount)}
                        className="w-full h-10 px-2.5 text-sm font-mono bg-card border border-border rounded-md"
                      />
                    </div>
                  </div>
                  {rangeError && (
                    <p role="alert" className="text-xs font-mono font-medium text-destructive bg-destructive/10 border border-destructive/30 rounded px-2.5 py-1.5">
                      {rangeError}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">Start number</label>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={startNum}
                    onChange={(e) => setStartNum(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full h-11 px-2.5 text-sm font-mono bg-card border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <label htmlFor="pdf-page-num-font" className="text-xs font-mono text-muted-foreground">
                      Font size (pt)
                    </label>
                    <HelpTooltip
                      label="Font size limits"
                      text="Supports 4 pt to 72 pt page numbers."
                    />
                  </div>
                  <input
                    id="pdf-page-num-font"
                    type="number"
                    min={4}
                    max={72}
                    value={fontDraft ?? fontSizePt}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setFontDraft(raw);
                      const parsed = parseInt(raw, 10);
                      if (Number.isFinite(parsed) && parsed >= 1) {
                        setFontSizePt(Math.max(1, Math.min(72, parsed)));
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseInt(fontDraft ?? '', 10);
                      setFontDraft(null);
                      setFontSizePt(
                        Math.max(4, Math.min(72, Number.isFinite(parsed) ? parsed : fontSizePt))
                      );
                    }}
                    className="w-full h-11 px-2.5 text-sm font-mono bg-card border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">Margin ({marginPt}pt)</label>
                  <input
                    type="range"
                    min={0}
                    max={56}
                    step={2}
                    value={marginPt}
                    onChange={(e) => setMarginPt(parseInt(e.target.value, 10))}
                    className="w-full accent-lime-600 cursor-pointer my-3"
                  />
                </div>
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
              disabled={job.processing || Boolean(rangeError)}
              onClick={handleExport}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Hash className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Adding Numbers...' : 'Add Page Numbers & Export'}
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
          <PdfOutputPreview blob={job.snapshot.blob} label="Numbered PDF preview" />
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
