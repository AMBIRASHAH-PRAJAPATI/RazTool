import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Languages,
  RotateCcw,
  ScanText,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { AppSelect } from '@/components/ui/select';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { renderSinglePdfPagePreview } from '@/lib/pdfJsLoader';
import { createInitialPdfPageScope, type PdfPageScopeState } from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useIsMobile } from '@/lib/useIsMobile';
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
  ToolErrorBanner,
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

  const previewUrl = useObjectUrl();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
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
      toast.success('OCR text copied');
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
    toast.success(`Downloaded .${ext.toUpperCase()}`);
  };

  const hasFreshResult = Boolean(result && !isStale);
  const modifiedCount =
    (fileKind === 'pdf' && pageScope.mode !== 'all' ? 1 : 0) +
    (fileKind === 'pdf' && !includeHeaders ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      {fileKind === 'pdf' && (
        <>
          <PdfPageScopeSelector
            pageCount={pdfPageCount}
            scope={pageScope}
            onChange={setPageScope}
            onClearError={() => setError('')}
          />
          <div className="flex items-center gap-2.5 pt-2 border-t border-border-subtle">
            <Checkbox
              id="ocr-include-headers"
              checked={includeHeaders}
              onCheckedChange={(checked) => setIncludeHeaders(checked === true)}
            />
            <label htmlFor="ocr-include-headers" className="text-sm text-foreground cursor-pointer">
              Include page headers
            </label>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile ? (
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".png,.jpg,.jpeg,.webp,.gif,.bmp,.pdf,image/*,application/pdf"
            title="Drop an image or scanned PDF for OCR"
            formatsHint="PNG, JPG, WebP, GIF, BMP, PDF"
            limitHint={`Max 50 MB · ${MAX_OCR_PDF_PAGES} PDF pages`}
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          <p className="inline-flex items-start gap-1.5 text-xs text-muted-foreground">
            <AlertTriangle className="size-3.5 shrink-0 mt-0.5 text-warning-ink" />
            <span>
              Works best on printed text. First run fetches ~4–15 MB of language data while your file stays in your browser.
            </span>
          </p>
          {error && <ToolErrorBanner message={error} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={processing || undefined}
            aria-hidden={processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {fileKind === 'pdf' ? `${pdfPageCount}p` : 'Image'} · {selectedLangLabel.split(' ')[0]}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace file">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace file"
                      disabled={processing}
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
                      disabled={processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                {fileKind === 'pdf' && (
                  <CustomizeToggle
                    open={customizeOpen}
                    onToggle={() => setCustomizeOpen((v) => !v)}
                    controlsId="ocr-customize"
                    modifiedCount={modifiedCount}
                    className="ml-auto sm:ml-0"
                  />
                )}

                <Button
                  type="button"
                  loading={processing}
                  disabled={processing || Boolean(rangeError)}
                  onClick={handleRunOcr}
                  className="w-full sm:w-auto sm:min-w-[140px]"
                >
                  {!processing && <ScanText className="size-4" />}
                  Run OCR
                </Button>
              </div>
            </div>

            {fileKind === 'pdf' && (
              <>
                {!isMobile && (
                  <CollapsiblePanel open={customizeOpen} id="ocr-customize">
                    <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                      {customizeFields}
                    </div>
                  </CollapsiblePanel>
                )}
                {isMobile && (
                  <AppDrawer
                    open={customizeOpen}
                    onOpenChange={setCustomizeOpen}
                    title="Customize OCR pages"
                    description={`Max ${MAX_OCR_PDF_PAGES} PDF pages per run.`}
                  >
                    {customizeFields}
                  </AppDrawer>
                )}
              </>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border-subtle items-start">
              {previewUrl.url && (
                <div className="lg:col-span-5 bg-surface-sunken/55 p-4 sm:p-5 flex items-center justify-center">
                  <img
                    src={previewUrl.url}
                    alt={`Preview of ${sourceFile.name}`}
                    className="max-h-[260px] w-auto object-contain rounded border border-border bg-white shadow-sm"
                  />
                </div>
              )}

              <div className={`${previewUrl.url ? 'lg:col-span-7' : 'lg:col-span-12'} p-4 sm:p-5 space-y-4`}>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="ocr-language"
                      className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5"
                    >
                      <Languages className="size-3.5 text-muted-foreground" />
                      Document language
                    </label>
                    <HelpTooltip
                      label="About OCR language packs"
                      text="Matches the main language in your document. First use downloads 4 to 15 MB of language data once."
                    />
                  </div>
                  <AppSelect
                    id="ocr-language"
                    ariaLabel="Document language"
                    value={language}
                    disabled={processing}
                    className="w-full"
                    onValueChange={setLanguage}
                    options={OCR_LANGUAGES.map((lang) => ({
                      value: lang.code,
                      label: lang.label,
                    }))}
                  />
                </div>

                {fileKind === 'pdf' && rangeError && (
                  <p className="text-xs font-medium text-destructive-ink" role="alert">
                    {rangeError}
                  </p>
                )}

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-x-4 gap-y-1 pt-2 border-t border-border-subtle font-mono text-xs text-muted-foreground tabular-nums">
                  <span>
                    Scope:{' '}
                    <strong className="text-foreground">
                      {fileKind === 'pdf' ? (rangeError ? 'Invalid' : resolvedScope.summary) : 'Full image'}
                    </strong>
                  </span>
                  <span>
                    <strong className="text-foreground">{fileKind === 'pdf' ? 'PDF' : 'Image'}</strong>
                  </span>
                </div>

                {isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Language or pages changed. Run OCR again to refresh output.
                  </p>
                )}
                {error && <ToolErrorBanner message={error} onRetry={!rangeError ? handleRunOcr : undefined} />}
              </div>
            </div>
          </div>

          {hasFreshResult && result && (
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
                    <p className="text-sm font-semibold text-foreground">Text recognized</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                      {result.pages.length}p · ~{result.averageConfidence}% confidence · {formatBytes(outputBytes)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ActionTooltip label="Copy text">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Copy OCR text"
                      disabled={!combinedText}
                      onClick={handleCopy}
                    >
                      {copied ? <Check className="size-4 text-success-ink" /> : <Copy className="size-4" />}
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Download .MD">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Download Markdown"
                      disabled={!combinedText}
                      onClick={() => handleDownload('md')}
                    >
                      <FileText className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Download .TXT">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download .TXT"
                      disabled={!combinedText}
                      onClick={() => handleDownload('txt')}
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
              </div>

              {!combinedText && !searchQuery && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>No readable text detected. Check the language or try upscaling low-resolution scans first.</span>
                </p>
              )}

              {result.pages.length > 1 && (
                <div className="relative">
                  <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter pages by keyword..."
                    aria-label="Filter OCR output pages by keyword"
                    className="pl-9"
                  />
                </div>
              )}

              <textarea
                readOnly
                value={combinedText}
                rows={10}
                aria-label="Recognized OCR text output"
                placeholder="Recognized text appears here..."
                className="w-full rounded-lg border border-border-subtle bg-surface-sunken px-3.5 py-3 text-xs font-mono text-foreground leading-relaxed focus-visible:outline-2 focus-visible:outline-ring"
              />
            </div>
          )}

          <ProcessingStageOverlay
            open={processing}
            title={statusText || 'Running OCR…'}
            progress={progress}
            stage="process"
            detail={`Language: ${selectedLangLabel}`}
            onCancel={() => {
              void handleCancel();
              toast.info('OCR cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default OcrTool;
