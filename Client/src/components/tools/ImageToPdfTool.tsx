import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Download, FileImage, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MAX_MEDIA_FILE_BYTES } from '@/lib/audioUtils';
import { type PdfPageSize, buildPdfFromImages } from '@/lib/pdfBuilder';
import { ToolErrorBanner, ToolResultHeader, formatBytes } from './ToolWorkspaceShell';

interface ImageItem {
  id: string;
  file: File;
}

const ImageToPdfTool = () => {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [pageSize, setPageSize] = useState<PdfPageSize>('a4');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfSize, setPdfSize] = useState(0);

  const clearResult = () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    setPdfUrl('');
    setPdfSize(0);
  };

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    clearResult();
    setError('');

    const next: ImageItem[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
        setError(`${file.name}: Unsupported image type. Use PNG, JPG, or WebP.`);
        return;
      }
      if (file.size === 0) {
        setError(`${file.name}: Empty file.`);
        return;
      }
      next.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2)}`, file });
    }

    const total = [...images, ...next].reduce((acc, item) => acc + item.file.size, 0);
    if (total > MAX_MEDIA_FILE_BYTES) {
      setError('Total image size exceeds the 250 MB browser safety limit.');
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
      setError('Add at least 1 image to create a PDF.');
      return;
    }
    clearResult();
    setError('');
    setProcessing(true);
    try {
      const blob = await buildPdfFromImages(
        images.map((i) => i.file),
        pageSize
      );
      setPdfUrl(URL.createObjectURL(blob));
      setPdfSize(blob.size);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = () => {
    if (!pdfUrl) return;
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = `raztool_images_${images.length}p.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleReset = () => {
    clearResult();
    setImages([]);
    setError('');
  };

  return (
    <div className="space-y-5">
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e: React.DragEvent<HTMLLabelElement>) => {
          e.preventDefault();
          if (!processing) handleAddFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center border-2 border-dashed border-border rounded-lg p-6 text-center bg-background hover:border-foreground/50 hover:bg-secondary/40 transition-colors ${
          processing ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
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
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          disabled={processing}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </label>

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {images.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-foreground">
              Page order ({images.length} {images.length === 1 ? 'page' : 'pages'})
            </span>
            <button type="button" onClick={handleReset} className="text-xs text-muted-foreground hover:text-foreground">
              Clear all
            </button>
          </div>

          <ul className="divide-y divide-border border border-border rounded-md bg-background">
            {images.map((item, idx) => (
              <li key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border">
                    P{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-foreground truncate">{item.file.name}</p>
                    <p className="text-[11px] text-muted-foreground">{formatBytes(item.file.size)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Move up"
                    disabled={processing || idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    disabled={processing || idx === images.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    className="p-1.5 rounded hover:bg-secondary disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Remove image"
                    disabled={processing}
                    onClick={() => {
                      clearResult();
                      setImages((prev) => prev.filter((x) => x.id !== item.id));
                    }}
                    className="p-1.5 rounded hover:bg-destructive/10 text-destructive"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-1">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">Page size</span>
              <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                {([
                  { id: 'a4', label: 'A4' },
                  { id: 'letter', label: 'Letter' },
                  { id: 'fit', label: 'Fit to Image' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={processing}
                    onClick={() => setPageSize(opt.id)}
                    className={`px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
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
              disabled={processing}
              className="bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <FileImage className="w-4 h-4 mr-1.5" />
              {processing ? 'Building PDF...' : `Generate PDF (${images.length}p)`}
            </Button>
          </div>
        </div>
      )}

      {pdfUrl && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`PDF · ${images.length} ${images.length === 1 ? 'page' : 'pages'}`}
            sizeBytes={pdfSize}
            onReset={handleReset}
          />
          <div className="flex justify-end">
            <Button type="button" onClick={handleDownload} className="bg-foreground text-background hover:opacity-90">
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
