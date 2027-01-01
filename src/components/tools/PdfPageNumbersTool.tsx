import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  Hash,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumberField } from '@/components/ui/number-field';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { ColorPicker } from '@/components/ui/color-picker';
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
  computePdfPageNumberCoords,
  formatPageNumberLabel,
  hexToPdfRgb,
  type PdfPageCornerPosition,
  type PdfPageNumberFormat,
} from '@/lib/pdfLibHelpers';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';

const POSITIONS: { id: PdfPageCornerPosition; label: string }[] = [
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'top-left', label: 'Top Left' },
];

const DEFAULT_POSITION: PdfPageCornerPosition = 'bottom-center';
const DEFAULT_FORMAT: PdfPageNumberFormat = 'of';
const DEFAULT_FONT_SIZE = 10;
const DEFAULT_MARGIN = 18;
const DEFAULT_COLOR = '#141413';

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const PdfPageNumbersTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [position, setPosition] = useState<PdfPageCornerPosition>(DEFAULT_POSITION);
  const [format, setFormat] = useState<PdfPageNumberFormat>(DEFAULT_FORMAT);
  const [prefix, setPrefix] = useState('');
  const [pageScopeMode, setPageScopeMode] = useState<'all' | 'custom'>('all');
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(1);
  const [startNum, setStartNum] = useState(1);
  const [fontSizePt, setFontSizePt] = useState(DEFAULT_FONT_SIZE);
  const [marginPt, setMarginPt] = useState(DEFAULT_MARGIN);
  const [colorHex, setColorHex] = useState(DEFAULT_COLOR);

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);

  const job = useToolJob<{ numberedCount: number }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${position}:${format}:${prefix}:${pageScopeMode}:${rangeStart}:${rangeEnd}:${startNum}:${fontSizePt}:${marginPt}:${colorHex}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (position !== DEFAULT_POSITION) n += 1;
    if (format !== DEFAULT_FORMAT) n += 1;
    if (prefix.trim()) n += 1;
    if (pageScopeMode !== 'all') n += 1;
    if (startNum !== 1) n += 1;
    if (fontSizePt !== DEFAULT_FONT_SIZE) n += 1;
    if (marginPt !== DEFAULT_MARGIN) n += 1;
    if (colorHex.toLowerCase() !== DEFAULT_COLOR.toLowerCase()) n += 1;
    return n;
  }, [position, format, prefix, pageScopeMode, startNum, fontSizePt, marginPt, colorHex]);

  const busy = job.processing || inspecting;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      job.setError(msg);
      toast.error(msg, { id: 'pagenum-error' });
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 560);
      job.clearResult();
      toast.dismiss('pagenum-error');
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
      const msg = `"${file.name}" could not be read. Encrypted or corrupted PDFs are not supported.`;
      job.setError(msg);
      toast.error(msg, { id: 'pagenum-error' });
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
        ? `Start (≥ 1) and End (≤ ${pageCount}) must be within document pages.`
        : pageCount > 1 && rangeStart >= rangeEnd
          ? `Start page (${rangeStart}) must be less than End page (${rangeEnd}).`
          : rangeStart > rangeEnd
            ? `Start page (${rangeStart}) cannot exceed End page (${rangeEnd}).`
            : ''
      : '';

  const numberedCount = rangeError ? 0 : Math.max(0, effectiveEnd - effectiveStart + 1);
  const previewTotal = Math.max(1, numberedCount);
  const activePageSkipped = currentPage < effectiveStart || currentPage > effectiveEnd;
  const activePageLabel = activePageSkipped
    ? `Skipped (p.${effectiveStart}–${effectiveEnd})`
    : formatPageNumberLabel(startNum + (currentPage - effectiveStart), previewTotal, format, prefix);

  const handleExport = async () => {
    if (!sourceFile || pageCount === 0) return;
    if (rangeError) {
      job.setError(rangeError);
      setCustomizeOpen(true);
      toast.error(rangeError, { id: 'pagenum-error' });
      return;
    }

    const base = stripExtension(sourceFile.name);
    setProcessingStage('engine');

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${plural(numberedCount, 'page')} numbered`,
      filename: `${base}_numbered.pdf`,
      verifyKind: 'pdf',
      meta: { numberedCount },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        setStatus('Loading PDF document…');
        setProgress(12);
        const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes);
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const pdfRgb = hexToPdfRgb(colorHex);
        const color = rgb(pdfRgb.r, pdfRgb.g, pdfRgb.b);

        setProcessingStage('process');
        const pages = doc.getPages();
        const firstIdx = Math.max(0, effectiveStart - 1);
        const lastIdx = Math.min(pages.length - 1, effectiveEnd - 1);
        const displayedTotal = Math.max(1, lastIdx - firstIdx + 1);

        for (let i = firstIdx; i <= lastIdx; i++) {
          if (isCancelled()) throw new Error('Processing cancelled.');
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

        setProcessingStage('verify');
        setStatus('Saving numbered PDF…');
        const outBytes = await doc.save();
        setProgress(100);
        return new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      },
    });

    if (snap) {
      toast.success(`Numbered ${plural(numberedCount, 'page')}`);
    }
  };

  const handleResetDefaults = () => {
    setPosition(DEFAULT_POSITION);
    setFormat(DEFAULT_FORMAT);
    setPrefix('');
    setPageScopeMode('all');
    setRangeStart(1);
    setRangeEnd(pageCount || 1);
    setStartNum(1);
    setFontSizePt(DEFAULT_FONT_SIZE);
    setMarginPt(DEFAULT_MARGIN);
    setColorHex(DEFAULT_COLOR);
    job.setError('');
    toast.info('Reset options to defaults');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    toast.dismiss('pagenum-error');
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
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Position</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {POSITIONS.map((pos) => (
              <button
                key={pos.id}
                type="button"
                aria-pressed={position === pos.id}
                onClick={() => setPosition(pos.id)}
                className={`min-h-[38px] px-2.5 text-xs font-medium rounded-md border transition-colors ${
                  position === pos.id
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-foreground-secondary border-border-control/55 hover:border-border-strong hover:text-foreground'
                }`}
              >
                {pos.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-foreground block">Label format</span>
            <SegmentedControl
              value={format}
              onValueChange={setFormat}
              ariaLabel="Page number format"
              size="sm"
              options={[
                { value: 'number', label: '1' },
                { value: 'of', label: '1 of N' },
                { value: 'page', label: 'Page 1 of N' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[140px] space-y-1">
              <label htmlFor="pagenum-prefix" className="text-xs font-semibold text-foreground block">
                Prefix
              </label>
              <Input
                id="pagenum-prefix"
                maxLength={24}
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="e.g. Draft ·"
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <span className="text-xs font-semibold text-foreground block">Color</span>
              <ColorPicker
                value={colorHex}
                onValueChange={setColorHex}
                ariaLabel="Page number color"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 items-start pt-3 border-t border-border-subtle">
        <div className="space-y-1.5 min-w-0">
          <label htmlFor="pagenum-start-num" className="text-xs font-semibold text-foreground block">
            Start number
          </label>
          <NumberField
            id="pagenum-start-num"
            value={startNum}
            min={1}
            max={9999}
            ariaLabel="Start number"
            disabled={busy}
            className="w-full"
            onValueChange={setStartNum}
          />
        </div>

        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-1">
            <label htmlFor="pdf-page-num-font" className="text-xs font-semibold text-foreground">
              Font size
            </label>
            <HelpTooltip label="Font size limits" text="Supports 4 pt to 72 pt page numbers." />
          </div>
          <NumberField
            id="pdf-page-num-font"
            value={fontSizePt}
            min={4}
            max={72}
            unit="pt"
            ariaLabel="Font size"
            disabled={busy}
            className="w-full"
            onValueChange={setFontSizePt}
          />
        </div>

        <div className="col-span-2 sm:col-span-1">
          <SliderField
            id="pagenum-margin"
            label="Margin"
            min={0}
            max={56}
            step={2}
            value={marginPt}
            unit=" pt"
            disabled={busy}
            onValueChange={setMarginPt}
          />
        </div>
      </div>

      <div className="space-y-2.5 pt-3 border-t border-border-subtle">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Pages to number</span>
          <SegmentedControl
            value={pageScopeMode}
            onValueChange={(m) => {
              setPageScopeMode(m);
              setRangeStart(1);
              setRangeEnd(pageCount);
              job.setError('');
            }}
            ariaLabel="Pages to number"
            size="sm"
            options={[
              { value: 'all', label: `All (${pageCount})` },
              { value: 'custom', label: 'Range' },
            ]}
          />
        </div>

        {pageScopeMode === 'custom' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="space-y-1">
                <span className="text-[11px] text-muted-foreground block">Start page</span>
                <NumberField
                  value={rangeStart}
                  min={1}
                  max={pageCount}
                  ariaLabel="Start page"
                  disabled={busy}
                  onValueChange={setRangeStart}
                />
              </div>
              <div className="space-y-1">
                <span className="text-[11px] text-muted-foreground block">End page</span>
                <NumberField
                  value={rangeEnd}
                  min={1}
                  max={pageCount}
                  ariaLabel="End page"
                  disabled={busy}
                  onValueChange={setRangeEnd}
                />
              </div>
            </div>
            {rangeError && (
              <p role="alert" className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive-ink">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span>{rangeError}</span>
              </p>
            )}
          </div>
        )}
      </div>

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
            title={inspecting ? 'Reading PDF dimensions…' : 'Drop a PDF file here or click to browse'}
            formatsHint="PDF · Vector text preserved"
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
                  {formatBytes(sourceFile.size)} · {plural(numberedCount, 'page')} · {position.replace('-', ' ')}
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
                  controlsId="pagenum-customize-panel"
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
                    ref={exportBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy || Boolean(rangeError)}
                    onClick={handleExport}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Hash className="size-4" />}
                    Add numbers
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="pagenum-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {(job.error || (job.snapshot && job.isStale) || (previewThumb.url && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-2.5">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Options changed. Apply again to refresh the download.
                  </p>
                )}

                {previewThumb.url && !hasFreshResult && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
                        <span className="truncate">Click page corner or center to snap placement</span>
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

                      <div
                        onPointerDown={handlePreviewZoneClick}
                        className="relative inline-block max-w-[300px] rounded-[3px] overflow-hidden bg-white shadow-[var(--shadow-bench)] cursor-pointer select-none"
                      >
                        <img
                          src={previewThumb.url}
                          alt={`PDF page ${currentPage} number preview`}
                          className="w-full h-auto block"
                        />
                        <div
                          aria-hidden="true"
                          style={{ padding: `${Math.max(4, Math.round((marginPt / Math.max(300, pageSizePt.w)) * 280))}px` }}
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
                              color: activePageSkipped ? undefined : colorHex,
                              fontSize: `${Math.max(9, Math.min(18, Math.round(fontSizePt * 0.8)))}px`,
                            }}
                            className={`font-mono font-semibold bg-white/92 px-1.5 py-0.5 rounded shadow-xs border ${
                              activePageSkipped
                                ? 'border-dashed border-border text-muted-foreground italic'
                                : 'border-primary/50'
                            }`}
                          >
                            {activePageLabel}
                          </span>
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
                        {job.snapshot.filename} · {plural(job.snapshot.meta?.numberedCount ?? numberedCount, 'page')} ·{' '}
                        {formatBytes(job.snapshot.size)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download numbered PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download numbered PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <PdfOutputPreview blob={job.snapshot.blob} label="Numbered PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Adding page numbers…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Numbering ${plural(numberedCount, 'page')} in your browser`}
            onCancel={() => {
              job.cancel();
              toast.info('Cancelled');
            }}
            returnFocusRef={exportBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize page numbers"
          description="Set position, format, font, margin, and page range."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default PdfPageNumbersTool;
