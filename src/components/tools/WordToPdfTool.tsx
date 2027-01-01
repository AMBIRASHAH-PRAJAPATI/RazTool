import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import {
  WORD_PAPER_DIMS,
  parseDocxFile,
  renderWordBlocksToPdf,
  validateDocxFile,
  type ParsedWordDocument,
  type WordPdfMarginPreset,
  type WordPdfPaper,
} from '@/lib/wordToPdfUtils';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ProcessingStatusBar,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const WordToPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [parsedDoc, setParsedDoc] = useState<ParsedWordDocument | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [paper, setPaper] = useState<WordPdfPaper>('a4');
  const [margin, setMargin] = useState<WordPdfMarginPreset>('normal');
  const [baseFontSize, setBaseFontSize] = useState<number>(11);
  const [includeImages, setIncludeImages] = useState(true);
  const [substitutedChars, setSubstitutedChars] = useState(0);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageCount, setPreviewPageCount] = useState(1);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewSubstituted, setPreviewSubstituted] = useState(0);
  const previewThumb = useObjectUrl();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const previewSeqRef = useRef(0);
  const cachedPdfRef = useRef<{
    key: string;
    bytes: Uint8Array;
    substitutedChars: number;
  } | null>(null);

  const job = useToolJob<{ pageCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${paper}:${margin}:${baseFontSize}:${includeImages}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [settingsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-render the actual PDF page preview whenever layout options or preview page change.
  useEffect(() => {
    if (!parsedDoc || !sourceFile) return;
    const seq = ++previewSeqRef.current;
    setPreviewLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        let built =
          cachedPdfRef.current && cachedPdfRef.current.key === settingsKey
            ? cachedPdfRef.current
            : null;
        if (!built) {
          const res = await renderWordBlocksToPdf(parsedDoc.blocks, {
            paper,
            margin,
            baseFontSize,
            includeImages,
          });
          if (previewSeqRef.current !== seq) return;
          built = {
            key: settingsKey,
            bytes: res.bytes,
            substitutedChars: res.substitutedChars,
          };
          cachedPdfRef.current = built;
        }
        const pdfBlob = new Blob([new Uint8Array(built.bytes)], { type: 'application/pdf' });
        const rendered = await renderSinglePdfPagePreview(pdfBlob, previewPage, 620);
        if (previewSeqRef.current !== seq) {
          if (rendered.thumbUrl) URL.revokeObjectURL(rendered.thumbUrl);
          return;
        }
        setPreviewPageCount(rendered.pageCount);
        setPreviewSubstituted(built.substitutedChars);
        if (previewPage > rendered.pageCount) {
          setPreviewPage(rendered.pageCount);
        }
        previewThumb.setUrl(rendered.thumbUrl);
      } catch {
        // Keep previous preview visible if transient render fails.
      } finally {
        if (previewSeqRef.current === seq) setPreviewLoading(false);
      }
    }, 100);

    return () => {
      window.clearTimeout(timer);
    };
  }, [parsedDoc, sourceFile, paper, margin, baseFontSize, includeImages, previewPage, settingsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFileSelected = async (file: File) => {
    job.setError('');
    const validationErr = await validateDocxFile(file);
    if (validationErr) {
      job.setError(`"${file.name}": ${validationErr}`);
      return;
    }

    setInspecting(true);
    try {
      const doc = await parseDocxFile(file);
      previewSeqRef.current += 1;
      cachedPdfRef.current = null;
      previewThumb.clear();
      job.clearResult();
      setSourceFile(file);
      setParsedDoc(doc);
      setPreviewPage(1);
      setPreviewPageCount(1);
      setPreviewSubstituted(0);
    } catch (err) {
      job.setError(
        err instanceof Error
          ? `"${file.name}": Could not read Word file (${err.message}).`
          : `"${file.name}": Failed to parse .docx file.`
      );
    } finally {
      setInspecting(false);
    }
  };

  const handleReset = () => {
    previewSeqRef.current += 1;
    cachedPdfRef.current = null;
    previewThumb.clear();
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setParsedDoc(null);
    setPreviewPage(1);
    setPreviewPageCount(1);
    setPreviewSubstituted(0);
  };

  const handleConvert = async () => {
    if (!sourceFile || !parsedDoc) return;
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: 'PDF DOCUMENT',
      filename: `${base}.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: previewPageCount },
      execute: async ({ isCancelled, setStatus, setProgress }) => {
        setStatus('Laying out Word document onto PDF pages...');
        setProgress(25);
        const cached = cachedPdfRef.current;
        const result =
          cached && cached.key === settingsKey
            ? cached
            : await renderWordBlocksToPdf(
                parsedDoc.blocks,
                { paper, margin, baseFontSize, includeImages },
                (pct) => {
                  if (!isCancelled()) setProgress(pct);
                }
              );
        if (isCancelled()) throw new Error('Processing cancelled.');
        setSubstitutedChars(result.substitutedChars);
        return new Blob([new Uint8Array(result.bytes)], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount =
    (paper !== 'a4' ? 1 : 0) +
    (margin !== 'normal' ? 1 : 0) +
    (baseFontSize !== 11 ? 1 : 0) +
    (!includeImages ? 1 : 0);

  const customizeFields = parsedDoc ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">Paper size</span>
            <HelpTooltip
              label="About paper size"
              text="A4 is standard outside North America. US Letter is standard in the US and Canada."
            />
          </div>
          <SegmentedControl
            value={paper}
            onValueChange={setPaper}
            ariaLabel="Paper size"
            size="sm"
            options={[
              { value: 'a4', label: WORD_PAPER_DIMS.a4.label },
              { value: 'letter', label: WORD_PAPER_DIMS.letter.label },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">Page margins</span>
            <HelpTooltip
              label="About page margins"
              text="Controls blank space around your text and tables on each PDF page."
            />
          </div>
          <SegmentedControl
            value={margin}
            onValueChange={setMargin}
            ariaLabel="Page margins"
            size="sm"
            options={[
              { value: 'narrow', label: 'Narrow' },
              { value: 'normal', label: 'Normal' },
              { value: 'wide', label: 'Wide' },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-border-subtle">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <label htmlFor="word-base-font-size" className="text-xs font-semibold text-foreground">
              Body font size
            </label>
            <HelpTooltip
              label="About body font size"
              text="Supports 6 pt to 36 pt. Headings scale automatically above this base size."
            />
          </div>
          <NumberField
            id="word-base-font-size"
            value={baseFontSize}
            onValueChange={setBaseFontSize}
            min={6}
            max={36}
            step={1}
            unit="pt"
            ariaLabel="Body font size"
            disabled={job.processing}
          />
        </div>

        {parsedDoc.imageCount > 0 && (
          <label
            htmlFor="word-include-images"
            className="flex items-center gap-2.5 min-h-[40px] text-sm text-foreground cursor-pointer"
          >
            <Checkbox
              id="word-include-images"
              checked={includeImages}
              disabled={job.processing}
              onCheckedChange={(checked) => setIncludeImages(checked === true)}
            />
            <span>Include images ({parsedDoc.imageCount})</span>
          </label>
        )}
      </div>

      {modifiedCount > 0 && (
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setPaper('a4');
              setMargin('normal');
              setBaseFontSize(11);
              setIncludeImages(true);
            }}
          >
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && !inspecting && (
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            title="Drop a Word file (.docx) to convert to PDF"
            formatsHint="DOCX · text, tables, and images stay local"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {inspecting && <ProcessingStatusBar status="Reading .docx structure locally..." progress={null} />}

      {sourceFile && parsedDoc && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {parsedDoc.wordCount.toLocaleString()} words · {previewPageCount}p
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace document">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace document"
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
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="word-to-pdf-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing}
                    onClick={handleConvert}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <FileText className="size-4" />}
                    Convert to PDF
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="word-to-pdf-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize PDF layout"
                description="Choose paper size, margins, font size, and images."
              >
                {customizeFields}
              </AppDrawer>
            )}

            {/* Live PDF preview stage */}
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground font-mono">
                  {WORD_PAPER_DIMS[paper].label} · {margin} · {baseFontSize} pt
                </span>
                {previewPageCount > 0 && (
                  <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                    {Math.min(previewPage, previewPageCount)} / {previewPageCount}
                  </span>
                )}
              </div>

              <div className="relative bg-surface-sunken rounded-lg min-h-[340px] max-h-[480px] flex items-center justify-center px-12 sm:px-14 py-5 overflow-hidden">
                {previewPageCount > 1 && (
                  <button
                    type="button"
                    disabled={previewLoading || previewPage <= 1}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ChevronLeft className="size-4 sm:size-5" />
                  </button>
                )}
                {previewThumb.url ? (
                  <img
                    src={previewThumb.url}
                    alt={`Live preview page ${previewPage} of ${sourceFile.name}`}
                    className={`max-h-[440px] w-auto object-contain rounded shadow-sm border border-border bg-white transition-opacity ${
                      previewLoading ? 'opacity-60' : 'opacity-100'
                    }`}
                  />
                ) : (
                  <span className="text-xs font-mono text-muted-foreground">
                    Rendering live PDF page...
                  </span>
                )}
                {previewPageCount > 1 && (
                  <button
                    type="button"
                    disabled={previewLoading || previewPage >= previewPageCount}
                    onClick={() => setPreviewPage((p) => Math.min(previewPageCount, p + 1))}
                    aria-label="Next page"
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ChevronRight className="size-4 sm:size-5" />
                  </button>
                )}
              </div>

              {(previewSubstituted > 0 || parsedDoc.warnings.length > 0) && (
                <div className="space-y-1">
                  {previewSubstituted > 0 && (
                    <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                      <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                      <span>
                        {previewSubstituted} unsupported symbols or non-Latin characters display as ? in standard PDF fonts.
                      </span>
                    </p>
                  )}
                  {parsedDoc.warnings.length > 0 && (
                    <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                      <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                      <span>
                        {parsedDoc.warnings[0]}
                        {parsedDoc.warnings.length > 1 ? ` (+${parsedDoc.warnings.length - 1} more)` : ''}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Layout changed. Convert again to update the download.
                </p>
              )}
              {job.error && <ToolErrorBanner message={job.error} onRetry={handleConvert} />}
            </div>
          </div>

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
                <ActionTooltip label="Download PDF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download PDF"
                    onClick={handleDownload}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {substitutedChars > 0 && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>
                    {substitutedChars} non-Latin characters or symbols could not fit built-in PDF fonts and were shown as ?.
                  </span>
                </p>
              )}
              <PdfOutputPreview blob={job.snapshot.blob} label="Converted PDF preview" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Converting to PDF…'}
            progress={job.progress}
            stage="process"
            detail={`Building ${previewPageCount} ${previewPageCount === 1 ? 'page' : 'pages'}`}
            onCancel={() => {
              job.cancel();
              toast.info('Conversion cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default WordToPdfTool;
