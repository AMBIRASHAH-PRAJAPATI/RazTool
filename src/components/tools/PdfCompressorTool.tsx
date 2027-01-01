import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { triggerDownload } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { assemblePdfFromJpegPages, type PdfPageImage } from '@/lib/pdfBuilder';
import {
  MAX_PDF_PAGES,
  loadPdfJs,
  validatePdfFile,
} from '@/lib/pdfJsLoader';
import { computePerPageBudgetBytes, findBlobUnderTargetBytes } from '@/lib/targetSizeSearch';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';

const MAX_PAGE_WIDTH_OPTIONS = [
  { value: '1800', label: '1800 px' },
  { value: '1400', label: '1400 px' },
  { value: '1000', label: '1000 px' },
  { value: '800', label: '800 px' },
];

const TARGET_KB_PRESETS = [200, 500, 1000, 2000];

const DEFAULT_QUALITY = 0.75;
const DEFAULT_MAX_WIDTH = 1400;

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

const PdfCompressorTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previewThumbUrl, setPreviewThumbUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);

  const [compressMode, setCompressMode] = useState<'quality' | 'target'>('quality');
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [targetKb, setTargetKb] = useState(500);
  const [targetKbDraft, setTargetKbDraft] = useState('500');
  const [maxPageWidth, setMaxPageWidth] = useState(DEFAULT_MAX_WIDTH);

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const compressBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelledRef = useRef(false);
  const loadSeqRef = useRef(0);
  const job = useToolJob<{ pageCount: number; targetBytes?: number }>();
  const { syncSettingsKey } = job;

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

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
    syncSettingsKey(settingsKey);
  }, [syncSettingsKey, settingsKey]);

  const modifiedCustomCount = useMemo(() => {
    let n = 0;
    if (compressMode !== 'quality') n += 1;
    else if (Math.abs(quality - DEFAULT_QUALITY) > 0.001) n += 1;
    if (maxPageWidth !== DEFAULT_MAX_WIDTH) n += 1;
    return n;
  }, [compressMode, quality, maxPageWidth]);

  const busy = job.processing || inspecting;
  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      const msg = `"${file.name}": ${err}`;
      job.setError(msg);
      toast.error(msg, { id: 'compress-error' });
      return;
    }

    const mySeq = ++loadSeqRef.current;
    job.setError('');
    setInspecting(true);

    let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;
      if (loadSeqRef.current !== mySeq) return;
      if (doc.numPages > MAX_PDF_PAGES) {
        const msg = `"${file.name}": PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported).`;
        job.setError(msg);
        toast.error(msg, { id: 'compress-error' });
        return;
      }

      const firstPage = await doc.getPage(1);
      const rawVp = firstPage.getViewport({ scale: 1 });
      const thumbScale = Math.min(1, 560 / Math.max(rawVp.width, rawVp.height));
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
        canvas.toBlob(resolve, 'image/jpeg', 0.82)
      );
      if (loadSeqRef.current !== mySeq) return;

      job.clearResult();
      toast.dismiss('compress-error');
      setSourceFile(file);
      setPageCount(doc.numPages);
      setPreviewThumbUrl(thumbBlob ? URL.createObjectURL(thumbBlob) : '');
    } catch (err) {
      if (loadSeqRef.current === mySeq) {
        const msg =
          err instanceof Error
            ? `"${file.name}": Could not read PDF (${err.message}). Encrypted PDFs are not supported.`
            : `"${file.name}": Failed to load PDF.`;
        job.setError(msg);
        toast.error(msg, { id: 'compress-error' });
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
    setProcessingStage('engine');
    const base = sourceFile.name.replace(/\.[^.]+$/, '');
    const targetBytes = compressMode === 'target' ? targetKb * 1024 : undefined;

    const snap = await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${plural(pageCount, 'page')}`,
      filename: `${base}_compressed.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount, targetBytes },
      execute: async ({ setStatus, setProgress }) => {
        setStatus('Loading PDF engine…');
        const data = new Uint8Array(await sourceFile.arrayBuffer());
        const pdfjs = await loadPdfJs();
        const loadingTask = pdfjs.getDocument({ data });
        const encodedPages: PdfPageImage[] = [];
        let spentImageBytes = 0;

        try {
          setProcessingStage('process');
          const doc = await loadingTask.promise;
          const total = doc.numPages;
          for (let i = 1; i <= total; i++) {
            if (cancelledRef.current) throw new Error('Processing cancelled.');
            setStatus(`Compressing page ${i} of ${total}…`);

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
            setProgress(Math.round((i / total) * 90));
          }
        } finally {
          await loadingTask.destroy();
        }

        setProcessingStage('verify');
        setStatus('Assembling compressed PDF…');
        const outBlob = await assemblePdfFromJpegPages(encodedPages, 'fit');
        setProgress(100);
        return outBlob;
      },
    });

    if (snap) {
      toast.success('Compressed PDF ready');
    }
  };

  const handleResetSettings = () => {
    setCompressMode('quality');
    setQuality(DEFAULT_QUALITY);
    setTargetKb(500);
    setTargetKbDraft('500');
    setMaxPageWidth(DEFAULT_MAX_WIDTH);
    toast.info('Reset options to defaults');
  };

  const handleReset = () => {
    cancelledRef.current = true;
    job.clearResult();
    job.setError('');
    toast.dismiss('compress-error');
    setSourceFile(null);
    setPageCount(0);
    setPreviewThumbUrl('');
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
    toast.success('Download started');
  };

  const snapshotTarget = job.snapshot?.meta?.targetBytes;
  const missedTarget = Boolean(job.snapshot && snapshotTarget && job.snapshot.size > snapshotTarget);
  const outputIsLarger = Boolean(job.snapshot && sourceFile && job.snapshot.size > sourceFile.size);
  const deltaPct =
    sourceFile && job.snapshot
      ? Math.round(((sourceFile.size - job.snapshot.size) / sourceFile.size) * 100)
      : 0;

  const lastOutcome: 'success' | 'cancelled' | 'error' | null =
    job.snapshot && !job.isStale
      ? 'success'
      : job.error === 'Processing cancelled.'
        ? 'cancelled'
        : job.error
          ? 'error'
          : null;

  const modeSummary =
    compressMode === 'target' ? `≤ ${targetKb} KB` : `${Math.round(quality * 100)}%`;

  const customizeContent = (
    <div className="space-y-4">
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-foreground block">Compression mode</span>
            <SegmentedControl
              value={compressMode}
              onValueChange={setCompressMode}
              ariaLabel="Compression mode"
              size="sm"
              options={[
                { value: 'quality', label: 'Quality (%)' },
                { value: 'target', label: 'Target size (KB)' },
              ]}
            />
          </div>

          {compressMode === 'quality' ? (
            <SliderField
              id="pdf-compress-quality"
              label="JPEG quality"
              min={30}
              max={92}
              step={4}
              value={Math.round(quality * 100)}
              unit="%"
              disabled={busy}
              onValueChange={(pct) => setQuality(pct / 100)}
              hint="Lower quality shrinks scanned PDFs and image-heavy pages sharply."
            />
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {TARGET_KB_PRESETS.map((kb) => {
                  const active = targetKb === kb;
                  return (
                    <button
                      key={kb}
                      type="button"
                      aria-pressed={active}
                      disabled={busy}
                      onClick={() => {
                        setTargetKb(kb);
                        setTargetKbDraft(String(kb));
                      }}
                      className={`min-h-[36px] px-2.5 font-mono text-xs tabular-nums rounded-md border transition-colors ${
                        active
                          ? 'bg-primary text-primary-foreground border-primary font-semibold'
                          : 'bg-card text-foreground border-border-control/60 hover:border-border-strong'
                      }`}
                    >
                      {kb >= 1000 ? `${kb / 1000} MB` : `${kb} KB`}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="pdf-compress-target-kb" className="text-xs font-medium text-muted-foreground shrink-0">
                  Max KB
                </label>
                <Input
                  id="pdf-compress-target-kb"
                  type="number"
                  inputMode="numeric"
                  min={50}
                  max={20480}
                  disabled={busy}
                  value={targetKbDraft}
                  onChange={(e) => setTargetKbDraft(e.target.value)}
                  onBlur={(e) => commitTargetKb(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTargetKb(e.currentTarget.value);
                    }
                  }}
                  className="font-mono text-xs tabular-nums"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Auto-fits per-page compression to target ≤ {targetKb} KB.
              </p>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <span className="text-xs font-semibold text-foreground block">Page resolution limit</span>
          <SegmentedControl
            value={String(maxPageWidth)}
            onValueChange={(v) => setMaxPageWidth(Number(v))}
            ariaLabel="Page resolution limit"
            size="sm"
            options={MAX_PAGE_WIDTH_OPTIONS}
            className="flex-wrap"
          />
          <p className="text-[11px] text-muted-foreground">
            Lower pixel width helps multi-page PDFs meet tight portal limits (200 KB to 500 KB).
          </p>
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-border-subtle">
        <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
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
            formatsHint="PDF"
            limitHint={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
            disabled={busy}
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {plural(pageCount, 'page')} · {modeSummary} · {maxPageWidth} px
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
                  controlsId="compress-customize-panel"
                  modifiedCount={modifiedCustomCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handleDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    ref={compressBtnRef}
                    type="button"
                    loading={job.processing}
                    disabled={busy}
                    onClick={handleCompress}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Minimize2 className="size-4" />}
                    {compressMode === 'target' ? `Compress ≤ ${targetKb} KB` : 'Compress PDF'}
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="compress-customize-panel">
                <div className="px-4 py-4 sm:px-5 bg-surface-subtle/45">{customizeContent}</div>
              </CollapsiblePanel>
            )}

            {(job.error || (job.snapshot && job.isStale) || (previewThumbUrl && !hasFreshResult)) && (
              <div className="bg-surface-sunken/55 p-4 sm:p-5 space-y-3">
                {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

                {job.snapshot && job.isStale && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Compression settings changed. Compress again to refresh the download.
                  </p>
                )}

                {previewThumbUrl && !hasFreshResult && (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <img
                      src={previewThumbUrl}
                      alt="PDF page 1 preview"
                      className="max-h-[300px] w-auto rounded-[4px] bg-white shadow-[var(--shadow-bench)]"
                    />
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      Page 1 of {pageCount}
                    </span>
                  </div>
                )}
              </div>
            )}

            {hasFreshResult && job.snapshot && (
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
                      <p className="text-sm font-semibold text-foreground">Ready to download</p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                        {formatBytes(sourceFile.size)} → {formatBytes(job.snapshot.size)} ·{' '}
                        <span className="font-semibold text-foreground">
                          {deltaPct >= 0 ? `${deltaPct}% smaller` : `${Math.abs(deltaPct)}% larger`}
                        </span>
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label="Download compressed PDF">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Download compressed PDF"
                      onClick={handleDownload}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                {missedTarget && (
                  <p className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span>
                      Smallest size at {maxPageWidth} px limit is {formatBytes(job.snapshot.size)} (above {targetKb} KB). Try 800 px or 1000 px under Customize.
                    </span>
                  </p>
                )}

                {outputIsLarger && !missedTarget && (
                  <p className="inline-flex items-start gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span>
                      Compressed PDF ended up larger because pages were rasterized to images. Lower quality or resolution, or keep your original file.
                    </span>
                  </p>
                )}

                <PdfOutputPreview blob={job.snapshot.blob} label="Compressed PDF preview" />
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Compressing PDF…'}
            progress={job.progress}
            stage={processingStage}
            detail={`Optimizing ${plural(pageCount, 'page')} in your browser`}
            onCancel={() => {
              cancelledRef.current = true;
              job.cancel();
              toast.info('Compression cancelled');
            }}
            returnFocusRef={compressBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      {isMobile && (
        <AppDrawer
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          title="Customize compression"
          description="Choose quality or target KB and page resolution."
        >
          {customizeContent}
        </AppDrawer>
      )}
    </div>
  );
};

export default PdfCompressorTool;
