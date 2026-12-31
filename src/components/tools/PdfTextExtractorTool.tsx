import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileText, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, validatePdfFile } from '@/lib/pdfJsLoader';
import { joinPdfTextItems } from '@/lib/pdfLibHelpers';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { PdfPageScopeSelector } from './PdfPreviewBar';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  WarningBanner,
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
  };

  const handleReset = () => {
    seqRef.current += 1;
    setSourceFile(null);
    setPages([]);
    setPageScope(createInitialPdfPageScope(1));
    setSearchQuery('');
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !extracting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to extract searchable text locally"
          formatsLabel="PDF · Extracts selectable text via PDF.js"
          maxSizeLabel="Max 50 MB · Up to 200 pages"
          onFileSelected={handleFileSelected}
        />
      )}

      {extracting && <ProcessingStatusBar status="Extracting text from PDF pages..." progress={progress} />}
      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && pages.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {hasZeroText && (
            <WarningBanner message="No selectable text layer was found. This PDF appears to contain scanned page images only (image-only PDFs require OCR)." />
          )}

          <PdfPageScopeSelector
            pageCount={pages.length}
            scope={pageScope}
            onChange={setPageScope}
            onClearError={() => setError('')}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter pages containing keyword..."
                className="w-full h-10 pl-9 pr-3 text-xs font-mono bg-background border border-border rounded-md"
              />
            </div>

            <div className="inline-flex items-center gap-1.5 sm:justify-end">
              <label className="inline-flex items-center gap-2 text-xs font-mono text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHeaders}
                  onChange={(e) => setIncludeHeaders(e.target.checked)}
                  className="w-4 h-4 accent-lime-600"
                />
                <span>Include page headers</span>
              </label>
              <HelpTooltip
                label="What page headers add"
                text="Adds a Page 1, Page 2 label above each page when copying text or saving a TXT or Markdown file."
              />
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
            className="w-full p-3.5 text-xs font-mono leading-relaxed bg-background border border-border rounded-md resize-y"
          />

          <EstimatePanel
            items={[
              { label: 'Pages shown', value: `${filteredPages.length} of ${pages.length}` },
              { label: 'Words', value: wordCount.toLocaleString() },
              { label: 'Characters', value: combinedText.length.toLocaleString() },
              { label: 'Export', value: 'Clipboard / TXT / MD' },
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!combinedText || Boolean(scopeResult.error)}
              onClick={handleCopy}
              className="min-h-[44px]"
            >
              {copied ? <Check className="w-4 h-4 mr-1.5 text-success-ink" /> : <Copy className="w-4 h-4 mr-1.5" />}
              {copied
                ? 'Copied Text'
                : filteredPages.length < pages.length
                  ? 'Copy Selected Text'
                  : 'Copy All Text'}
            </Button>
            <Button
              type="button"
              disabled={!combinedText || Boolean(scopeResult.error)}
              onClick={() => handleDownload('txt')}
              className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download .TXT
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!combinedText || Boolean(scopeResult.error)}
              onClick={() => handleDownload('md')}
              className="min-h-[44px]"
            >
              <FileText className="w-4 h-4 mr-1.5" />
              Download .MD
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfTextExtractorTool;
