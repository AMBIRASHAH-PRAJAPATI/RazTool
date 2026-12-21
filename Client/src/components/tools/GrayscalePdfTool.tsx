import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Contrast, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension } from '@/lib/imageUtils';
import { assemblePdfFromJpegPages, type PdfPageImage } from '@/lib/pdfBuilder';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { useToolJob } from '@/lib/useToolJob';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type ToneMode = 'grayscale' | 'high-contrast';
type PrintDpiMode = 'standard' | 'print';

const GrayscalePdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [toneMode, setToneMode] = useState<ToneMode>('grayscale');
  const [dpiMode, setDpiMode] = useState<PrintDpiMode>('print');

  const job = useToolJob<{ pageCount: number }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${toneMode}:${dpiMode}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }
    job.clearResult();
    job.setError('');
    setSourceFile(file);
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    const base = stripExtension(sourceFile.name);
    const renderScale = dpiMode === 'print' ? 2.0 : 1.5;
    const jpegQuality = dpiMode === 'print' ? 0.9 : 0.84;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: toneMode === 'high-contrast' ? 'PDF · B&W High Contrast' : 'PDF · Grayscale',
      filename: `${base}_${toneMode === 'high-contrast' ? 'bw' : 'grayscale'}.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: 0 },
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

          const outPages: PdfPageImage[] = [];
          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Cancelled');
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
            const highContrast = toneMode === 'high-contrast';
            for (let p = 0; p < d.length; p += 4) {
              let lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
              if (highContrast) {
                // Crisp contrast curve keeping white paper bright and ink dark
                lum = Math.max(0, Math.min(255, (lum - 128) * 1.45 + 135));
              }
              const v = Math.round(lum);
              d[p] = v;
              d[p + 1] = v;
              d[p + 2] = v;
            }
            ctx.putImageData(imgData, 0, 0);

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Failed to encode grayscale page.'))),
                'image/jpeg',
                jpegQuality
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

          setStatus('Building grayscale PDF...');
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

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · Ready to convert`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-md bg-background border border-border">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Tone preset</span>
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
              <span className="text-xs font-mono text-muted-foreground block">Print clarity</span>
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

          <EstimatePanel
            items={[
              { label: 'Input size', value: formatBytes(sourceFile.size) },
              { label: 'Color mode', value: toneMode === 'high-contrast' ? 'High-Contrast B&W' : 'Grayscale' },
              { label: 'Clarity', value: dpiMode === 'print' ? '2× Print DPI' : '1.5× Compact' },
              { label: 'Max pages', value: `${MAX_PDF_PAGES} pages` },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing}
              onClick={handleConvert}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Contrast className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Converting...' : 'Convert to Grayscale PDF'}
            </Button>
          </div>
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
