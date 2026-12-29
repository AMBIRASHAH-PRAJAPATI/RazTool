import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { AlertTriangle, Download, FileImage, PackageCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip } from '@/components/ui/tooltip';
import {
  canvasToBlob,
  downloadBlob,
  formatExtForMime,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import {
  MAX_PDF_PAGES,
  loadPdfJs,
  renderSinglePdfPagePreview,
  validatePdfFile,
} from '@/lib/pdfJsLoader';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { buildZipBlob } from '@/lib/zipBuilder';
import { PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface RenderedPage {
  pageNum: number;
  width: number;
  height: number;
  blob: Blob;
  url: string;
  filename: string;
}

const SCALE_OPTIONS: { label: string; scale: number; hint: string }[] = [
  { label: '1× (72 DPI)', scale: 1, hint: 'Fastest & compact' },
  { label: '1.5× (108 DPI)', scale: 1.5, hint: 'Balanced clarity' },
  { label: '2× (144 DPI)', scale: 2, hint: 'Crisp HD text' },
];

const PdfToImageTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [scale, setScale] = useState(1.5);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [quality, setQuality] = useState(0.9);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [completedKey, setCompletedKey] = useState('');

  const cancelledRef = useRef(false);
  const loadSeqRef = useRef(0);
  const pagesRef = useRef<RenderedPage[]>([]);
  pagesRef.current = pages;

  const revokePages = (list: RenderedPage[]) => {
    list.forEach((p) => URL.revokeObjectURL(p.url));
  };

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      revokePages(pagesRef.current);
    };
  }, []);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${scale}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}:${JSON.stringify(pageScope)}`
    : '';
  const isStale = Boolean(pages.length > 0 && completedKey && settingsKey && completedKey !== settingsKey);

  const clearOutputs = () => {
    setPages((prev) => {
      revokePages(prev);
      return [];
    });
    setZipBlob(null);
    setCompletedKey('');
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      setError(`"${file.name}": ${err}`);
      return;
    }

    const mySeq = ++loadSeqRef.current;
    setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 520);
      if (loadSeqRef.current !== mySeq) {
        if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
        return;
      }
      if (info.pageCount > MAX_PDF_PAGES) {
        if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
        setError(`"${file.name}": PDF has ${info.pageCount} pages (max ${MAX_PDF_PAGES} supported).`);
        return;
      }
      clearOutputs();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch (e) {
      if (loadSeqRef.current === mySeq) {
        setError(
          e instanceof Error
            ? `"${file.name}": Could not read PDF (${e.message}).`
            : `"${file.name}": Failed to load PDF.`
        );
      }
    } finally {
      if (loadSeqRef.current === mySeq) setInspecting(false);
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
      // Keep previous preview if transient decode error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };
  const currentIncluded = resolvedScope.pages.includes(currentPage);

  const handleConvert = async () => {
    if (!sourceFile) return;
    const parsed = resolvePdfPageScope(pageScope, pageCount);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    const targetPages = parsed.pages;

    cancelledRef.current = false;
    setProcessing(true);
    setError('');
    setProgress(0);
    clearOutputs();

    const base = stripExtension(sourceFile.name);
    const ext = formatExtForMime(outputMime);
    let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
    const outList: RenderedPage[] = [];

    try {
      const data = new Uint8Array(await sourceFile.arrayBuffer());
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;

      for (let idx = 0; idx < targetPages.length; idx++) {
        if (cancelledRef.current) {
          revokePages(outList);
          return;
        }
        const pageNum = targetPages[idx];
        setStatusText(`Rendering page ${pageNum} (${idx + 1} of ${targetPages.length})...`);
        const page = await doc.getPage(pageNum);
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        page.cleanup();

        const blob = await canvasToBlob(canvas, outputMime, quality);
        if (cancelledRef.current) {
          revokePages(outList);
          return;
        }
        outList.push({
          pageNum,
          width: canvas.width,
          height: canvas.height,
          blob,
          url: URL.createObjectURL(blob),
          filename: `${base}_page-${String(pageNum).padStart(2, '0')}.${ext}`,
        });
        setProgress(Math.round(((idx + 1) / targetPages.length) * 100));
      }

      let archive: Blob | null = null;
      if (outList.length > 1) {
        setStatusText('Packaging ZIP archive...');
        archive = await buildZipBlob(outList.map((p) => ({ name: p.filename, blob: p.blob })));
      }
      if (cancelledRef.current) {
        revokePages(outList);
        return;
      }
      setPages(outList);
      setZipBlob(archive);
      setCompletedKey(settingsKey);
    } catch (e) {
      revokePages(outList);
      if (!cancelledRef.current) {
        setError(e instanceof Error ? e.message : 'PDF to Image conversion failed.');
      }
    } finally {
      await loadingTask?.destroy();
      if (!cancelledRef.current) setProcessing(false);
    }
  };

  const handleReset = () => {
    cancelledRef.current = true;
    setProcessing(false);
    setError('');
    previewThumb.clear();
    clearOutputs();
    setSourceFile(null);
    setPageCount(0);
    setCurrentPage(1);
    setPageScope(createInitialPdfPageScope(1));
  };

  const ext = formatExtForMime(outputMime);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept="application/pdf,.pdf"
          title={inspecting ? 'Reading PDF pages locally...' : 'Drop a PDF file to render pages as PNG, JPG, or WebP'}
          formatsLabel="PDF"
          maxSizeLabel={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
          disabled={inspecting || processing}
          onFileSelected={handleFileSelected}
        />
      )}

      {!sourceFile && error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${pageSizePt.w}×${pageSizePt.h} pt`}
            onReset={handleReset}
            onResetSettings={() => {
              setScale(1.5);
              setOutputMime('image/png');
              setQuality(0.9);
              setPageScope(createInitialPdfPageScope(pageCount));
              setError('');
            }}
            accept="application/pdf,.pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Pre-export Page Preview */}
          {previewThumb.url && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono text-muted-foreground">
                  Previewing page {currentPage} ({pageSizePt.w}×{pageSizePt.h} pt)
                </span>
                <PdfPageNavigator
                  page={currentPage}
                  pageCount={pageCount}
                  loading={pageLoading}
                  onChangePage={handlePageChange}
                />
              </div>

              {!currentIncluded && (
                <p className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Page {currentPage} is excluded from Target pages below and will not be exported.</span>
                </p>
              )}

              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <img
                  src={previewThumb.url}
                  alt={`PDF page ${currentPage} preview`}
                  className="max-h-[340px] max-w-full w-auto block rounded border border-border bg-white shadow-sm"
                />
              </div>
            </div>
          )}

          {/* Render Controls (flat hairline layout) */}
          <div className={`space-y-4 ${previewThumb.url ? 'pt-3 border-t border-border' : ''}`}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <span className="text-xs font-mono text-muted-foreground block">Render resolution</span>
                <div className="grid grid-cols-3 gap-2">
                  {SCALE_OPTIONS.map((opt) => (
                    <button
                      key={opt.scale}
                      type="button"
                      aria-pressed={scale === opt.scale}
                      disabled={processing}
                      onClick={() => setScale(opt.scale)}
                      className={`min-h-[48px] px-2.5 py-1.5 text-left rounded border transition-colors ${
                        scale === opt.scale
                          ? 'bg-primary text-primary-foreground border-foreground/20'
                          : 'bg-background text-foreground border-border hover:border-foreground/40'
                      }`}
                    >
                      <div className="text-xs font-mono font-semibold">{opt.label}</div>
                      <div className={`text-[10px] ${scale === opt.scale ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                        {opt.hint}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-mono text-muted-foreground block">Output image format</span>
                  <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-1">
                    {([
                      { id: 'image/png', label: 'PNG' },
                      { id: 'image/jpeg', label: 'JPG' },
                      { id: 'image/webp', label: 'WEBP' },
                    ] as const).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        aria-pressed={outputMime === fmt.id}
                        disabled={processing}
                        onClick={() => setOutputMime(fmt.id)}
                        className={`min-h-[40px] text-xs font-mono rounded-sm transition-colors ${
                          outputMime === fmt.id
                            ? 'bg-primary text-primary-foreground font-semibold'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {outputMime !== 'image/png' && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-muted-foreground">Quality</span>
                      <span className="font-semibold text-foreground">{Math.round(quality * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={1}
                      step={0.05}
                      disabled={processing}
                      value={quality}
                      onChange={(e) => setQuality(parseFloat(e.target.value))}
                      className="w-full accent-lime-600 cursor-pointer"
                    />
                  </div>
                )}
              </div>
            </div>

            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => setError('')}
            />
          </div>

          {/* Unboxed Inline Summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              Pages: <strong className="text-foreground">{resolvedScope.pages.length} of {pageCount}</strong>
            </span>
            <span>
              Format: <strong className="text-foreground">{ext.toUpperCase()}</strong>
            </span>
            <span>
              Resolution: <strong className="text-foreground">{scale}× ({Math.round(72 * scale)} DPI)</strong>
            </span>
            <span>
              Export:{' '}
              <strong className="text-foreground">
                {resolvedScope.pages.length > 1 ? 'Individual + ZIP' : `Single ${ext.toUpperCase()}`}
              </strong>
            </span>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={processing || inspecting || Boolean(resolvedScope.error)}
              onClick={handleConvert}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <FileImage className="w-4 h-4 mr-1.5" />
              {processing
                ? 'Rendering pages...'
                : `Convert ${resolvedScope.pages.length} ${resolvedScope.pages.length === 1 ? 'Page' : 'Pages'} to ${ext.toUpperCase()}`}
            </Button>
          </div>
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {processing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            cancelledRef.current = true;
            setProcessing(false);
          }}
        />
      )}

      {isStale && <StaleResultNotice message="Settings changed. Render pages again to update downloads." />}

      {pages.length > 0 && !isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
            <span className="text-sm font-semibold text-foreground font-mono">
              {pages.length} {pages.length === 1 ? 'page' : 'pages'} ready ({ext.toUpperCase()})
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {zipBlob && pages.length > 1 && (
                <Button
                  type="button"
                  onClick={() => downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_pages_${ext}.zip`)}
                  className="min-h-[44px] bg-foreground text-background hover:opacity-90"
                >
                  <PackageCheck className="w-4 h-4 mr-1.5" />
                  Download All ZIP ({formatBytes(zipBlob.size)})
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={handleReset} className="min-h-[44px]">
                Process another PDF
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {pages.map((p) => (
              <div key={p.pageNum} className="border border-border rounded-md bg-background p-3 flex flex-col gap-2">
                <img
                  src={p.url}
                  alt={`Page ${p.pageNum}`}
                  className="w-full h-40 object-contain rounded border border-border bg-white"
                />
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">Page {p.pageNum}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {p.width}×{p.height} · {formatBytes(p.blob.size)}
                    </p>
                  </div>
                  <ActionTooltip label={`Download Page ${p.pageNum}`}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label={`Download Page ${p.pageNum}`}
                      onClick={() => downloadBlob(p.blob, p.filename)}
                      className="min-h-[44px] min-w-[44px] shrink-0"
                    >
                      <Download className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfToImageTool;
