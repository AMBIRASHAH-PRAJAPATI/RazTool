import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileImage,
  FilePlus2,
  PackageCheck,
  RotateCcw,
  X,
  ZoomIn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { AppDialog } from '@/components/ui/dialog';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { Spinner } from '@/components/ui/spinner';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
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
import { PdfPageScopeSelector } from './PdfPreviewBar';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';

interface RenderedPage {
  pageNum: number;
  width: number;
  height: number;
  blob: Blob;
  url: string;
  filename: string;
}

const DEFAULT_SCALE = 1.5;
const DEFAULT_MIME: ImageOutputMime = 'image/png';
const DEFAULT_QUALITY = 0.9;

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const PdfToImageTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const previewThumb = useObjectUrl();
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);

  const [scale, setScale] = useState(DEFAULT_SCALE);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>(DEFAULT_MIME);
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [lastOutcome, setLastOutcome] = useState<'success' | 'cancelled' | 'error' | null>(null);

  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [inspectIdx, setInspectIdx] = useState<number | null>(null);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [completedKey, setCompletedKey] = useState('');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const convertBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelledRef = useRef(false);
  const loadSeqRef = useRef(0);
  const pagesRef = useRef<RenderedPage[]>([]);
  pagesRef.current = pages;

  const revokePages = (list: RenderedPage[]) => {
    list.forEach((p) => URL.revokeObjectURL(p.url));
  };

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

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
  const hasFreshResult = pages.length > 0 && !isStale;
  const busy = processing || inspecting;

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (scale !== DEFAULT_SCALE) n += 1;
    if (outputMime !== DEFAULT_MIME) n += 1;
    if (outputMime !== 'image/png' && Math.abs(quality - DEFAULT_QUALITY) > 0.001) n += 1;
    if (pageScope.mode !== 'all') n += 1;
    return n;
  }, [scale, outputMime, quality, pageScope.mode]);

  const clearOutputs = () => {
    setPages((prev) => {
      revokePages(prev);
      return [];
    });
    setZipBlob(null);
    setCompletedKey('');
    setInspectIdx(null);
    setLastOutcome(null);
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      setError(msg);
      toast.error(msg, { id: 'pdf2img-error' });
      return;
    }

    const mySeq = ++loadSeqRef.current;
    setError('');
    setInspecting(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 560);
      if (loadSeqRef.current !== mySeq) {
        if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
        return;
      }
      if (info.pageCount > MAX_PDF_PAGES) {
        if (info.thumbUrl) URL.revokeObjectURL(info.thumbUrl);
        const msg = `"${file.name}": PDF has ${info.pageCount} pages (max ${MAX_PDF_PAGES} supported).`;
        setError(msg);
        toast.error(msg, { id: 'pdf2img-error' });
        return;
      }
      clearOutputs();
      toast.dismiss('pdf2img-error');
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch (e) {
      if (loadSeqRef.current === mySeq) {
        const msg =
          e instanceof Error
            ? `"${file.name}": Could not read PDF (${e.message}).`
            : `"${file.name}": Failed to load PDF.`;
        setError(msg);
        toast.error(msg, { id: 'pdf2img-error' });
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
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 560);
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
      setCustomizeOpen(true);
      toast.error(parsed.error, { id: 'pdf2img-error' });
      return;
    }
    const targetPages = parsed.pages;

    cancelledRef.current = false;
    setProcessing(true);
    setProcessingStage('engine');
    setError('');
    setProgress(0);
    setStatusText('Loading PDF engine…');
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
      setProcessingStage('process');

      for (let idx = 0; idx < targetPages.length; idx++) {
        if (cancelledRef.current) {
          revokePages(outList);
          return;
        }
        const pageNum = targetPages[idx];
        setStatusText(`Rendering page ${pageNum} (${idx + 1} of ${targetPages.length})…`);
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
        setProgress(Math.round(((idx + 1) / targetPages.length) * 90));
      }

      let archive: Blob | null = null;
      if (outList.length > 1) {
        setProcessingStage('verify');
        setStatusText('Packaging ZIP archive…');
        archive = await buildZipBlob(outList.map((p) => ({ name: p.filename, blob: p.blob })));
      }
      if (cancelledRef.current) {
        revokePages(outList);
        return;
      }
      setPages(outList);
      setZipBlob(archive);
      setProgress(100);
      setCompletedKey(settingsKey);
      setLastOutcome('success');
      toast.success(`Rendered ${plural(outList.length, 'page')} as ${ext.toUpperCase()}`);
    } catch (e) {
      revokePages(outList);
      if (!cancelledRef.current) {
        const msg = e instanceof Error ? e.message : 'PDF to Image conversion failed.';
        setError(msg);
        setLastOutcome('error');
        toast.error(msg, { id: 'pdf2img-error' });
      }
    } finally {
      await loadingTask?.destroy();
      if (!cancelledRef.current) setProcessing(false);
    }
  };

  const handleResetDefaults = () => {
    setScale(DEFAULT_SCALE);
    setOutputMime(DEFAULT_MIME);
    setQuality(DEFAULT_QUALITY);
    setPageScope(createInitialPdfPageScope(pageCount || 1));
    setError('');
    toast.info('Reset options to defaults');
  };

  const handleReset = () => {
    cancelledRef.current = true;
    setProcessing(false);
    setError('');
    toast.dismiss('pdf2img-error');
    previewThumb.clear();
    clearOutputs();
    setSourceFile(null);
    setPageCount(0);
    setCurrentPage(1);
    setPageScope(createInitialPdfPageScope(1));
  };

  const ext = formatExtForMime(outputMime);
  const activeInspect = inspectIdx !== null ? pages[inspectIdx] ?? null : null;

  const handlePrimaryDownload = () => {
    if (!hasFreshResult || !sourceFile) return;
    if (zipBlob && pages.length > 1) {
      downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_pages_${ext}.zip`);
      toast.success('ZIP download started');
    } else if (pages[0]) {
      downloadBlob(pages[0].blob, pages[0].filename);
      toast.success('Download started');
    }
  };

  const customizeContent = (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Output format</span>
          <SegmentedControl
            value={outputMime}
            onValueChange={setOutputMime}
            ariaLabel="Output image format"
            size="sm"
            options={[
              { value: 'image/png', label: 'PNG' },
              { value: 'image/jpeg', label: 'JPG' },
              { value: 'image/webp', label: 'WEBP' },
            ]}
          />
          {outputMime !== 'image/png' && (
            <div className="pt-2">
              <SliderField
                id="pdf2img-quality"
                label="Quality"
                min={40}
                max={100}
                step={5}
                value={Math.round(quality * 100)}
                unit="%"
                disabled={busy}
                onValueChange={(pct) => setQuality(pct / 100)}
              />
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Resolution</span>
          <SegmentedControl
            value={String(scale)}
            onValueChange={(v) => setScale(Number(v))}
            ariaLabel="Render resolution"
            size="sm"
            options={[
              { value: '1', label: '1× · 72 DPI' },
              { value: '1.5', label: '1.5× · 108' },
              { value: '2', label: '2× · 144 DPI' },
            ]}
          />
          <p className="text-[11px] text-muted-foreground">
            Higher scale produces sharper text and larger image files.
          </p>
        </div>
      </div>

      <PdfPageScopeSelector
        pageCount={pageCount}
        scope={pageScope}
        onChange={setPageScope}
        onClearError={() => setError('')}
      />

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
        accept="application/pdf,.pdf"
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
            accept="application/pdf,.pdf"
            title={inspecting ? 'Reading PDF pages…' : 'Drop a PDF file here or click to browse'}
            formatsHint="PDF · PNG / JPG / WebP"
            limitHint={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
            disabled={busy}
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={processing || undefined}
            aria-hidden={processing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {ext.toUpperCase()} · {scale}× · {resolvedScope.pages.length}/{pageCount}p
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
                  controlsId="pdf2img-customize-panel"
                  modifiedCount={modifiedCustomCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handlePrimaryDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <PackageCheck className="size-4" />
                    {pages.length > 1 ? 'Download ZIP' : 'Download image'}
                  </Button>
                ) : (
                  <Button
                    ref={convertBtnRef}
                    type="button"
                    loading={processing}
                    disabled={busy || Boolean(resolvedScope.error)}
                    onClick={handleConvert}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!processing && <FileImage className="size-4" />}
                    {`Export ${ext.toUpperCase()}`}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="pdf2img-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {/* Pre-export Page Preview Stage with side-mounted arrows */}
            {(error || isStale || (!hasFreshResult && previewThumb.url)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-2.5">
                {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

                {isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Settings changed. Export again to update images.
                  </p>
                )}

                {!hasFreshResult && previewThumb.url && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground min-w-0">
                        <span className="truncate">{pageSizePt.w}×{pageSizePt.h} pt</span>
                        {pageLoading && <Spinner size="xs" className="text-foreground shrink-0" />}
                      </div>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums shrink-0">
                        {currentPage} / {pageCount}
                      </span>
                    </div>

                    {!currentIncluded && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>Page {currentPage} is excluded under Customize and will not be exported.</span>
                      </p>
                    )}

                    <div className="relative flex items-center justify-center rounded-lg bg-surface-sunken px-12 sm:px-14 py-4 min-h-[240px]">
                      {pageCount > 1 && (
                        <ActionTooltip label="Previous page">
                          <button
                            type="button"
                            disabled={pageLoading || currentPage <= 1}
                            onClick={() => handlePageChange(currentPage - 1)}
                            aria-label="Previous page"
                            className="absolute left-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            <ChevronLeft className="size-4 sm:size-5" />
                          </button>
                        </ActionTooltip>
                      )}

                      <img
                        src={previewThumb.url}
                        alt={`PDF page ${currentPage} preview`}
                        className="max-h-[360px] max-w-full w-auto block rounded-[3px] bg-white shadow-[var(--shadow-bench)]"
                      />

                      {pageCount > 1 && (
                        <ActionTooltip label="Next page">
                          <button
                            type="button"
                            disabled={pageLoading || currentPage >= pageCount}
                            onClick={() => handlePageChange(currentPage + 1)}
                            aria-label="Next page"
                            className="absolute right-2 top-1/2 -translate-y-1/2 z-10 inline-flex size-10 sm:size-11 items-center justify-center rounded-full border border-border-control/55 bg-surface-elevated/95 text-foreground shadow-[var(--shadow-bench)] transition-[opacity,transform,border-color] hover:border-border-strong active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            <ChevronRight className="size-4 sm:size-5" />
                          </button>
                        </ActionTooltip>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Distinct Output Gallery Stage */}
            {hasFreshResult && (
              <div className="px-4 py-4 sm:px-5 space-y-4 bg-card animate-rb-fade-in">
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
                      <p className="text-sm font-semibold text-foreground">
                        {plural(pages.length, 'page')} ready ({ext.toUpperCase()})
                      </p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                        {zipBlob
                          ? `${formatBytes(zipBlob.size)} ZIP`
                          : formatBytes(pages[0]?.blob.size ?? 0)}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label={pages.length > 1 ? 'Download all as ZIP' : 'Download image'}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label={pages.length > 1 ? 'Download all as ZIP' : 'Download image'}
                      onClick={handlePrimaryDownload}
                      className="shrink-0"
                    >
                      {pages.length > 1 ? (
                        <PackageCheck className="size-4" />
                      ) : (
                        <Download className="size-4" />
                      )}
                    </Button>
                  </ActionTooltip>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                  {pages.map((p, idx) => (
                    <figure
                      key={p.pageNum}
                      className="group rounded-lg border border-border-control/45 hover:border-border-strong bg-card overflow-hidden transition-colors flex flex-col"
                    >
                      <button
                        type="button"
                        onClick={() => setInspectIdx(idx)}
                        aria-label={`Preview page ${p.pageNum}`}
                        className="relative aspect-[3/4] w-full bg-surface-sunken overflow-hidden flex items-center justify-center p-2"
                      >
                        <img
                          src={p.url}
                          alt={`Page ${p.pageNum}`}
                          className="w-full h-full object-contain rounded-[3px] bg-white shadow-[var(--shadow-bench)] transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-surface-elevated/92 border border-border-control/35 px-2 py-0.5 text-[10px] font-medium text-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity inline-flex items-center gap-1 shadow-[var(--shadow-bench)]"
                        >
                          <ZoomIn className="size-3" />
                          Zoom
                        </span>
                      </button>
                      <figcaption className="px-2.5 py-2 flex items-center justify-between gap-2 border-t border-border-subtle">
                        <div className="min-w-0">
                          <p className="text-xs font-mono font-semibold text-foreground tabular-nums">
                            Page {p.pageNum}
                          </p>
                          <p className="text-[10px] font-mono text-muted-foreground tabular-nums">
                            {p.width}×{p.height} · {formatBytes(p.blob.size)}
                          </p>
                        </div>
                        <ActionTooltip label={`Download page ${p.pageNum}`}>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Download page ${p.pageNum}`}
                            onClick={() => downloadBlob(p.blob, p.filename)}
                            className="size-8 min-h-[32px] min-w-[32px] shrink-0"
                          >
                            <Download className="size-3.5" />
                          </Button>
                        </ActionTooltip>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={processing}
            title={statusText || 'Rendering pages…'}
            progress={progress}
            stage={processingStage}
            detail={`Converting ${plural(resolvedScope.pages.length, 'page')} to ${ext.toUpperCase()}`}
            onCancel={() => {
              cancelledRef.current = true;
              setProcessing(false);
              setLastOutcome('cancelled');
              toast.info('Conversion cancelled');
            }}
            returnFocusRef={convertBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize export"
          description="Set output image format, resolution, and target pages."
        >
          {customizeContent}
        </AppDrawer>
      )}

      <AppDialog
        open={activeInspect !== null}
        onClose={() => setInspectIdx(null)}
        ariaLabel={activeInspect ? `Preview page ${activeInspect.pageNum}` : 'Preview page'}
        maxWidthClassName="max-w-4xl"
      >
        {activeInspect && inspectIdx !== null && (
          <>
            <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-mono font-semibold text-foreground truncate">
                  Page {activeInspect.pageNum}
                </p>
                <p className="text-xs font-mono text-muted-foreground tabular-nums">
                  {activeInspect.width}×{activeInspect.height} px · {formatBytes(activeInspect.blob.size)}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {pages.length > 1 && (
                  <>
                    <ActionTooltip label="Previous image">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Previous image"
                        disabled={inspectIdx <= 0}
                        onClick={() => setInspectIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
                      >
                        <ChevronLeft className="size-4" />
                      </Button>
                    </ActionTooltip>
                    <span className="px-1 font-mono text-xs text-foreground tabular-nums">
                      {inspectIdx + 1} / {pages.length}
                    </span>
                    <ActionTooltip label="Next image">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Next image"
                        disabled={inspectIdx >= pages.length - 1}
                        onClick={() =>
                          setInspectIdx((i) => (i !== null && i < pages.length - 1 ? i + 1 : i))
                        }
                      >
                        <ChevronRight className="size-4" />
                      </Button>
                    </ActionTooltip>
                  </>
                )}
                <ActionTooltip label="Download image">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download image"
                    onClick={() => downloadBlob(activeInspect.blob, activeInspect.filename)}
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Close preview">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Close preview"
                    onClick={() => setInspectIdx(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
            </div>
            <div className="p-4 bg-surface-sunken flex-1 overflow-auto flex items-center justify-center min-h-[320px]">
              <img
                src={activeInspect.url}
                alt={`Page ${activeInspect.pageNum}`}
                className="max-w-full max-h-[72dvh] w-auto h-auto rounded-md shadow-[var(--shadow-floating)] object-contain bg-white"
              />
            </div>
          </>
        )}
      </AppDialog>
    </div>
  );
};

export default PdfToImageTool;
