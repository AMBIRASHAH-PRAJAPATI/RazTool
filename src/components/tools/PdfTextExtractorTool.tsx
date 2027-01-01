import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FilePlus2,
  FileText,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, validatePdfFile } from '@/lib/pdfJsLoader';
import { useIsMobile } from '@/lib/useIsMobile';
import { joinPdfTextItems } from '@/lib/pdfLibHelpers';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface ExtractedPage {
  pageNum: number;
  text: string;
}

const MAX_TEXT_PAGES = 200;

const PdfTextExtractorTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pages, setPages] = useState<ExtractedPage[]>([]);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));
  const [includeHeaders, setIncludeHeaders] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const seqRef = useRef(0);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      setError(`"${file.name}": ${err}`);
      return;
    }

    const mySeq = ++seqRef.current;
    setError('');
    setExtracting(true);
    setProgress(0);
    let loadingTask: { destroy: () => Promise<void> } | null = null;

    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const pdfjs = await loadPdfJs();
      const task = pdfjs.getDocument({ data });
      loadingTask = task;
      const doc = await task.promise;
      if (mySeq !== seqRef.current) return;

      const cap = Math.min(doc.numPages, MAX_TEXT_PAGES);
      const extracted: ExtractedPage[] = [];
      for (let i = 1; i <= cap; i++) {
        if (mySeq !== seqRef.current) return;
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const text = joinPdfTextItems(
          (content.items || []) as Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>
        );
        page.cleanup();
        extracted.push({ pageNum: i, text });
        setProgress(Math.round((i / cap) * 100));
      }

      if (doc.numPages > MAX_TEXT_PAGES) {
        setError(`Extracted first ${MAX_TEXT_PAGES} pages (document has ${doc.numPages} pages).`);
      }
      setSourceFile(file);
      setPages(extracted);
      setPageScope(createInitialPdfPageScope(extracted.length));
      setSearchQuery('');
      setCopied(false);
    } catch {
      if (mySeq === seqRef.current) {
        setError(`"${file.name}" could not be extracted. Encrypted or password-protected PDFs must be unlocked first.`);
      }
    } finally {
      await loadingTask?.destroy();
      if (mySeq === seqRef.current) {
        setExtracting(false);
        setProgress(null);
      }
    }
  };

  const scopeResult = useMemo(() => {
    if (pages.length === 0) return { pages: [] as number[], error: undefined };
    return resolvePdfPageScope(pageScope, pages.length);
  }, [pageScope, pages.length]);

  const filteredPages = useMemo(() => {
    if (scopeResult.error) return [];
    const allowed = new Set(scopeResult.pages);
    const scoped = pages.filter((p) => allowed.has(p.pageNum));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter((p) => p.text.toLowerCase().includes(q));
  }, [pages, scopeResult, searchQuery]);

  const combinedText = useMemo(() => {
    return filteredPages
      .map((p) => (includeHeaders ? `Page ${p.pageNum}\n${p.text}` : p.text))
      .join('\n\n')
      .trim();
  }, [filteredPages, includeHeaders]);

  const wordCount = useMemo(() => {
    if (!combinedText) return 0;
    return combinedText.split(/\s+/).filter(Boolean).length;
  }, [combinedText]);

  const hasZeroText = pages.length > 0 && pages.every((p) => p.text.trim().length === 0);

  const handleCopy = async () => {
    if (!combinedText) return;
    try {
      await navigator.clipboard.writeText(combinedText);
      setCopied(true);
      toast.success('Text copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard copy failed in this browser. Download as .TXT instead.');
    }
  };

  const handleDownload = (ext: 'txt' | 'md') => {
    if (!sourceFile || !combinedText) return;
    const base = stripExtension(sourceFile.name);
    const content =
      ext === 'md'
        ? filteredPages
            .map((p) => (includeHeaders ? `## Page ${p.pageNum}\n\n${p.text}` : p.text))
            .join('\n\n')
        : combinedText;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, `${base}_text.${ext}`);
    toast.success(`Downloaded .${ext.toUpperCase()}`);
  };

  const handleReset = () => {
    seqRef.current += 1;
    setSourceFile(null);
    setPages([]);
    setPageScope(createInitialPdfPageScope(1));
    setSearchQuery('');
    setError('');
  };

  const modifiedCount = (pageScope.mode !== 'all' ? 1 : 0) + (!includeHeaders ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <PdfPageScopeSelector
        pageCount={pages.length}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => setError('')}
      />
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-subtle">
        <label
          htmlFor="pdf-text-headers"
          className="flex items-center gap-2.5 min-h-[36px] text-sm text-foreground cursor-pointer"
        >
          <Checkbox
            id="pdf-text-headers"
            checked={includeHeaders}
            onCheckedChange={(checked) => setIncludeHeaders(checked === true)}
          />
          <span>Include page headers</span>
        </label>
        <HelpTooltip
          label="What page headers add"
          text="Adds a Page 1, Page 2 label above each page when copying text or saving a TXT or Markdown file."
        />
      </div>
      {modifiedCount > 0 && (
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setPageScope(createInitialPdfPageScope(pages.length));
              setIncludeHeaders(true);
            }}
          >
            Reset defaults
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="relative space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF to extract text locally"
            formatsHint="PDF · selectable text via PDF.js"
            limitHint={`Max 50 MB · ${MAX_TEXT_PAGES} pages`}
            disabled={extracting}
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
          <ProcessingStageOverlay
            open={extracting}
            title="Extracting PDF text…"
            progress={progress}
            stage="process"
            detail="Reading selectable text layers locally"
            onCancel={() => {
              seqRef.current += 1;
              setExtracting(false);
              setProgress(null);
            }}
          />
        </div>
      )}

      {sourceFile && pages.length > 0 && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={extracting || undefined}
            aria-hidden={extracting || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {filteredPages.length}/{pages.length}p · {wordCount.toLocaleString()} words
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
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Copy text">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Copy extracted text"
                      disabled={!combinedText || Boolean(scopeResult.error)}
                      onClick={handleCopy}
                    >
                      {copied ? <Check className="size-4 text-success-ink" /> : <Copy className="size-4" />}
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Download Markdown">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Download Markdown"
                      disabled={!combinedText || Boolean(scopeResult.error)}
                      onClick={() => handleDownload('md')}
                    >
                      <FileText className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="pdf-text-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                <Button
                  type="button"
                  disabled={!combinedText || Boolean(scopeResult.error)}
                  onClick={() => handleDownload('txt')}
                  className="w-full sm:w-auto sm:min-w-[136px]"
                >
                  <Download className="size-4" />
                  Download .TXT
                </Button>
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="pdf-text-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize text export"
                description="Choose pages and toggle page headers."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-3">
              {hasZeroText && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>No selectable text layer was found. Scanned image-only PDFs require OCR first.</span>
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter pages by keyword..."
                    aria-label="Filter pages by keyword"
                    className="pl-9"
                  />
                </div>
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-x-4 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums w-full sm:w-auto">
                  <span>
                    <strong className="text-foreground">{filteredPages.length}</strong>/{pages.length}p
                  </span>
                  <span>
                    <strong className="text-foreground">{combinedText.length.toLocaleString()}</strong> chars
                  </span>
                </div>
              </div>

              <textarea
                readOnly
                aria-label="Extracted PDF text"
                value={
                  scopeResult.error
                    ? ''
                    : combinedText || (searchQuery ? 'No pages matched your search filter.' : '')
                }
                rows={14}
                className="w-full p-3.5 text-xs font-mono leading-relaxed bg-surface-sunken rounded-lg border border-border-subtle text-foreground resize-y focus-visible:outline-2 focus-visible:outline-ring"
              />

              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          <ProcessingStageOverlay
            open={extracting}
            title="Extracting PDF text…"
            progress={progress}
            stage="process"
            detail="Reading selectable text layers locally"
            onCancel={() => {
              seqRef.current += 1;
              setExtracting(false);
              setProgress(null);
            }}
          />
        </div>
      )}
    </div>
  );
};

export default PdfTextExtractorTool;
