import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Download, Minimize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { assemblePdfFromJpegPages, type PdfPageImage } from '@/lib/pdfBuilder';
import { computePerPageBudgetBytes, findBlobUnderTargetBytes } from '@/lib/targetSizeSearch';
import { useToolJob } from '@/lib/useToolJob';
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

const MAX_PDF_BYTES = 50 * 1024 * 1024;
const MAX_PDF_PAGES = 80;

const MAX_PAGE_WIDTH_OPTIONS = [
  { label: 'Crisp (1800 px)', value: 1800 },
  { label: 'Standard (1400 px)', value: 1400 },
  { label: 'Compact (1000 px)', value: 1000 },
  { label: 'Light (800 px)', value: 800 },
];

const TARGET_KB_PRESETS = [200, 500, 1000, 2000];

async function loadPdfJs() {
  const [pdfjs, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
  return pdfjs;
}

const PdfCompressorTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewThumbUrl, setPreviewThumbUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);

  const [compressMode, setCompressMode] = useState<'quality' | 'target'>('quality');
  const [quality, setQuality] = useState(0.75);
  const [targetKb, setTargetKb] = useState(500);
  const [targetKbDraft, setTargetKbDraft] = useState('500');
  const [maxPageWidth, setMaxPageWidth] = useState(1400);

  const cancelledRef = useRef(false);
  const loadSeqRef = useRef(0);
  const job = useToolJob<{ pageCount: number; targetBytes?: number }>();

  useEffect(() => {
    return () => {
      if (previewThumbUrl) URL.revokeObjectURL(previewThumbUrl);
    };
  }, [previewThumbUrl]);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${sourceFile.lastModified}:${compressMode}:${
        compressMode === 'target' ? `${targetKb}kb` : quality.toFixed(2)
      }:${maxPageWidth}`
    : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      job.setError(`"${file.name}": Unsupported file type. Choose a PDF (.pdf) file.`);
      return;
    }
    if (file.size === 0) {
      job.setError(`"${file.name}": Selected PDF is empty (0 bytes).`);
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      job.setError(`"${file.name}": PDF exceeds the 50 MB browser limit.`);
      return;
    }

    const mySeq = ++loadSeqRef.current;
    job.setError('');
    setInspecting(true);

    let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;
      if (loadSeqRef.current !== mySeq) return;
      if (doc.numPages > MAX_PDF_PAGES) {
        job.setError(
          `"${file.name}": PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported in browser memory).`
        );
        return;
      }

      // Render page 1 preview thumbnail before replacing active workspace
      const firstPage = await doc.getPage(1);
      const rawVp = firstPage.getViewport({ scale: 1 });
      const thumbScale = Math.min(1, 520 / Math.max(rawVp.width, rawVp.height));
      const vp = firstPage.getViewport({ scale: thumbScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await firstPage.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      firstPage.cleanup();

      const thumbBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.8)
      );
      if (loadSeqRef.current !== mySeq) return;

      job.clearResult();
      setSourceFile(file);
      setPageCount(doc.numPages);
      setPreviewThumbUrl(thumbBlob ? URL.createObjectURL(thumbBlob) : '');
    } catch (err) {
      if (loadSeqRef.current === mySeq) {
        job.setError(
          err instanceof Error
            ? `"${file.name}": Could not read PDF (${err.message}). Encrypted or password-protected PDFs are not supported.`
            : `"${file.name}": Failed to load PDF.`
        );
      }
    } finally {
      await loadingTask?.destroy();
      if (loadSeqRef.current === mySeq) {
        setInspecting(false);
      }
    }
  };

  const commitTargetKb = (raw: string) => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) {
      setTargetKbDraft(String(targetKb));
      return;
    }
    const clean = Math.max(50, Math.min(20480, parsed));
    setTargetKb(clean);
    setTargetKbDraft(String(clean));
  };

  const handleCompress = async () => {
    if (!sourceFile) return;
    cancelledRef.current = false;
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const targetBytes = compressMode === 'target' ? targetKb * 1024 : undefined;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`,
      filename: `${base}_compressed.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount, targetBytes },
      execute: async ({ setStatus, setProgress }) => {
        const data = new Uint8Array(await sourceFile.arrayBuffer());
        const pdfjs = await loadPdfJs();
        const loadingTask = pdfjs.getDocument({ data });
        const encodedPages: PdfPageImage[] = [];
        let spentImageBytes = 0;

        try {
          const doc = await loadingTask.promise;
          const total = doc.numPages;
          for (let i = 1; i <= total; i++) {
            if (cancelledRef.current) throw new Error('Job cancelled.');
            setStatus(`Compressing page ${i} of ${total} locally...`);

            const page = await doc.getPage(i);
            const baseVp = page.getViewport({ scale: 1 });
            const scale = Math.min(2.0, maxPageWidth / Math.max(baseVp.width, baseVp.height));
            const vp = page.getViewport({ scale: Math.max(0.25, scale) });

            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(vp.width));
            canvas.height = Math.max(1, Math.round(vp.height));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable.');

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
            page.cleanup();

            const encodeAt = (q: number) =>
              new Promise<Blob>((resolve, reject) => {
                canvas.toBlob(
                  (b) => (b ? resolve(b) : reject(new Error(`Failed to encode page ${i}.`))),
                  'image/jpeg',
                  q
                );
              });

            const pageBudget = targetBytes
              ? computePerPageBudgetBytes(targetBytes, total, spentImageBytes, i - 1)
              : undefined;

            const blob = pageBudget
              ? await findBlobUnderTargetBytes(pageBudget, encodeAt, 0.08, 0.9)
              : await encodeAt(quality);

            const jpegBytes = new Uint8Array(await blob.arrayBuffer());
            spentImageBytes += jpegBytes.byteLength;
            encodedPages.push({
              jpegBytes,
              widthPx: canvas.width,
              heightPx: canvas.height,
              boxWidthPt: baseVp.width,
              boxHeightPt: baseVp.height,
            });
            setProgress(Math.round((i / total) * 100));
          }
        } finally {
          await loadingTask.destroy();
        }

        setStatus('Assembling compressed PDF...');
        return assemblePdfFromJpegPages(encodedPages, 'fit');
      },
    });
  };

  const handleResetSettings = () => {
    setCompressMode('quality');
    setQuality(0.75);
    setTargetKb(500);
    setTargetKbDraft('500');
    setMaxPageWidth(1400);
  };

  const handleReset = () => {
    cancelledRef.current = true;
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setPageCount(0);
    setPreviewThumbUrl('');
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const snapshotTarget = job.snapshot?.meta?.targetBytes;
  const missedTarget = Boolean(job.snapshot && snapshotTarget && job.snapshot.size > snapshotTarget);
  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size);
  const deltaPct =
    sourceFile && job.snapshot
      ? Math.round(((sourceFile.size - job.snapshot.size) / sourceFile.size) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept="application/pdf,.pdf"
          title={inspecting ? 'Reading PDF pages locally...' : 'Drop a PDF file to compress by quality or target KB'}
          formatsLabel="PDF"
          maxSizeLabel={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
          disabled={inspecting || job.processing}
          onFileSelected={handleFileSelected}
        />
      )}

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="application/pdf,.pdf"
            onFileSelected={handleFileSelected}
          />

          {previewThumbUrl && (
            <div className="flex flex-col items-center gap-1.5 bg-secondary/40 rounded-md p-3">
              <img
                src={previewThumbUrl}
                alt="PDF page 1 preview"
                className="max-h-[240px] w-auto rounded border border-border shadow-xs"
              />
              <span className="text-[11px] font-mono text-muted-foreground">
                Page 1 of {pageCount}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="grid grid-cols-2 gap-1 rounded border border-border bg-card p-1">
                {[
                  { id: 'quality' as const, label: 'Quality (%)' },
                  { id: 'target' as const, label: 'Target Size (KB)' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={compressMode === m.id}
                    disabled={job.processing}
                    onClick={() => setCompressMode(m.id)}
                    className={`min-h-[36px] text-xs font-mono rounded-sm transition-colors ${
                      compressMode === m.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {compressMode === 'quality' ? (
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">JPEG quality</span>
                    <span className="font-semibold text-foreground">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={0.92}
                    step={0.04}
                    disabled={job.processing}
                    value={quality}
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Lower quality shrinks scanned PDFs and image-heavy pages sharply.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-4 gap-1.5">
                    {TARGET_KB_PRESETS.map((kb) => (
                      <button
                        key={kb}
                        type="button"
                        aria-pressed={targetKb === kb}
                        disabled={job.processing}
                        onClick={() => {
                          setTargetKb(kb);
                          setTargetKbDraft(String(kb));
                        }}
                        className={`min-h-[36px] text-xs font-mono rounded border transition-colors ${
                          targetKb === kb
                            ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                            : 'bg-card text-muted-foreground border-border hover:text-foreground'
                        }`}
                      >
                        {kb >= 1000 ? `${kb / 1000} MB` : `${kb} KB`}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="pdf-compress-target-kb" className="text-xs font-mono text-muted-foreground shrink-0">
                      Max KB:
                    </label>
                    <input
                      id="pdf-compress-target-kb"
                      type="number"
                      inputMode="numeric"
                      min={50}
                      max={20480}
                      disabled={job.processing}
                      value={targetKbDraft}
                      onChange={(e) => setTargetKbDraft(e.target.value)}
                      onBlur={(e) => commitTargetKb(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitTargetKb(e.currentTarget.value);
                        }
                      }}
                      className="w-full h-10 px-3 text-xs font-mono bg-card border border-border rounded-md"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Auto-fits per-page compression so the output PDF targets ≤ {targetKb} KB.
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 rounded-md bg-background border border-border space-y-2">
              <span className="text-xs font-mono text-muted-foreground block">
                Page resolution limit
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {MAX_PAGE_WIDTH_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={maxPageWidth === opt.value}
                    disabled={job.processing}
                    onClick={() => setMaxPageWidth(opt.value)}
                    className={`min-h-[40px] px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                      maxPageWidth === opt.value
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-card text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground pt-1">
                Lower pixel width helps multi-page PDFs meet tight portal upload caps (e.g. 200 KB–500 KB).
              </p>
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Format', value: 'PDF' },
              { label: 'Pages', value: `${pageCount}` },
              {
                label: 'Compression',
                value: compressMode === 'target' ? `Target ≤ ${targetKb} KB` : `Quality ${Math.round(quality * 100)}%`,
              },
              { label: 'Page width limit', value: `${maxPageWidth} px` },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || inspecting}
              onClick={handleCompress}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Minimize2 className="w-4 h-4 mr-1.5" />
              {job.processing
                ? 'Compressing PDF...'
                : compressMode === 'target'
                  ? `Compress PDF ≤ ${targetKb} KB`
                  : 'Compress PDF'}
            </Button>
          </div>
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => {
            cancelledRef.current = true;
            job.cancel();
          }}
        />
      )}

      {job.snapshot && job.isStale && (
        <StaleResultNotice message="Compression settings changed — compress again to update the PDF." />
      )}

      {job.snapshot && !job.isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <p className="text-xs font-mono text-muted-foreground">
            Original: {formatBytes(sourceFile.size)} → Compressed: {formatBytes(job.snapshot.size)}{' '}
            <span className="font-semibold text-foreground">
              ({deltaPct >= 0 ? `${deltaPct}% smaller` : `${Math.abs(deltaPct)}% larger`})
            </span>
          </p>
          {missedTarget && (
            <WarningBanner
              message={`Smallest size at ${maxPageWidth}px page limit is ${formatBytes(job.snapshot.size)} (above ${targetKb} KB). Switch Page resolution limit to 800 px or 1000 px.`}
            />
          )}
          {outputIsLarger && !missedTarget && (
            <WarningBanner
              message="Compressed PDF ended up larger than your vector/compact original because pages were rasterized to images. Lower quality/resolution or keep your original PDF."
            />
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Compressed PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfCompressorTool;
