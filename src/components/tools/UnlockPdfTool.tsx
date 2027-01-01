import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  Info,
  KeyRound,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { assemblePdfFromJpegPages, type PdfPageImage } from '@/lib/pdfBuilder';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { useIsMobile } from '@/lib/useIsMobile';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

type QualityMode = 'standard' | 'print';

const UnlockPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [isEncrypted, setIsEncrypted] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [qualityMode, setQualityMode] = useState<QualityMode>('print');
  const [checking, setChecking] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const job = useToolJob<{ pageCount: number }>();
  const { syncSettingsKey } = job;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${password}:${qualityMode}`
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
    setChecking(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const bytes = await file.arrayBuffer();
      let encrypted = false;
      try {
        await PDFDocument.load(bytes);
      } catch {
        encrypted = true;
      }
      job.clearResult();
      setSourceFile(file);
      setIsEncrypted(encrypted);
      setPassword('');
    } finally {
      setChecking(false);
    }
  };

  const handleUnlock = async () => {
    if (!sourceFile) return;
    if (isEncrypted && !password) {
      job.setError('Enter the current PDF password to unlock this document.');
      return;
    }

    const base = stripExtension(sourceFile.name);
    const renderScale = qualityMode === 'print' ? 2.0 : 1.5;
    const jpegQuality = qualityMode === 'print' ? 0.92 : 0.85;

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: 'PDF · Unlocked',
      filename: `${base}_unlocked.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: 0 },
      execute: async ({ setStatus, setProgress, isCancelled }) => {
        if (!isEncrypted) {
          setStatus('Saving clean unencrypted PDF...');
          setProgress(50);
          const { PDFDocument } = await import('pdf-lib');
          const doc = await PDFDocument.load(await sourceFile.arrayBuffer());
          const out = await doc.save();
          setProgress(100);
          return new Blob([out.buffer as ArrayBuffer], { type: 'application/pdf' });
        }

        let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
        try {
          setStatus('Verifying PDF password locally...');
          setProgress(5);
          const data = new Uint8Array(await sourceFile.arrayBuffer());
          const pdfjs = await loadPdfJs();
          loadingTask = pdfjs.getDocument({ data, password });

          let doc: PDFDocumentProxy;
          try {
            doc = await loadingTask.promise;
          } catch (openErr: unknown) {
            const errObj = openErr as { name?: string; message?: string };
            const name = errObj?.name || '';
            const msg = String(errObj?.message || '');
            if (name === 'PasswordException' || /password/i.test(msg)) {
              throw new Error('Incorrect password. Please double-check and try again.');
            }
            throw new Error('Could not open this PDF. It may use an unsupported encryption scheme.');
          }

          if (doc.numPages > MAX_PDF_PAGES) {
            throw new Error(
              `PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported in browser memory).`
            );
          }

          const renderedPages: PdfPageImage[] = [];
          for (let i = 1; i <= doc.numPages; i++) {
            if (isCancelled()) throw new Error('Cancelled');
            setStatus(`Unlocking page ${i} of ${doc.numPages}...`);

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

            const blob = await new Promise<Blob>((resolve, reject) => {
              canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Failed to encode unlocked page.'))),
                'image/jpeg',
                jpegQuality
              );
            });
            renderedPages.push({
              jpegBytes: new Uint8Array(await blob.arrayBuffer()),
              widthPx: canvas.width,
              heightPx: canvas.height,
              boxWidthPt: rawVp.width,
              boxHeightPt: rawVp.height,
            });
            setProgress(10 + Math.round((i / doc.numPages) * 80));
          }

          setStatus('Assembling unlocked PDF...');
          const outBlob = assemblePdfFromJpegPages(renderedPages, 'fit', 0);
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
    setIsEncrypted(null);
    setPassword('');
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);
  const modifiedCount = qualityMode !== 'print' ? 1 : 0;

  const customizeFields = (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <span className="text-xs font-semibold text-foreground">Output render clarity</span>
        <HelpTooltip
          label="About output render clarity"
          text="2× keeps print text crisp, while 1.5× produces a smaller file. Unlocked encrypted pages save as flat images."
        />
      </div>
      <SegmentedControl
        value={qualityMode}
        onValueChange={setQualityMode}
        ariaLabel="Output render clarity"
        size="sm"
        options={[
          { value: 'print', label: '2× High Clarity' },
          { value: 'standard', label: '1.5× Compact' },
        ]}
      />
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
            title="Drop a locked PDF to unlock it locally"
            formatsHint="PDF · requires known password"
            limitHint="Max 50 MB · password stays local"
            disabled={checking}
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
          <ProcessingStageOverlay
            open={checking}
            title="Checking PDF encryption…"
            progress={null}
            stage="process"
            detail="Inspecting security dictionary locally"
          />
        </div>
      )}

      {sourceFile && isEncrypted !== null && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={job.processing || undefined}
            aria-hidden={job.processing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Unified flat single-row toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {isEncrypted ? 'Password protected' : 'Unencrypted'}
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
                      disabled={job.processing}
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
                      disabled={job.processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                {isEncrypted && (
                  <CustomizeToggle
                    open={customizeOpen}
                    onToggle={() => setCustomizeOpen((v) => !v)}
                    controlsId="unlock-pdf-customize"
                    modifiedCount={modifiedCount}
                    className="ml-auto sm:ml-0"
                  />
                )}

                {hasFreshResult ? (
                  <Button
                    type="button"
                    onClick={() => {
                      if (!job.snapshot) return;
                      triggerDownload(job.snapshot.url, job.snapshot.filename);
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download PDF
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={job.processing}
                    disabled={job.processing || (isEncrypted && !password)}
                    onClick={handleUnlock}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Unlock className="size-4" />}
                    Unlock PDF
                  </Button>
                )}
              </div>
            </div>

            {isEncrypted && (
              <>
                {!isMobile && (
                  <CollapsiblePanel open={customizeOpen} id="unlock-pdf-customize">
                    <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                      {customizeFields}
                    </div>
                  </CollapsiblePanel>
                )}
                {isMobile && (
                  <AppDrawer
                    open={customizeOpen}
                    onOpenChange={setCustomizeOpen}
                    title="Customize render clarity"
                    description="Balance sharpness and output file size."
                  >
                    {customizeFields}
                  </AppDrawer>
                )}
              </>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {isEncrypted ? (
                <>
                  <div className="space-y-1.5 max-w-md">
                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor="pdf-password"
                        className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5"
                      >
                        <KeyRound className="size-3.5 text-muted-foreground" />
                        Current PDF password
                      </label>
                      <HelpTooltip
                        label="Why is the current password needed?"
                        text="Your browser needs the existing password to open the file and save a new copy without the lock."
                      />
                    </div>
                    <div className="relative">
                      <Input
                        id="pdf-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (job.error) job.setError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleUnlock();
                        }}
                        placeholder="Enter document password..."
                        className="pr-11 font-mono"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                    <span>
                      Encrypted PDFs rebuild unlocked pages as flat images ({qualityMode === 'print' ? '2× DPI' : '1.5× DPI'}), so text will not be selectable.
                    </span>
                  </p>
                </>
              ) : (
                <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Info className="size-3.5 shrink-0 text-primary" />
                  <span>This PDF has no password lock. You can still export a clean copy with original vectors intact.</span>
                </p>
              )}

              {job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Settings changed. Unlock again to update the download.
                </p>
              )}
              {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
            </div>
          </div>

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
                      {job.snapshot.filename} · {formatBytes(job.snapshot.size)}
                    </p>
                  </div>
                </div>
                <ActionTooltip label="Download unlocked PDF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download unlocked PDF"
                    onClick={() => {
                      if (!job.snapshot) return;
                      triggerDownload(job.snapshot.url, job.snapshot.filename);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <PdfOutputPreview blob={job.snapshot.blob} label="Unlocked PDF preview" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Unlocking PDF…'}
            progress={job.progress}
            stage="process"
            detail={isEncrypted ? 'Decrypting and rebuilding pages locally' : 'Saving clean copy'}
            onCancel={() => {
              job.cancel();
              toast.info('Unlock cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default UnlockPdfTool;
