import React, { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { ArrowDown, ArrowUp, Download, Files, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import { validatePdfFile } from '@/lib/pdfJsLoader';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
import {
  EstimatePanel,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface PdfItem {
  id: string;
  file: File;
  pageCount: number;
}

const MergePdfTool = () => {
  const [pdfs, setPdfs] = useState<PdfItem[]>([]);
  const [loadingCount, setLoadingCount] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const job = useToolJob<{ pageCount: number; totalInputBytes: number }>();

  const settingsKey = pdfs.map((p) => `${p.id}:${p.file.size}:${p.pageCount}`).join('|');

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleAddFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    job.setError('');

    const incoming = Array.from(files);
    const currentTotal = pdfs.reduce((acc, p) => acc + p.file.size, 0);
    const nextTotal = currentTotal + incoming.reduce((acc, f) => acc + f.size, 0);
    if (nextTotal > MAX_MEDIA_FILE_BYTES) {
      job.setError('Total combined PDF size exceeds the 250 MB browser safety limit.');
      return;
    }

    for (const file of incoming) {
      const err = validatePdfFile(file);
      if (err) {
        job.setError(`"${file.name}": ${err}`);
        return;
      }
    }

    setLoadingCount(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const loaded: PdfItem[] = [];
      for (const file of incoming) {
        try {
          const buf = await file.arrayBuffer();
          const doc = await PDFDocument.load(buf);
          loaded.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
            file,
            pageCount: doc.getPageCount(),
          });
        } catch {
          job.setError(
            `"${file.name}": Could not read PDF. Encrypted or password-protected PDFs cannot be merged locally.`
          );
          return;
        }
      }
      setPdfs((prev) => [...prev, ...loaded]);
    } finally {
      setLoadingCount(false);
    }
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pdfs.length) return;
    setPdfs((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const totalPages = pdfs.reduce((acc, p) => acc + p.pageCount, 0);
  const totalInputBytes = pdfs.reduce((acc, p) => acc + p.file.size, 0);

  const handleMerge = async () => {
    if (pdfs.length < 2) {
      job.setError('Add at least 2 PDF files to merge.');
      return;
    }

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`,
      filename: `raztool_merged_${pdfs.length}files_${totalPages}p.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: totalPages, totalInputBytes },
      execute: async ({ setStatus, setProgress }) => {
        const { PDFDocument } = await import('pdf-lib');
        const merged = await PDFDocument.create();

        for (let i = 0; i < pdfs.length; i++) {
          const item = pdfs[i];
          setStatus(`Copying pages from ${item.file.name} (${i + 1}/${pdfs.length})...`);
          const bytes = await item.file.arrayBuffer();
          const srcDoc = await PDFDocument.load(bytes);
          const copied = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
          copied.forEach((page) => merged.addPage(page));
          setProgress(Math.round(((i + 1) / pdfs.length) * 100));
        }

        setStatus('Saving merged PDF...');
        const savedBytes = await merged.save();
        return new Blob([new Uint8Array(savedBytes)], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    setPdfs([]);
  };

  const busy = job.processing || loadingCount;

  return (
    <div className="space-y-5">
      <div
        role="button"
        tabIndex={busy ? -1 : 0}
        aria-disabled={busy}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!busy && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          if (!busy) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          busy ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center mb-2">
          <Plus className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-foreground">
          {loadingCount
            ? 'Inspecting PDF pages...'
            : pdfs.length === 0
              ? 'Add 2 or more PDF files to combine'
              : 'Add more PDF files'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple PDFs · Preserves vector text, fonts, and links locally
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="application/pdf,.pdf"
          disabled={busy}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </div>

      {pdfs.length === 0 && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {pdfs.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground font-mono">
              Merge order ({pdfs.length} {pdfs.length === 1 ? 'file' : 'files'} · {totalPages} total pages)
            </span>
            <button
              type="button"
              onClick={handleReset}
              disabled={busy}
              className="min-h-[36px] px-2 text-xs text-muted-foreground hover:text-foreground rounded"
            >
              Clear all
            </button>
          </div>

          <ul className="divide-y divide-border border border-border rounded-md bg-background">
            {pdfs.map((item, idx) => (
              <li key={item.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-foreground truncate" title={item.file.name}>
                      {item.file.name}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {item.pageCount} {item.pageCount === 1 ? 'page' : 'pages'} · {formatBytes(item.file.size)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${item.file.name} up`}
                    disabled={busy || idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.file.name} down`}
                    disabled={busy || idx === pdfs.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    disabled={busy}
                    onClick={() => setPdfs((prev) => prev.filter((x) => x.id !== item.id))}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <EstimatePanel
            items={[
              { label: 'PDF files', value: `${pdfs.length}` },
              { label: 'Combined pages', value: `${totalPages}` },
              { label: 'Total input', value: formatBytes(totalInputBytes) },
              { label: 'Mode', value: 'Lossless page copy' },
            ]}
          />

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              onClick={handleMerge}
              disabled={busy || pdfs.length < 2}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Files className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Merging PDFs...' : `Merge ${pdfs.length} PDFs (${totalPages}p)`}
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

      {job.snapshot && job.isStale && <StaleResultNotice message="PDF list or order changed — merge again to update." />}

      {job.snapshot && !job.isStale && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Merged PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Merged PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MergePdfTool;
