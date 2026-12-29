import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { triggerDownload } from '@/lib/utils';
import { AlertTriangle, Download, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import {
  loadPdfJs,
  MAX_PDF_PAGES,
  renderSinglePdfPagePreview,
  validatePdfFile,
} from '@/lib/pdfJsLoader';
import {
  createInitialPdfPageScope,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from '@/lib/pdfPageRanges';
import { useObjectUrl } from '@/lib/useObjectUrl';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview, PdfPageNavigator, PdfPageScopeSelector } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type FlattenMode = 'form' | 'visual';

const FlattenPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSizePt, setPageSizePt] = useState({ w: 595, h: 842 });
  const [fieldCount, setFieldCount] = useState(0);
  const [mode, setMode] = useState<FlattenMode>('form');
  const [inspecting, setInspecting] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const previewThumb = useObjectUrl();
  const [pageScope, setPageScope] = useState<PdfPageScopeState>(() => createInitialPdfPageScope(1));

  const job = useToolJob<{ mode: FlattenMode }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${mode}:${JSON.stringify(pageScope)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    job.setError('');
    setInspecting(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const [doc, info] = await Promise.all([
        PDFDocument.load(await file.arrayBuffer()),
        renderSinglePdfPagePreview(file, 1, 520),
      ]);
      const fields = doc.getForm().getFields();
      job.clearResult();
      setSourceFile(file);
      setPageCount(info.pageCount);
      setCurrentPage(1);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      setFieldCount(fields.length);
      setMode(fields.length > 0 ? 'form' : 'visual');
      setPageScope(createInitialPdfPageScope(info.pageCount));
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
      else previewThumb.clear();
    } catch {
      job.setError(`"${file.name}" could not be inspected. Encrypted or corrupted PDFs must be unlocked first.`);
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
      const info = await renderSinglePdfPagePreview(sourceFile, clamped, 520);
      setPageSizePt({ w: info.widthPt, h: info.heightPt });
      if (info.thumbUrl) previewThumb.setUrl(info.thumbUrl);
    } catch {
      // Keep prior preview if transient decode error occurs.
    } finally {
      setPageLoading(false);
    }
  };

  const resolvedScope = pageCount > 0 ? resolvePdfPageScope(pageScope, pageCount) : { pages: [] };
  const currentIncluded = resolvedScope.pages.includes(currentPage);

  const handleFlatten = async () => {
    if (!sourceFile) return;
    const parsed = resolvePdfPageScope(pageScope, pageCount);
    if (parsed.error) {
      job.setError(parsed.error);
      return;
    }
    const targetSet = new Set(parsed.pages);
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel:
        mode === 'form'
          ? `PDF · Form Fields Flattened (${parsed.pages.length}/${pageCount}p)`
          : `PDF · Visually Flattened (${parsed.pages.length}/${pageCount}p)`,
      filename: `${base}_flattened.pdf`,
      verifyKind: 'pdf',
      meta: { mode },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        const bytes = await sourceFile.arrayBuffer();
        if (mode === 'form') {
          setStatus('Flattening interactive AcroForm fields...');
          setProgress(35);
          const { PDFDocument } = await import('pdf-lib');
          if (parsed.pages.length === pageCount) {
            const doc = await PDFDocument.load(bytes);
            doc.getForm().flatten();
            setProgress(85);
            const out = await doc.save();
            setProgress(100);
            return new Blob([out.buffer as ArrayBuffer], { type: 'application/pdf' });
          }

          const srcDoc = await PDFDocument.load(bytes.slice(0));
          const flatDoc = await PDFDocument.load(bytes.slice(0));
          flatDoc.getForm().flatten();
          const outDoc = await PDFDocument.create();
          for (let i = 1; i <= pageCount; i++) {
            if (isCancelled()) throw new Error('Cancelled');
            const donor = targetSet.has(i) ? flatDoc : srcDoc;
            const [copied] = await outDoc.copyPages(donor, [i - 1]);
            outDoc.addPage(copied);
          }
          setProgress(85);
          const out = await outDoc.save();
          setProgress(100);
          return new Blob([out.buffer as ArrayBuffer], { type: 'application/pdf' });
        }

        let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
        try {
          setStatus('Flattening selected pages cleanly...');
          setProgress(5);
          const data = new Uint8Array(bytes);
          const pdfjs = await loadPdfJs();
          loadingTask = pdfjs.getDocument({ data });
          const doc = await loadingTask.promise;

          if (doc.numPages > MAX_PDF_PAGES) {
            throw new Error(
              `PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported for visual flattening).`
            );
          }

          const { PDFDocument } = await import('pdf-lib');
          const srcPdfDoc = await PDFDocument.load(bytes);
          const outDoc = await PDFDocument.create();

          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Cancelled');
            if (!targetSet.has(i)) {
              const [copied] = await outDoc.copyPages(srcPdfDoc, [i - 1]);
              outDoc.addPage(copied);
              setProgress(10 + Math.round((i / doc.numPages) * 80));
              continue;
            }

            setStatus(`Flattening page ${i} of ${doc.numPages}...`);
            const page = await doc.getPage(i);
            const rawVp = page.getViewport({ scale: 1 });
            const vp = page.getViewport({ scale: 2.0 });

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable.');

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
            page.cleanup();

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Failed to encode flattened page.'))),
                'image/jpeg',
                0.92
              );
            });
            const jpgBytes = new Uint8Array(await blob.arrayBuffer());
            const img = await outDoc.embedJpg(jpgBytes);
            const outPage = outDoc.addPage([rawVp.width, rawVp.height]);
            outPage.drawImage(img, { x: 0, y: 0, width: rawVp.width, height: rawVp.height });
            setProgress(10 + Math.round((i / doc.numPages) * 80));
          }

          setStatus('Building flattened PDF...');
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
    setCurrentPage(1);
    setFieldCount(0);
    setPageScope(createInitialPdfPageScope(1));
  };

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to lock interactive forms or annotations"
          formatsLabel="PDF · Form flatten (vector) or Full visual flatten"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Scanning PDF form fields..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'} · ${fieldCount} interactive form ${fieldCount === 1 ? 'field' : 'fields'}`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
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
                  <span>Page {currentPage} is excluded from Target pages below and will remain editable.</span>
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

          {/* Flatten Controls (flat hairline layout) */}
          <div className={`space-y-4 ${previewThumb.url ? 'pt-3 border-t border-border' : ''}`}>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">Flatten method</span>
                <HelpTooltip
                  label="Compare flatten methods"
                  text="Form fields locks typed inputs while keeping text selectable. Visual flatten saves selected pages as pictures so signatures, stamps, and highlights stay fixed in place."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={mode === 'form'}
                  onClick={() => setMode('form')}
                  className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                    mode === 'form'
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  <span className="block font-semibold">Flatten Form Fields (Lossless)</span>
                  <span className="block text-[11px] opacity-80 mt-0.5">
                    Locks fillable form inputs into static vector text ({fieldCount} detected); markup annotations stay editable
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={mode === 'visual'}
                  onClick={() => setMode('visual')}
                  className={`min-h-[44px] text-left px-3 py-2 text-xs font-mono rounded border transition-colors ${
                    mode === 'visual'
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  <span className="block font-semibold">Visual Read-Only Flatten (2× DPI)</span>
                  <span className="block text-[11px] opacity-80 mt-0.5">
                    Renders selected pages into non-editable images with highlights and signatures baked in
                  </span>
                </button>
              </div>
            </div>

            {mode === 'visual' && (
              <p className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Visual flatten turns target pages into images; text will not be selectable and sticky notes are removed.</span>
              </p>
            )}

            <PdfPageScopeSelector
              pageCount={pageCount}
              scope={pageScope}
              onChange={setPageScope}
              onClearError={() => job.setError('')}
            />
          </div>

          {/* Unboxed Inline Summary */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5 border-y border-border/70 text-xs font-mono text-muted-foreground">
            <span>
              Pages: <strong className="text-foreground">{resolvedScope.pages.length} of {pageCount}</strong>
            </span>
            <span>
              Form fields: <strong className="text-foreground">{fieldCount}</strong>
            </span>
            <span>
              Method:{' '}
              <strong className="text-foreground">
                {mode === 'form' ? 'Vector form flatten' : 'Image raster flatten (2×)'}
              </strong>
            </span>
            <span>
              Text layer:{' '}
              <strong className="text-foreground">
                {mode === 'form' ? 'Preserved' : 'Non-selectable on target pages'}
              </strong>
            </span>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || Boolean(resolvedScope.error)}
              onClick={handleFlatten}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Layers className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Flattening...' : 'Flatten & Export PDF'}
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
          <PdfOutputPreview blob={job.snapshot.blob} label="Flattened PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Flattened PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default FlattenPdfTool;
