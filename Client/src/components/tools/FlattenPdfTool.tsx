import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import { assemblePdfFromJpegPages, type PdfPageImage } from '@/lib/pdfBuilder';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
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

type FlattenMode = 'form' | 'visual';

const FlattenPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [fieldCount, setFieldCount] = useState(0);
  const [mode, setMode] = useState<FlattenMode>('form');
  const [inspecting, setInspecting] = useState(false);

  const job = useToolJob<{ mode: FlattenMode }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${mode}`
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

    job.setError('');
    setInspecting(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const fields = doc.getForm().getFields();
      job.clearResult();
      setSourceFile(file);
      setPageCount(doc.getPageCount());
      setFieldCount(fields.length);
      setMode(fields.length > 0 ? 'form' : 'visual');
    } catch {
      job.setError(`"${file.name}" could not be inspected. Encrypted or corrupted PDFs must be unlocked first.`);
    } finally {
      setInspecting(false);
    }
  };

  const handleFlatten = async () => {
    if (!sourceFile) return;
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: mode === 'form' ? 'PDF · Form Fields Flattened' : 'PDF · Visually Flattened',
      filename: `${base}_flattened.pdf`,
      verifyKind: 'pdf',
      meta: { mode },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        if (mode === 'form') {
          setStatus('Flattening interactive AcroForm fields...');
          setProgress(35);
          const { PDFDocument } = await import('pdf-lib');
          const doc = await PDFDocument.load(await sourceFile.arrayBuffer());
          doc.getForm().flatten();
          setProgress(80);
          const out = await doc.save();
          setProgress(100);
          return new Blob([out.buffer as ArrayBuffer], { type: 'application/pdf' });
        }

        let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;
        try {
          setStatus('Flattening all layers and annotations...');
          setProgress(5);
          const data = new Uint8Array(await sourceFile.arrayBuffer());
          const pdfjs = await loadPdfJs();
          loadingTask = pdfjs.getDocument({ data });
          const doc = await loadingTask.promise;

          if (doc.numPages > MAX_PDF_PAGES) {
            throw new Error(
              `PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported for visual flattening).`
            );
          }

          const outPages: PdfPageImage[] = [];
          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Cancelled');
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
            outPages.push({
              jpegBytes: new Uint8Array(await blob.arrayBuffer()),
              widthPx: canvas.width,
              heightPx: canvas.height,
              boxWidthPt: rawVp.width,
              boxHeightPt: rawVp.height,
            });
            setProgress(10 + Math.round((i / doc.numPages) * 80));
          }

          setStatus('Building read-only PDF...');
          const outBlob = assemblePdfFromJpegPages(outPages, 'fit', 0);
          setProgress(100);
          return outBlob;
        } finally {
          await loadingTask?.destroy();
        }
      },
    });
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setPageCount(0);
    setFieldCount(0);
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

          <div className="space-y-3 p-4 rounded-md bg-background border border-border">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-mono text-muted-foreground">Flatten method</span>
              <HelpTooltip
                label="Compare flatten methods"
                text="Form fields locks typed inputs while keeping text selectable. Visual flatten saves pages as pictures so signatures, stamps, and highlights stay fixed in place."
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
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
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
                    : 'bg-card text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                <span className="block font-semibold">Visual Read-Only Flatten (2× DPI)</span>
                <span className="block text-[11px] opacity-80 mt-0.5">
                  Renders pages into non-editable images with highlights and signatures baked in
                </span>
              </button>
            </div>
          </div>

          {mode === 'visual' && (
            <WarningBanner message="Visual flatten turns pages into images. Text will not be selectable, file size may grow, and pop-up sticky note text is removed." />
          )}

          <EstimatePanel
            items={[
              { label: 'Pages', value: `${pageCount}` },
              { label: 'Form fields', value: `${fieldCount}` },
              { label: 'Method', value: mode === 'form' ? 'Vector form flatten' : 'Image raster flatten (2×)' },
              { label: 'Text layer', value: mode === 'form' ? 'Preserved (selectable)' : 'Image pages (non-selectable)' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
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
