import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Languages, ScanText, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import { createInitialPdfPageScope, type PdfPageScopeState } from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import {
  MAX_OCR_PDF_PAGES,
  OCR_LANGUAGES,
  resolveOcrPdfPages,
  runOcrOnSource,
  validateOcrFileWithSignature,
  type OcrFileKind,
  type OcrRunResult,
} from '@/lib/ocrUtils';
import { PdfPageScopeSelector } from './PdfPreviewBar';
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

const OcrTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [fileKind, setFileKind] = useState<OcrFileKind>('image');
  const [fileVersion, setFileVersion] = useState(0);
  const [pdfPageCount, setPdfPageCount] = useState(1);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));
  const [language, setLanguage] = useState('eng');
  const [includeHeaders, setIncludeHeaders] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<OcrRunResult | null>(null);
  const [resultKey, setResultKey] = useState('');

  const previewUrl = useObjectUrl();
  const seqRef = useRef(0);
  const abortFnRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    return () => {
      seqRef.current += 1;
      void abortFnRef.current?.();
    };
  }, []);

  const resolvedScope = useMemo(
    () =>
      fileKind === 'pdf' && sourceFile
        ? resolveOcrPdfPages(pageScope, pdfPageCount)
        : { pages: [1], summary: 'Full image', error: undefined },
    [fileKind, sourceFile, pageScope, pdfPageCount]
  );
  const rangeError = resolvedScope.error ?? null;
  const settingsKey = `${fileVersion}:${language}:${fileKind === 'pdf' ? resolvedScope.pages.join(',') : '1'}`;
  const isStale = Boolean(result && resultKey !== settingsKey);

  const handleFileSelected = async (file: File) => {
    setError('');
    try {
      const check = await validateOcrFileWithSignature(file);
      if ('error' in check) {
        setError(check.error);
        return;
      }

      if (check.kind === 'pdf') {
        const preview = await renderSinglePdfPagePreview(file, 1, 520);
        setSourceFile(file);
        setFileKind('pdf');
        setPdfPageCount(preview.pageCount);
        setPageScope(
          preview.pageCount > MAX_OCR_PDF_PAGES
            ? { mode: 'custom', selectedPages: [], customText: `1-${MAX_OCR_PDF_PAGES}` }
            : createInitialPdfPageScope(preview.pageCount)
        );
        previewUrl.setUrl(preview.thumbUrl);
      } else {
        setSourceFile(file);
        setFileKind('image');
        setPdfPageCount(1);
        setPageScope(createInitialPdfPageScope(1));
        previewUrl.setFromBlob(file);
      }

      setFileVersion((v) => v + 1);
      setResult(null);
      setResultKey('');
      setSearchQuery('');
      setCopied(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('password')) {
        setError('This PDF is password-protected. Unlock it with Unlock PDF before running OCR.');
      } else {
        setError(`"${file.name}" could not be loaded cleanly. Check that the file is not corrupted.`);
      }
    }
  };

  const handleReset = () => {
    seqRef.current += 1;
    void abortFnRef.current?.();
    abortFnRef.current = null;
    setProcessing(false);
    setProgress(null);
    setStatusText('');
    setSourceFile(null);
    setFileKind('image');
    setPdfPageCount(1);
    setPageScope(createInitialPdfPageScope(1));
    setResult(null);
    setResultKey('');
    setSearchQuery('');
    setError('');
    setCopied(false);
    previewUrl.clear();
  };

  const handleCancel = async () => {
    seqRef.current += 1;
    const abortFn = abortFnRef.current;
    abortFnRef.current = null;
    setProcessing(false);
    setProgress(null);
    setStatusText('');
    if (abortFn) {
      await abortFn();
    }
    setError('OCR cancelled. Worker closed cleanly.');
  };

  const handleRunOcr = async () => {
    if (!sourceFile || rangeError) return;
    const currentSeq = ++seqRef.current;
    const keyAtStart = settingsKey;

    setError('');
    setProcessing(true);
    setProgress(5);
    setStatusText('Preparing OCR engine...');
    setCopied(false);

    try {
      const ocrResult = await runOcrOnSource({
        file: sourceFile,
        kind: fileKind,
        language,
        pageNumbers: resolvedScope.pages,
        shouldCancel: () => currentSeq !== seqRef.current,
        onStatus: (status, pct) => {
          if (currentSeq === seqRef.current) {
            setStatusText(status);
            setProgress(pct);
          }
        },
        onRegisterAbort: (fn) => {
          abortFnRef.current = fn;
        },
      });

      if (currentSeq !== seqRef.current) return;
      setResult(ocrResult);
      setResultKey(keyAtStart);
    } catch (err) {
      if (currentSeq !== seqRef.current) return;
      const msg = err instanceof Error ? err.message : 'OCR failed cleanly.';
      if (msg !== 'OCR_CANCELLED') {
        setError(msg);
      }
    } finally {
      abortFnRef.current = null;
      if (currentSeq === seqRef.current) {
        setProcessing(false);
        setProgress(null);
        setStatusText('');
      }
    }
  };

  const filteredPages = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return result.pages;
    return result.pages.filter((p) => p.text.toLowerCase().includes(q));
  }, [result, searchQuery]);

  const combinedText = useMemo(() => {
    return filteredPages
      .map((p) =>
        fileKind === 'pdf' && includeHeaders ? `Page ${p.pageNum}\n${p.text}` : p.text
      )
      .join('\n\n')
      .trim();
  }, [filteredPages, fileKind, includeHeaders]);

  const outputBytes = useMemo(
    () => new TextEncoder().encode(combinedText).byteLength,
    [combinedText]
  );

  const selectedLangLabel =
    OCR_LANGUAGES.find((l) => l.code === language)?.label ?? language;

  const handleCopy = async () => {
    if (!combinedText || isStale) return;
    try {
      await navigator.clipboard.writeText(combinedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard copy failed in this browser. Download as .TXT instead.');
    }
  };

  const handleDownload = (ext: 'txt' | 'md') => {
    if (!combinedText || isStale || !sourceFile) return;
    const base = stripExtension(sourceFile.name);
    const body =
      ext === 'md'
        ? `# OCR Text: ${sourceFile.name}\n\n${combinedText}\n`
        : `${combinedText}\n`;
    const mime = ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    downloadBlob(new Blob([body], { type: mime }), `${base}_ocr.${ext}`);
  };

  return (
    <div className="space-y-6">
      {!sourceFile ? (
        <div className="space-y-4">
          <MediaDropzone
            kind="pdf"
            accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,image/*,application/pdf"
            title="Drop a photo, screenshot, or scanned PDF to extract text"
            formatsLabel="PNG, JPG, WebP, GIF, BMP, PDF"
            maxSizeLabel="Max 50 MB · Up to 20 PDF pages per run"
            onFileSelected={handleFileSelected}
          />
          <WarningBanner message="Works best on clean printed text or typed scans. Accuracy drops on cursive handwriting, and the first run fetches about 4 to 15 MB of language data while your file stays on your device." />
          {error && <ToolErrorBanner message={error} />}
        </div>
      ) : (
        <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={
              fileKind === 'pdf'
                ? `${formatBytes(sourceFile.size)} · PDF (${pdfPageCount} ${pdfPageCount === 1 ? 'page' : 'pages'})`
                : `${formatBytes(sourceFile.size)} · Image`
            }
            accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,image/*,application/pdf"
            onFileSelected={handleFileSelected}
            onReset={handleReset}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Visual source preview */}
            {previewUrl.url && (
              <div className="lg:col-span-5 border border-border rounded-md bg-secondary/40 p-3 space-y-2">
                <div className="text-[11px] font-mono text-muted-foreground flex items-center justify-between">
                  <span>{fileKind === 'pdf' ? 'Page 1 preview' : 'Source image preview'}</span>
                  <span>{fileKind.toUpperCase()}</span>
                </div>
                <div className="bg-background border border-border rounded overflow-hidden flex items-center justify-center max-h-[260px]">
                  <img
                    src={previewUrl.url}
                    alt={`Preview of ${sourceFile.name}`}
                    className="max-h-[250px] w-auto object-contain"
                  />
                </div>
              </div>
            )}

            {/* Controls */}
            <div className={`${previewUrl.url ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="ocr-language"
                    className="text-xs font-mono text-muted-foreground inline-flex items-center gap-1.5"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    Document language
                  </label>
                  <HelpTooltip
                    label="About OCR language packs"
                    text="Matches the main language in your document. First use downloads 4 to 15 MB of language data once, and works best on clear printed text rather than handwriting."
                  />
                </div>
                <select
                  id="ocr-language"
                  value={language}
                  disabled={processing}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-md border border-input bg-background text-sm text-foreground font-sans focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {OCR_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              {fileKind === 'pdf' && (
                <div className="space-y-2 p-3.5 rounded-md border border-border bg-background">
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Select All, Custom pages, or a Page range (max {MAX_OCR_PDF_PAGES} pages per run).
                  </p>
                  <PdfPageScopeSelector
                    pageCount={pdfPageCount}
                    scope={pageScope}
                    onChange={setPageScope}
                    onClearError={() => setError('')}
                  />
                  {rangeError && (
                    <p className="text-xs font-mono text-destructive" role="alert">
                      {rangeError}
                    </p>
                  )}
                </div>
              )}

              <EstimatePanel
                items={[
                  { label: 'Input type', value: fileKind === 'pdf' ? `PDF (${pdfPageCount}p)` : 'Raster image' },
                  { label: 'Language', value: selectedLangLabel.split(' ')[0] },
                  {
                    label: 'Scope',
                    value: fileKind === 'pdf' ? (rangeError ? 'Invalid range' : `Pages ${resolvedScope.summary}`) : 'Full image',
                  },
                  { label: 'Execution', value: 'Browser worker' },
                ]}
              />
            </div>
          </div>

          {isStale && <StaleResultNotice />}
          {processing && (
            <ProcessingStatusBar
              status={statusText || 'Running OCR...'}
              progress={progress}
              onCancel={handleCancel}
            />
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              type="button"
              disabled={processing || Boolean(rangeError)}
              onClick={handleRunOcr}
              className="min-h-[44px] flex-1 font-semibold"
            >
              <ScanText className="w-4 h-4 mr-2" />
              Recognize Text (OCR)
            </Button>
          </div>

          {error && <ToolErrorBanner message={error} onRetry={!rangeError ? handleRunOcr : undefined} />}
        </div>
      )}

      {result && !isStale && (
        <div className="border border-border rounded-lg bg-card p-5 sm:p-6 space-y-4">
          <ToolResultHeader
            formatLabel="TEXT"
            sizeBytes={outputBytes}
            durationLabel={`${result.pages.length} ${result.pages.length === 1 ? 'page' : 'pages'} · ~${result.averageConfidence}% confidence`}
            onReset={handleReset}
            resetLabel="Scan another file"
          />

          {!combinedText && !searchQuery && (
            <WarningBanner message="No readable text was detected. Check that the document language matches, or try cropping/upscaling low-resolution scans first." />
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
              {result.pages.length > 1 && (
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter pages by keyword..."
                    aria-label="Filter OCR output pages by keyword"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-md border border-input bg-background text-sm text-foreground"
                  />
                </div>
              )}
              {fileKind === 'pdf' && (
                <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-md border border-border bg-background text-xs font-mono cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeHeaders}
                    onChange={(e) => setIncludeHeaders(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Include page headers</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                disabled={!combinedText}
                onClick={handleCopy}
                className="min-h-[44px] flex-1 sm:flex-none"
              >
                {copied ? <Check className="w-4 h-4 mr-1.5" /> : <Copy className="w-4 h-4 mr-1.5" />}
                {copied ? 'Copied' : 'Copy text'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!combinedText}
                onClick={() => handleDownload('md')}
                className="min-h-[44px] flex-1 sm:flex-none"
              >
                <Download className="w-4 h-4 mr-1.5" />
                .MD
              </Button>
              <Button
                type="button"
                disabled={!combinedText}
                onClick={() => handleDownload('txt')}
                className="min-h-[44px] flex-1 sm:flex-none font-semibold"
              >
                <Download className="w-4 h-4 mr-1.5" />
                Download .TXT
              </Button>
            </div>
          </div>

          <textarea
            readOnly
            value={combinedText}
            rows={10}
            aria-label="Recognized OCR text output"
            placeholder="Recognized text appears here..."
            className="w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm font-mono text-foreground leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      )}
    </div>
  );
};

export default OcrTool;
