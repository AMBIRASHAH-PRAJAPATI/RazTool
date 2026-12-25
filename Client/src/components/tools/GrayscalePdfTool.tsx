import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Contrast, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, MAX_PDF_PAGES, renderSinglePdfPagePreview, validatePdfFile } from '@/lib/pdfJsLoader';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview, PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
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

type ToneMode = 'grayscale' | 'high-contrast';
type PrintDpiMode = 'standard' | 'print';

const GrayscalePdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const previewThumb = useObjectUrl();
  const [pageLoading, setPageLoading] = useState(false);
  const [toneMode, setToneMode] = useState<ToneMode>('grayscale');
  const [dpiMode, setDpiMode] = useState<PrintDpiMode>('print');
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ pageCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${toneMode}:${dpiMode}:${JSON.stringify(pageScope)}`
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
    job.clearResult();
    job.setError('');
    setSourceFile(file);
    setCurrentPage(1);
    setPageLoading(true);
    try {
      const info = await renderSinglePdfPagePreview(file, 1, 480);
      setPageCount(info.pageCount);
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      setPageCount(0);
      previewThumb.clear();
    } finally {
      setPageLoading(false);
    }
  };

  const handlePageChange = async (nextPage: number) => {
    if (!sourceFile || pageCount <= 0) return;
    const clamped = Math.max(1, Math.min(pageCount, nextPage));
    setCurrentPage(clamped);
    setPageLoading(true);
    try {
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 480);
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Keep prior preview
    } finally {
      setPageLoading(false);
    }
  };

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const effPageCount = Math.max(1, pageCount);
    const resolvedScope = resolvePdfPageScope(pageScope, effPageCount);
    if (resolvedScope.error) {
      job.setError(resolvedScope.error);
      return;
    }
    const targetSet = new Set(resolvedScope.pages);
    const base = stripExtension(sourceFile.name);
    const renderScale = dpiMode === 'print' ? 2.0 : 1.5;
    const jpegQuality = dpiMode === 'print' ? 0.9 : 0.84;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel:
        toneMode === 'high-contrast'
          ? `PDF · B&W High Contrast (${resolvedScope.pages.length}/${effPageCount}p)`
          : `PDF · Grayscale (${resolvedScope.pages.length}/${effPageCount}p)`,
      filename: `${base}_${toneMode === 'high-contrast' ? 'bw' : 'grayscale'}.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: effPageCount },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;
        try {
          setStatus('Loading PDF pages...');
          setProgress(5);
          const data = new Uint8Array(await sourceFile.arrayBuffer());
          const pdfjs = await loadPdfJs();
          loadingTask = pdfjs.getDocument({ data });
          const doc = await loadingTask.promise;

          if (doc.numPages > MAX_PDF_PAGES) {
            throw new Error(
              `PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported in browser memory).`
            );
          }

          const { PDFDocument } = await import('pdf-lib');
          const srcPdfDoc = await PDFDocument.load(data.slice().buffer);
          const outDoc = await PDFDocument.create();
          const highContrast = toneMode === 'high-contrast';

          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Cancelled');
            if (!targetSet.has(i)) {
              const [copied] = await outDoc.copyPages(srcPdfDoc, [i - 1]);
              outDoc.addPage(copied);
              setProgress(10 + Math.round((i / doc.numPages) * 80));
              continue;
            }

            setStatus(`Converting page ${i} of ${doc.numPages}...`);

            const page = await doc.getPage(i);
            const rawVp = page.getViewport({ scale: 1 });
            const vp = page.getViewport({ scale: renderScale });

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable.');

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
            page.cleanup();

            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const d = imgData.data;
            for (let p = 0; p < d.length; p += 4) {
              const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
              const v = highContrast ? (lum >= 165 ? 255 : 0) : Math.round(lum);
              d[p] = v;
              d[p + 1] = v;
              d[p + 2] = v;
            }
            ctx.putImageData(imgData, 0, 0);

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) =>
                  b ? resolve(b) : reject(new Error('Failed to encode converted page.')),
                highContrast ? 'image/png' : 'image/jpeg',
                highContrast ? undefined : jpegQuality
              );
            });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const img = highContrast ? await outDoc.embedPng(bytes) : await outDoc.embedJpg(bytes);
            const outPage = outDoc.addPage([rawVp.width, rawVp.height]);
            outPage.drawImage(img, { x: 0, y: 0, width: rawVp.width, height: rawVp.height });

            setProgress(10 + Math.round((i / doc.numPages) * 80));
          }

          setStatus(highContrast ? 'Building B&W PDF...' : 'Building grayscale PDF...');
          const saved = await outDoc.save();
          setProgress(100);
          return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
        } finally {
          await loadingTask?.destroy();
        }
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
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a color PDF to convert to Grayscale or Print B&W"
          formatsLabel="PDF · Runs locally in browser"
          maxSizeLabel={`Max 50 MB · Up to ${MAX_PDF_PAGES} pages`}
          onFileSelected={handleFileSelected}
        />
      )}

      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${pageCount > 0 ? ` · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : ''} · Ready to convert`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {previewThumb.url && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
                <span>
                  Live {toneMode === 'high-contrast' ? 'B&W contrast' : 'grayscale'} tone preview
                </span>
                <PdfPageNavigator
                  page={currentPage}
                  pageCount={pageCount}
                  loading={pageLoading}
                  onChangePage={handlePageChange}
                />
              </div>
              <div className="flex justify-center bg-secondary/40 rounded-md p-4">
                <img
                  src={previewThumb.url}
                  alt={`PDF page ${currentPage} ${toneMode} preview`}
                  style={{
                    filter:
                      toneMode === 'high-contrast'
                        ? 'grayscale(100%) contrast(260%) brightness(106%)'
                        : 'grayscale(100%)',
                  }}
                  className="max-h-[340px] max-w-full w-auto rounded border border-border bg-white shadow-sm block"
                />
              </div>
            </div>
          )}

          <div className="space-y-4 p-4 rounded-md bg-background border border-border">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">Tone preset</span>
                  <HelpTooltip
                    label="About tone presets"
                    text="True Grayscale keeps smooth shading for photos. High-Contrast makes ink darker for crisp scanning and laser printing."
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded border border-border bg-card p-1">
                  {([
                    { id: 'grayscale', label: 'True Grayscale' },
                    { id: 'high-contrast', label: 'High-Contrast B&W' },
                  ] as const).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={toneMode === t.id}
                      onClick={() => setToneMode(t.id)}
                      className={`min-h-[40px] px-2.5 text-xs font-mono rounded-sm transition-colors ${
                        toneMode === t.id
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">Print clarity</span>
                  <HelpTooltip
                    label="About print clarity"
                    text="Print Sharp renders pages at 2x scale for clear fine text. Smaller File renders at 1.5x to keep file size lighter."
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5 rounded border border-border bg-card p-1">
                  {([
                    { id: 'print', label: 'Print Sharp (2×)' },
                    { id: 'standard', label: 'Smaller File (1.5×)' },
                  ] as const).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={dpiMode === d.id}
                      onClick={() => setDpiMode(d.id)}
                      className={`min-h-[40px] px-2.5 text-xs font-mono rounded-sm transition-colors ${
                        dpiMode === d.id
                          ? 'bg-accent text-accent-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {pageCount > 0 && (
              <PdfPageScopeSelector
                pageCount={pageCount}
                scope={pageScope}
                onChange={setPageScope}
                onClearError={() => job.setError('')}
              />
            )}
          </div>

          <WarningBanner message="Pages become images, so embedded text will not be selectable and file size may grow." />

          <EstimatePanel
            items={[
              { label: 'Input size', value: formatBytes(sourceFile.size) },
              { label: 'Color mode', value: toneMode === 'high-contrast' ? 'High-Contrast B&W' : 'Grayscale' },
              { label: 'Target pages', value: pageCount > 0 ? `${resolvedScope.pages.length} of ${pageCount}` : 'All' },
              { label: 'Text layer', value: 'Image pages (non-selectable)' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || Boolean(resolvedScope.error)}
              onClick={handleConvert}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Contrast className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Converting...' : 'Convert to Grayscale PDF'}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar status={job.statusText} progress={job.progress} onCancel={() => job.cancel()} />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Converted PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Grayscale PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default GrayscalePdfTool;
