import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { AlertTriangle, Download, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import { useObjectUrl } from '@/lib/useObjectUrl';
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
import { PdfOutputPreview, PdfPageNavigator } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

const WordToPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [parsedDoc, setParsedDoc] = useState<ParsedWordDocument | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const [paper, setPaper] = useState<WordPdfPaper>('a4');
  const [margin, setMargin] = useState<WordPdfMarginPreset>('normal');
  const [baseFontSize, setBaseFontSize] = useState<number>(11);
  const [fontDraft, setFontDraft] = useState<string | null>(null);
  const [includeImages, setIncludeImages] = useState(true);
  const [substitutedChars, setSubstitutedChars] = useState(0);

  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageCount, setPreviewPageCount] = useState(1);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewSubstituted, setPreviewSubstituted] = useState(0);
  const previewThumb = useObjectUrl();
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
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <div className="space-y-3">
          <MediaDropzone
            kind="pdf"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            title="Drop a Word document (.docx) to convert to PDF"
            formatsLabel="DOCX · Selectable text and embedded images stay local"
            maxSizeLabel="Up to 50 MB · Best on clean headings, paragraphs, lists & tables"
            onFileSelected={handleFileSelected}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {inspecting && <ProcessingStatusBar status="Reading .docx structure locally..." progress={null} />}

      {sourceFile && parsedDoc && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${parsedDoc.wordCount.toLocaleString()} words · ${parsedDoc.imageCount} ${parsedDoc.imageCount === 1 ? 'image' : 'images'} · ${previewPageCount} ${previewPageCount === 1 ? 'PDF page' : 'PDF pages'}`}
            onReset={handleReset}
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onFileSelected={handleFileSelected}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Live Rendered PDF Page Preview */}
            <div className="lg:col-span-7 border border-border rounded-md bg-secondary/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>
                  Live PDF preview ({WORD_PAPER_DIMS[paper].label} · {margin} · {baseFontSize} pt)
                </span>
                <PdfPageNavigator
                  page={Math.min(previewPage, previewPageCount)}
                  pageCount={previewPageCount}
                  loading={previewLoading}
                  onChangePage={(p) => setPreviewPage(p)}
                />
              </div>
              <div className="bg-background border border-border rounded min-h-[340px] max-h-[440px] flex items-center justify-center p-3 overflow-hidden relative">
                {previewThumb.url ? (
                  <img
                    src={previewThumb.url}
                    alt={`Live preview page ${previewPage} of ${sourceFile.name}`}
                    className={`max-h-[410px] w-auto object-contain rounded shadow-sm border border-border transition-opacity ${
                      previewLoading ? 'opacity-60' : 'opacity-100'
                    }`}
                  />
                ) : (
                  <span className="text-xs font-mono text-muted-foreground">
                    Rendering live PDF page...
                  </span>
                )}
              </div>
              {previewSubstituted > 0 && (
                <p className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                  {previewSubstituted} unsupported symbols or non-Latin characters display as ? in standard PDF fonts.
                </p>
              )}
            </div>

            {/* Layout Options */}
            <div className="lg:col-span-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-foreground">Paper size</span>
                  <HelpTooltip
                    label="About paper size"
                    text="A4 is standard outside North America. US Letter is standard in the US and Canada."
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-background p-1">
                  {(['a4', 'letter'] as WordPdfPaper[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={paper === p}
                      disabled={job.processing}
                      onClick={() => setPaper(p)}
                      className={`min-h-[44px] px-3 text-xs font-mono rounded-sm transition-colors ${
                        paper === p
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {WORD_PAPER_DIMS[p].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-foreground">Page margins</span>
                  <HelpTooltip
                    label="About page margins"
                    text="Controls blank space around your text and tables on each PDF page."
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 rounded-md border border-border bg-background p-1">
                  {(['narrow', 'normal', 'wide'] as WordPdfMarginPreset[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={margin === m}
                      disabled={job.processing}
                      onClick={() => setMargin(m)}
                      className={`min-h-[44px] px-2 text-xs font-mono rounded-sm capitalize transition-colors ${
                        margin === m
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="word-base-font-size" className="text-sm font-medium text-foreground">
                    Body font size (pt)
                  </label>
                  <HelpTooltip
                    label="About body font size"
                    text="Supports 6 pt to 36 pt. Headings scale automatically above this base size."
                  />
                </div>
                <input
                  id="word-base-font-size"
                  type="number"
                  min={6}
                  max={36}
                  disabled={job.processing}
                  value={fontDraft ?? baseFontSize}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setFontDraft(raw);
                    const parsed = parseInt(raw, 10);
                    if (Number.isFinite(parsed) && parsed >= 1) {
                      setBaseFontSize(Math.max(1, Math.min(36, parsed)));
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(fontDraft ?? '', 10);
                    setFontDraft(null);
                    setBaseFontSize(
                      Math.max(6, Math.min(36, Number.isFinite(parsed) ? parsed : baseFontSize))
                    );
                  }}
                  className="w-full h-11 px-3 text-sm font-mono bg-background border border-border rounded-md"
                />
              </div>

              {parsedDoc.imageCount > 0 && (
                <label className="flex items-center gap-2.5 min-h-[44px] px-3 rounded-md border border-border bg-background text-sm text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeImages}
                    disabled={job.processing}
                    onChange={(e) => setIncludeImages(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Include embedded images ({parsedDoc.imageCount})</span>
                </label>
              )}

              <p className="text-xs text-muted-foreground leading-relaxed">
                Cleanly converts headings, paragraphs, lists, simple tables, and photos. Complex multi-column layouts, headers/footers, and charts may look different from desktop Word.
              </p>
            </div>
          </div>

          {parsedDoc.warnings.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Document notes: {parsedDoc.warnings[0]}
                {parsedDoc.warnings.length > 1 ? ` (+${parsedDoc.warnings.length - 1} more)` : ''}
              </span>
            </div>
          )}

          {job.processing && (
            <ProcessingStatusBar
              status={job.statusText || 'Converting to PDF...'}
              progress={job.progress}
              onCancel={() => job.cancel()}
            />
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
              onClick={handleConvert}
              className="w-full sm:w-auto min-h-[44px] font-semibold"
            >
              <FileText className="w-4 h-4 mr-2" />
              {job.processing ? 'Creating PDF...' : 'Convert Word to PDF'}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={handleConvert} />}
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
            resetLabel="Convert another document"
          />
          {substitutedChars > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {substitutedChars} non-Latin characters or symbols could not fit built-in PDF fonts and were shown as ?.
              </span>
            </div>
          )}
          <PdfOutputPreview blob={job.snapshot.blob} label="Converted PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-2" />
              Download PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WordToPdfTool;
