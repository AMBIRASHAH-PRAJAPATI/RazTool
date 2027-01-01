import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eraser,
  FilePlus2,
  RotateCcw,
  Save,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { stripExtension } from '@/lib/imageUtils';
import { validatePdfFile } from '@/lib/pdfJsLoader';
import {
  applyPdfMetadata,
  EMPTY_PDF_TAGS,
  type PdfTagsState,
} from '@/lib/pdfMetadataUtils';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const EMPTY_TAGS = EMPTY_PDF_TAGS;

const PdfMetadataTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [dates, setDates] = useState<{ created?: string; modified?: string }>({});
  const [tags, setTags] = useState<PdfTagsState>(EMPTY_TAGS);
  const [stripMode, setStripMode] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const job = useToolJob<{ stripped: boolean }>();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${stripMode}:${JSON.stringify(tags)}`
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
      const bytes = await file.arrayBuffer();
      const doc = await PDFDocument.load(bytes, { updateMetadata: false });
      job.clearResult();
      setSourceFile(file);
      setPageCount(doc.getPageCount());
      setStripMode(false);
      setTags({
        title: doc.getTitle() ?? '',
        author: doc.getAuthor() ?? '',
        subject: doc.getSubject() ?? '',
        keywords: doc.getKeywords() ?? '',
        creator: doc.getCreator() ?? '',
        producer: doc.getProducer() ?? '',
      });
      setDates({
        created: doc.getCreationDate()?.toISOString(),
        modified: doc.getModificationDate()?.toISOString(),
      });
    } catch {
      job.setError(`"${file.name}" could not be inspected. Encrypted or corrupted PDFs must be unlocked first.`);
    } finally {
      setInspecting(false);
    }
  };

  const handleCopyJson = async () => {
    if (!sourceFile) return;
    const report = {
      filename: sourceFile.name,
      sizeBytes: sourceFile.size,
      pages: pageCount,
      ...tags,
      ...dates,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      job.setError('Clipboard copy failed in this browser.');
    }
  };

  const savePdfWithMetadata = async (clearAll: boolean) => {
    if (!sourceFile) return;
    setStripMode(clearAll);
    const activeKey = `${sourceFile.name}:${sourceFile.size}:${clearAll}:${JSON.stringify(
      clearAll ? EMPTY_TAGS : tags
    )}`;
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey: activeKey,
      ext: 'pdf',
      formatLabel: clearAll ? 'PDF · Metadata stripped' : 'PDF · Metadata updated',
      filename: `${base}_${clearAll ? 'clean_meta' : 'metadata'}.pdf`,
      verifyKind: 'pdf',
      meta: { stripped: clearAll },
      execute: async ({ setStatus, setProgress }) => {
        setStatus(clearAll ? 'Stripping PDF metadata & XMP...' : 'Writing PDF metadata & syncing XMP...');
        setProgress(25);
        const bytes = await sourceFile.arrayBuffer();
        const res = await applyPdfMetadata(
          bytes,
          clearAll ? { mode: 'strip' } : { mode: 'update', tags }
        );
        if (clearAll) {
          setTags(EMPTY_TAGS);
          setDates({});
        } else {
          setDates({
            created: res.createdIso,
            modified: res.modifiedIso,
          });
        }
        setProgress(100);
        return new Blob([res.bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      },
    });
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setSourceFile(null);
    setPageCount(0);
    setTags(EMPTY_TAGS);
    setDates({});
  };

  const hasFreshResult = Boolean(job.snapshot && !job.isStale);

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
            title="Drop a PDF to view, edit, or strip metadata"
            formatsHint="PDF · lossless Info dictionary & XMP sync"
            limitHint="Max 50 MB"
            disabled={inspecting}
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
          <ProcessingStageOverlay
            open={inspecting}
            title="Reading PDF metadata…"
            progress={null}
            stage="process"
            detail="Parsing document Info dictionary"
          />
        </div>
      )}

      {sourceFile && pageCount > 0 && (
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
                  {formatBytes(sourceFile.size)} · {pageCount}p · Lossless XMP sync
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
                  <ActionTooltip label="Copy JSON">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Copy JSON report"
                      onClick={handleCopyJson}
                    >
                      {copiedJson ? <Check className="size-4 text-success-ink" /> : <Copy className="size-4" />}
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Strip all metadata">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Strip all metadata"
                      disabled={job.processing}
                      onClick={() => savePdfWithMetadata(true)}
                    >
                      <Eraser className="size-4" />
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
                    disabled={job.processing}
                    onClick={() => savePdfWithMetadata(false)}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!job.processing && <Save className="size-4" />}
                    Save metadata
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {([
                  { key: 'title', label: 'Document title', placeholder: 'e.g. Quarterly Report 2026' },
                  { key: 'author', label: 'Author', placeholder: 'e.g. A. Patel' },
                  { key: 'subject', label: 'Subject', placeholder: 'Document summary' },
                  { key: 'keywords', label: 'Keywords', placeholder: 'report, finance, 2026' },
                  { key: 'creator', label: 'Creator app', placeholder: 'e.g. RazWebTools' },
                  { key: 'producer', label: 'Producer engine', placeholder: 'e.g. pdf-lib' },
                ] as const).map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label
                      htmlFor={`pdf-meta-${field.key}`}
                      className="text-xs font-medium text-muted-foreground block"
                    >
                      {field.label}
                    </label>
                    <Input
                      id={`pdf-meta-${field.key}`}
                      type="text"
                      value={tags[field.key]}
                      placeholder={field.placeholder}
                      onChange={(e) => {
                        setStripMode(false);
                        setTags((prev) => ({ ...prev, [field.key]: e.target.value }));
                      }}
                    />
                  </div>
                ))}
              </div>

              {(dates.created || dates.modified) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono text-muted-foreground pt-3 border-t border-border-subtle tabular-nums">
                  <div className="truncate">
                    Created:{' '}
                    <strong className="text-foreground">
                      {dates.created ? dates.created.slice(0, 19).replace('T', ' ') : '—'}
                    </strong>
                  </div>
                  <div className="truncate">
                    Modified:{' '}
                    <strong className="text-foreground">
                      {dates.modified ? dates.modified.slice(0, 19).replace('T', ' ') : '—'}
                    </strong>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-border-subtle">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>Clear all fields, timestamps, and XMP XML</span>
                  <HelpTooltip
                    label="About Strip All Metadata"
                    text="Deletes Title, Author, Subject, Keywords, Creator, Producer, timestamps, and the embedded XMP stream."
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={job.processing}
                  onClick={() => savePdfWithMetadata(true)}
                >
                  <Eraser className="size-3.5" />
                  Strip all
                </Button>
              </div>

              {job.isStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Metadata changed. Save again to update the download.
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
                <ActionTooltip label="Download updated PDF">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download updated PDF"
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
              <PdfOutputPreview blob={job.snapshot.blob} label="Updated PDF preview" />
            </div>
          )}

          <ProcessingStageOverlay
            open={job.processing}
            title={job.statusText || 'Updating metadata…'}
            progress={job.progress}
            stage="process"
            detail="Syncing Info dictionary & XMP"
            onCancel={() => {
              job.cancel();
              toast.info('Metadata save cancelled');
            }}
          />
        </div>
      )}
    </div>
  );
};

export default PdfMetadataTool;
