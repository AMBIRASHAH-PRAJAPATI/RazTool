import { useEffect, useRef, useState } from 'react';
import { Download, Images, PackageCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  ToolErrorBanner,
  WarningBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface ExtractedImageItem {
  id: string;
  pageNum: number;
  width: number;
  height: number;
  blob: Blob;
  url: string;
  filename: string;
}

function pdfImageObjToCanvas(imgObj: any): HTMLCanvasElement | null {
  if (!imgObj) return null;
  const w = imgObj.width || imgObj.bitmap?.width || 0;
  const h = imgObj.height || imgObj.bitmap?.height || 0;
  if (w <= 0 || h <= 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (imgObj.bitmap) {
    ctx.drawImage(imgObj.bitmap, 0, 0);
    return canvas;
  }
  if (
    (typeof ImageBitmap !== 'undefined' && imgObj instanceof ImageBitmap) ||
    imgObj instanceof HTMLCanvasElement ||
    imgObj instanceof HTMLImageElement
  ) {
    ctx.drawImage(imgObj, 0, 0);
    return canvas;
  }
  if (imgObj.data) {
    const src = imgObj.data as Uint8ClampedArray | Uint8Array;
    const imgData = ctx.createImageData(w, h);
    const dst = imgData.data;
    const total = w * h;
    if (src.length === total * 4) {
      dst.set(src);
    } else if (src.length === total * 3) {
      for (let i = 0, j = 0; i < total; i++, j += 3) {
        dst[i * 4] = src[j];
        dst[i * 4 + 1] = src[j + 1];
        dst[i * 4 + 2] = src[j + 2];
        dst[i * 4 + 3] = 255;
      }
    } else {
      // 1-bit grayscale mask / monochrome fallback
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const bitIndex = y * w + x;
          const byte = src[bitIndex >> 3] ?? 0;
          const v = (byte >> (7 - (bitIndex & 7))) & 1 ? 255 : 0;
          const o = bitIndex * 4;
          dst[o] = v;
          dst[o + 1] = v;
          dst[o + 2] = v;
          dst[o + 3] = 255;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }
  return null;
}

const ExtractPdfImagesTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [items, setItems] = useState<ExtractedImageItem[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const itemsRef = useRef<ExtractedImageItem[]>([]);
  itemsRef.current = items;
  const cancelledRef = useRef(false);

  const revokeAll = (list: ExtractedImageItem[]) => {
    list.forEach((it) => URL.revokeObjectURL(it.url));
  };

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      revokeAll(itemsRef.current);
    };
  }, []);

  const handleFileSelected = (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      setError(`"${file.name}": ${err}`);
      return;
    }
    revokeAll(items);
    setItems([]);
    setZipBlob(null);
    setPageCount(0);
    setError('');
    setSourceFile(file);
  };

  const handleExtract = async () => {
    if (!sourceFile) return;
    cancelledRef.current = false;
    setError('');
    setProcessing(true);
    setProgress(5);
    setStatusText('Scanning PDF image objects...');
    revokeAll(items);
    setItems([]);
    setZipBlob(null);

    let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;
    const found: ExtractedImageItem[] = [];
    try {
      const data = new Uint8Array(await sourceFile.arrayBuffer());
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;
      if (doc.numPages > MAX_PDF_PAGES) {
        throw new Error(`PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} pages supported).`);
      }
      setPageCount(doc.numPages);

      const base = stripExtension(sourceFile.name);
      const mime = format === 'png' ? 'image/png' : 'image/jpeg';
      const ext = format === 'png' ? 'png' : 'jpg';
      const seenKeys = new Set<string>();
      let imgSeq = 1;

      for (let p = 1; p <= doc.numPages; p++) {
        if (cancelledRef.current) throw new Error('Cancelled');
        setStatusText(`Inspecting page ${p} of ${doc.numPages}...`);

        const page = await doc.getPage(p);
        // Quick low-res render ensures PDF.js populates `page.objs` with decoded image bitmaps.
        const vp = page.getViewport({ scale: 0.2 });
        const scratch = document.createElement('canvas');
        scratch.width = Math.max(1, Math.round(vp.width));
        scratch.height = Math.max(1, Math.round(vp.height));
        const sCtx = scratch.getContext('2d');
        if (sCtx) {
          await page.render({ canvas: scratch, canvasContext: sCtx, viewport: vp }).promise;
        }

        const ops = await page.getOperatorList();
        for (let k = 0; k < ops.fnArray.length; k++) {
          const fn = ops.fnArray[k];
          if (fn !== pdfjs.OPS.paintImageXObject && fn !== pdfjs.OPS.paintInlineImageXObject) {
            continue;
          }
          const arg = ops.argsArray[k]?.[0];
          let imgObj: any = null;
          let dedupeKey = '';
          if (fn === pdfjs.OPS.paintInlineImageXObject && arg && typeof arg === 'object') {
            imgObj = arg;
            dedupeKey = `inline_${p}_${k}`;
          } else if (typeof arg === 'string') {
            dedupeKey = arg;
            if (seenKeys.has(dedupeKey)) continue;
            imgObj = page.objs.has(arg)
              ? page.objs.get(arg)
              : page.commonObjs.has(arg)
                ? page.commonObjs.get(arg)
                : null;
          }

          if (!imgObj || (dedupeKey && seenKeys.has(dedupeKey))) continue;
          const canvas = pdfImageObjToCanvas(imgObj);
          if (!canvas || canvas.width < 12 || canvas.height < 12) continue;

          if (dedupeKey) seenKeys.add(dedupeKey);
          const blob = await new Promise<Blob | null>((res) =>
            canvas.toBlob(res, mime, format === 'jpeg' ? 0.92 : undefined)
          );
          if (!blob) continue;

          const filename = `${base}_p${p}_img${imgSeq++}.${ext}`;
          found.push({
            id: `${p}_${imgSeq}`,
            pageNum: p,
            width: canvas.width,
            height: canvas.height,
            blob,
            url: URL.createObjectURL(blob),
            filename,
          });
        }
        page.cleanup();
        setProgress(10 + Math.round((p / doc.numPages) * 80));
      }

      if (found.length > 0) {
        setStatusText('Packaging ZIP archive...');
        setZipBlob(
          await buildZipBlob(found.map((item) => ({ name: item.filename, blob: item.blob })))
        );
      }
      setItems(found);
      setProgress(100);
    } catch (err) {
      revokeAll(found);
      if (!cancelledRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to extract embedded images.');
      }
    } finally {
      await loadingTask?.destroy();
      setProcessing(false);
      setProgress(null);
    }
  };

  const handleReset = () => {
    cancelledRef.current = true;
    revokeAll(items);
    setItems([]);
    setZipBlob(null);
    setSourceFile(null);
    setPageCount(0);
    setError('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept=".pdf,application/pdf"
          title="Drop a PDF to pull embedded photos & graphics out as images"
          formatsLabel="PDF · Exports raw embedded images + ZIP"
          maxSizeLabel={`Max 50 MB · Up to ${MAX_PDF_PAGES} pages`}
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${pageCount ? ` · ${pageCount} pages` : ''}`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          <EstimatePanel
            items={[
              { label: 'Input size', value: formatBytes(sourceFile.size) },
              { label: 'Output format', value: format === 'png' ? 'PNG (Lossless)' : 'JPG (Compact)' },
              { label: 'Extracted', value: items.length > 0 ? `${items.length} images` : 'Pending' },
              { label: 'Archive', value: 'Individual + ZIP' },
            ]}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {([
                { id: 'png', label: 'PNG (Lossless)' },
                { id: 'jpeg', label: 'JPG (Compact)' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={processing}
                  aria-pressed={format === opt.id}
                  onClick={() => setFormat(opt.id)}
                  className={`min-h-[40px] px-3.5 text-xs font-mono rounded-sm transition-colors ${
                    format === opt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              disabled={processing}
              onClick={handleExtract}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Images className="w-4 h-4 mr-1.5" />
              {processing ? 'Extracting...' : 'Extract Embedded Images'}
            </Button>
          </div>
        </div>
      )}

      {processing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            cancelledRef.current = true;
            setProcessing(false);
          }}
        />
      )}

      {sourceFile && !processing && pageCount > 0 && items.length === 0 && !error && (
        <WarningBanner message="No standalone embedded raster images (>= 12×12 px) were found in this PDF. Vector-only pages can be exported with PDF to Image instead." />
      )}

      {items.length > 0 && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
            <span className="text-sm font-semibold text-foreground">
              Extracted {items.length} embedded {items.length === 1 ? 'image' : 'images'}
            </span>
            {zipBlob && sourceFile && (
              <Button
                type="button"
                onClick={() => downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_images.zip`)}
                className="min-h-[42px] bg-foreground text-background hover:opacity-90"
              >
                <PackageCheck className="w-4 h-4 mr-1.5" />
                Download All ZIP ({formatBytes(zipBlob.size)})
              </Button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="border border-border rounded-md bg-background p-2.5 flex flex-col justify-between gap-2"
              >
                <div className="aspect-square bg-secondary/40 rounded overflow-hidden flex items-center justify-center p-1">
                  <img src={item.url} alt={item.filename} className="max-w-full max-h-full object-contain" />
                </div>
                <div className="space-y-1.5">
                  <div className="text-[10px] font-mono text-muted-foreground truncate">
                    p.{item.pageNum} · {item.width}×{item.height} · {formatBytes(item.blob.size)}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => downloadBlob(item.blob, item.filename)}
                    className="w-full min-h-[34px] text-xs font-mono"
                  >
                    <Download className="w-3 h-3 mr-1" />
                    Save
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default ExtractPdfImagesTool;
