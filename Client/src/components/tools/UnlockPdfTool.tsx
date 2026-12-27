import { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { triggerDownload } from '@/lib/utils';
import { AlertTriangle, Download, Eye, EyeOff, Info, KeyRound, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
import { stripExtension } from '@/lib/imageUtils';
import { assemblePdfFromJpegPages, type PdfPageImage } from '@/lib/pdfBuilder';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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

  return (
    <div className="space-y-5">
      {!sourceFile && !checking && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a password-protected PDF to unlock it locally"
          formatsLabel="PDF · Decrypted locally in browser (known password required)"
          maxSizeLabel="Max 50 MB · Password never leaves your device"
          onFileSelected={handleFileSelected}
        />
      )}

      {checking && <ProcessingStatusBar status="Inspecting PDF encryption..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && isEncrypted !== null && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${isEncrypted ? 'Password protected' : 'Unencrypted'}`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          {isEncrypted && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="pdf-password" className="text-xs font-mono text-muted-foreground flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Current PDF password</span>
                  </label>
                  <HelpTooltip
                    label="Why is the current password needed?"
                    text="Your browser needs the existing password to open the file and save a new copy without the lock."
                  />
                </div>
                <div className="relative">
                  <input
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
                    className="w-full h-11 pl-3 pr-11 text-sm font-mono bg-background border border-border rounded-md"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-mono text-muted-foreground">Output render clarity</span>
                  <HelpTooltip
                    label="About output render clarity"
                    text="2x keeps print text crisp, while 1.5x produces a smaller file. Unlocked pages save as images, so text cannot be selected."
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {([
                    { id: 'print', label: 'High Clarity (2× DPI)' },
                    { id: 'standard', label: 'Standard & Compact (1.5× DPI)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={qualityMode === opt.id}
                      onClick={() => setQualityMode(opt.id)}
                      className={`min-h-[44px] px-3 text-xs font-mono rounded border transition-colors ${
                        qualityMode === opt.id
                          ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Encrypted PDFs rebuild unlocked pages as images, so text will not be selectable.</span>
              </p>
            </div>
          )}

          <div
            className={`flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono text-muted-foreground ${
              isEncrypted ? 'py-2.5 border-y border-border/70' : 'pb-3 border-b border-border/70'
            }`}
          >
            <span>
              Encryption: <strong className="text-foreground">{isEncrypted ? 'Protected' : 'None'}</strong>
            </span>
            <span>
              Clarity:{' '}
              <strong className="text-foreground">
                {isEncrypted ? (qualityMode === 'print' ? '2× Image' : '1.5× Image') : 'Original vectors kept'}
              </strong>
            </span>
            <span>
              Text layer:{' '}
              <strong className="text-foreground">{isEncrypted ? 'Non-selectable images' : 'Preserved'}</strong>
            </span>
            <span>Unlocked PDF</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            {!isEncrypted && (
              <p className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                <Info className="w-3.5 h-3.5 shrink-0 text-primary" />
                <span>This PDF has no password lock. You can still export a clean copy.</span>
              </p>
            )}
            <Button
              type="button"
              disabled={job.processing || (isEncrypted && !password)}
              onClick={handleUnlock}
              className="w-full sm:w-auto sm:ml-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Unlock className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Unlocking PDF...' : 'Unlock & Export PDF'}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => job.cancel()}
        />
      )}

      {job.snapshot && job.isStale && <StaleResultNotice />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Unlocked PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Unlocked PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default UnlockPdfTool;
