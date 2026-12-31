import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Check, Copy, Download, Eraser, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HelpTooltip } from '@/components/ui/tooltip';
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
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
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

  return (
    <div className="space-y-5">
      {!sourceFile && !inspecting && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to inspect, edit, or strip document metadata"
          formatsLabel="PDF · Preserves pages & fonts losslessly"
          maxSizeLabel="Max 50 MB in browser memory"
          onFileSelected={handleFileSelected}
        />
      )}

      {inspecting && <ProcessingStatusBar status="Reading PDF Info dictionary..." progress={null} />}
      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && pageCount > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([
              { key: 'title', label: 'Document Title', placeholder: 'e.g. Quarterly Report 2026' },
              { key: 'author', label: 'Author', placeholder: 'e.g. Jane Doe' },
              { key: 'subject', label: 'Subject', placeholder: 'Document summary' },
              { key: 'keywords', label: 'Keywords (comma-separated)', placeholder: 'report, finance, 2026' },
              { key: 'creator', label: 'Creator App', placeholder: 'e.g. RazWebTools' },
              { key: 'producer', label: 'Producer Engine', placeholder: 'e.g. pdf-lib' },
            ] as const).map((field) => (
              <div key={field.key} className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">{field.label}</label>
                <input
                  type="text"
                  value={tags[field.key]}
                  placeholder={field.placeholder}
                  onChange={(e) => {
                    setStripMode(false);
                    setTags((prev) => ({ ...prev, [field.key]: e.target.value }));
                  }}
                  className="w-full h-11 px-3 text-sm bg-background border border-border rounded-md"
                />
              </div>
            ))}
          </div>

          {(dates.created || dates.modified) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-muted-foreground pt-2 border-t border-border/60">
              <div className="truncate">
                <span>Created: </span>
                <strong className="text-foreground">{dates.created ? dates.created.slice(0, 19).replace('T', ' ') : '—'}</strong>
              </div>
              <div className="truncate">
                <span>Modified: </span>
                <strong className="text-foreground">{dates.modified ? dates.modified.slice(0, 19).replace('T', ' ') : '—'}</strong>
              </div>
            </div>
          )}

          <div className="border-y border-border py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-muted-foreground block">Pages</span>
              <span className="font-semibold text-foreground">{pageCount}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Input size</span>
              <span className="font-semibold text-foreground">{formatBytes(sourceFile.size)}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Title set</span>
              <span className="font-semibold text-foreground">{tags.title.trim() ? 'Yes' : 'Empty'}</span>
            </div>
            <div>
              <span className="text-[11px] text-muted-foreground block">Mode</span>
              <span className="font-semibold text-foreground">Lossless remux + XMP sync</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Button type="button" variant="outline" onClick={handleCopyJson} className="min-h-[44px]">
              {copiedJson ? <Check className="w-4 h-4 mr-1.5 text-success-ink" /> : <Copy className="w-4 h-4 mr-1.5" />}
              {copiedJson ? 'Copied JSON' : 'Copy JSON Report'}
            </Button>
            <div className="inline-flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                disabled={job.processing}
                onClick={() => savePdfWithMetadata(true)}
                className="flex-1 min-h-[44px]"
              >
                <Eraser className="w-4 h-4 mr-1.5" />
                Strip All Metadata
              </Button>
              <HelpTooltip
                label="About Strip All Metadata"
                text="Deletes Title, Author, Subject, Keywords, Creator, Producer, Created/Modified timestamps, and the embedded XMP XML stream."
              />
            </div>
            <Button
              type="button"
              disabled={job.processing}
              onClick={() => savePdfWithMetadata(false)}
              className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Save className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Saving...' : 'Save Metadata PDF'}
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
          <PdfOutputPreview blob={job.snapshot.blob} label="Updated PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => job.snapshot && triggerDownload(job.snapshot.url, job.snapshot.filename)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Updated PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfMetadataTool;
