import React, { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import { ArrowDown, ArrowUp, Download, FileImage, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import { type PdfPageSize, buildPdfFromImages } from '@/lib/pdfBuilder';
import { useToolJob } from '@/lib/useToolJob';
import {
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface ImageItem {
  id: string;
  file: File;
  thumbUrl: string;
}

const ImageToPdfTool = () => {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [pageSize, setPageSize] = useState<PdfPageSize>('a4');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const imagesRef = useRef<ImageItem[]>([]);
  const job = useToolJob<{ pageCount: number }>();

  imagesRef.current = images;

  useEffect(() => {
    return () => {
      imagesRef.current.forEach((item) => URL.revokeObjectURL(item.thumbUrl));
    };
  }, []);

  const settingsKey = `${images.map((i) => `${i.id}:${i.file.size}`).join('|')}::${pageSize}`;

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    job.setError('');

    const next: ImageItem[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
        job.setError(`"${file.name}": Unsupported image type. Use PNG, JPG, or WebP.`);
        return;
      }
      if (file.size === 0) {
        job.setError(`"${file.name}": Empty file.`);
        return;
      }
      next.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        file,
        thumbUrl: URL.createObjectURL(file),
      });
    }

    const total = [...images, ...next].reduce((acc, item) => acc + item.file.size, 0);
    if (total > MAX_MEDIA_FILE_BYTES) {
      next.forEach((item) => URL.revokeObjectURL(item.thumbUrl));
      job.setError('Total image size exceeds the 250 MB browser safety limit.');
      return;
    }

    setImages((prev) => [...prev, ...next]);
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleBuildPdf = async () => {
    if (images.length === 0) {
      job.setError('Add at least 1 image to create a PDF.');
      return;
    }

    const count = images.length;
    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${count} ${count === 1 ? 'page' : 'pages'}`,
      filename: `raztool_images_${count}p.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: count },
      execute: async ({ setStatus }) => {
        setStatus(`Generating ${count}-page PDF locally...`);
        return buildPdfFromImages(
          images.map((i) => i.file),
          pageSize
        );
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
    images.forEach((item) => URL.revokeObjectURL(item.thumbUrl));
    setImages([]);
  };

  return (
    <div className="space-y-5">
      <div
        role="button"
        tabIndex={job.processing ? -1 : 0}
        aria-disabled={job.processing}
        onClick={() => !job.processing && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!job.processing && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLDivElement>) => {
          e.preventDefault();
          if (!job.processing) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          job.processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <div className="w-10 h-10 rounded-md bg-accent text-accent-foreground border border-foreground/15 flex items-center justify-center mb-2">
          <Plus className="w-5 h-5" />
        </div>
        <p className="text-sm font-semibold text-foreground">
          {images.length === 0 ? 'Add PNG, JPG, or WebP images' : 'Add more images'}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Drag &amp; drop or choose multiple images · Processed locally into a multi-page PDF
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          disabled={job.processing}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="sr-only"
        />
      </div>

      {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {images.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground">
              Page order ({images.length} {images.length === 1 ? 'page' : 'pages'})
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="min-h-[36px] px-2 text-xs text-muted-foreground hover:text-foreground rounded"
            >
              Clear all
            </button>
          </div>

          <ul className="divide-y divide-border border border-border rounded-md bg-background">
            {images.map((item, idx) => (
              <li key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2.5">
                  <img
                    src={item.thumbUrl}
                    alt={`Page ${idx + 1} thumbnail`}
                    className="w-11 h-11 rounded object-cover border border-border bg-secondary shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                        P{idx + 1}
                      </span>
                      <p className="text-xs font-mono font-medium text-foreground truncate" title={item.file.name}>
                        {item.file.name}
                      </p>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{formatBytes(item.file.size)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Move ${item.file.name} up`}
                    disabled={job.processing || idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.file.name} down`}
                    disabled={job.processing || idx === images.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    disabled={job.processing}
                    onClick={() => {
                      URL.revokeObjectURL(item.thumbUrl);
                      setImages((prev) => prev.filter((x) => x.id !== item.id));
                    }}
                    className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Page size</span>
              <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
                {([
                  { id: 'a4', label: 'A4' },
                  { id: 'letter', label: 'Letter' },
                  { id: 'fit', label: 'Fit to Image' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={pageSize === opt.id}
                    disabled={job.processing}
                    onClick={() => setPageSize(opt.id)}
                    className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                      pageSize === opt.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <Button
              type="button"
              onClick={handleBuildPdf}
              disabled={job.processing}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <FileImage className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Building PDF...' : `Generate PDF (${images.length}p)`}
            </Button>
          </div>
        </div>
      )}

      {job.snapshot && job.isStale && <StaleResultNotice message="Pages or size changed — generate PDF again." />}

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
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageToPdfTool;
