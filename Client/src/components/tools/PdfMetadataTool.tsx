import { useEffect, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { Check, Copy, Download, Eraser, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension } from '@/lib/imageUtils';
import { validatePdfFile } from '@/lib/pdfJsLoader';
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
  formatBytes,
} from './ToolWorkspaceShell';

interface PdfTagsState {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
}

const EMPTY_TAGS: PdfTagsState = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  creator: '',
  producer: '',
};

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
        setStatus(clearAll ? 'Stripping PDF metadata...' : 'Writing PDF metadata...');
        setProgress(25);
        const { PDFDocument, PDFName } = await import('pdf-lib');
        const bytes = await sourceFile.arrayBuffer();
        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        const infoDict = (doc as unknown as { getInfoDict: () => any }).getInfoDict();

        if (clearAll) {
          for (const key of Array.from(infoDict.keys())) {
            infoDict.delete(key);
          }
          doc.catalog.delete(PDFName.of('Metadata'));
          setTags(EMPTY_TAGS);
          setDates({});
        } else {
          const setOrDelete = (key: string, val: string, setter: (v: string) => void) => {
            const trimmed = val.trim();
            if (trimmed) setter(trimmed);
            else infoDict.delete(PDFName.of(key));
          };
          setOrDelete('Title', tags.title, (v) => doc.setTitle(v));
          setOrDelete('Author', tags.author, (v) => doc.setAuthor(v));
          setOrDelete('Subject', tags.subject, (v) => doc.setSubject(v));
          const kw = tags.keywords.trim();
          if (kw) doc.setKeywords([kw]);
          else infoDict.delete(PDFName.of('Keywords'));
          setOrDelete('Creator', tags.creator, (v) => doc.setCreator(v));
          setOrDelete('Producer', tags.producer, (v) => doc.setProducer(v));
          // Drop stale XMP XML stream so Info dictionary updates stay authoritative.
          doc.catalog.delete(PDFName.of('Metadata'));
        }

        setProgress(75);
        const outBytes = await doc.save({ updateFieldAppearances: false });
        setProgress(100);
        return new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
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
              { key: 'creator', label: 'Creator App', placeholder: 'e.g. RazTool' },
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-muted-foreground p-3 rounded-md bg-background border border-border">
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

          <EstimatePanel
            items={[
              { label: 'Pages', value: `${pageCount}` },
              { label: 'Input size', value: formatBytes(sourceFile.size) },
              { label: 'Title set', value: tags.title.trim() ? 'Yes' : 'Empty' },
              { label: 'Mode', value: 'Lossless remux' },
            ]}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Button type="button" variant="outline" onClick={handleCopyJson} className="min-h-[44px]">
              {copiedJson ? <Check className="w-4 h-4 mr-1.5 text-lime-600" /> : <Copy className="w-4 h-4 mr-1.5" />}
              {copiedJson ? 'Copied JSON' : 'Copy JSON Report'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={job.processing}
              onClick={() => savePdfWithMetadata(true)}
              className="min-h-[44px]"
            >
              <Eraser className="w-4 h-4 mr-1.5" />
              Strip All Metadata
            </Button>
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
