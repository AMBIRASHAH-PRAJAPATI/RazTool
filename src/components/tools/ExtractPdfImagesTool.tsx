import { useEffect, useRef, useState } from 'react';
import { Download, Images, PackageCheck, ZoomIn, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppDialog } from '@/components/ui/dialog';
import { ActionTooltip } from '@/components/ui/tooltip';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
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

function resolvePdfJsObj(page: any, objId: string, timeoutMs = 8000): Promise<any> {
  if (page.objs?.has(objId)) return Promise.resolve(page.objs.get(objId));
  if (page.commonObjs?.has(objId)) return Promise.resolve(page.commonObjs.get(objId));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val ?? null);
    };
    const timer = setTimeout(() => {
      if (page.objs?.has(objId)) return finish(page.objs.get(objId));
      if (page.commonObjs?.has(objId)) return finish(page.commonObjs.get(objId));
      finish(null);
    }, timeoutMs);

    const primary = objId.startsWith('g_') ? page.commonObjs : page.objs;
    const secondary = objId.startsWith('g_') ? page.objs : page.commonObjs;
    try {
      primary?.get(objId, finish, () => finish(null));
    } catch {
      // Fall through to secondary / timeout
    }
    try {
      if (secondary?.has(objId)) {
        finish(secondary.get(objId));
      }
    } catch {
      // Ignore
    }
  });
}

async function decodeImageBytesToCanvas(bytes: Uint8Array, mime: string): Promise<HTMLCanvasElement | null> {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mime });
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return canvas;
    } catch {
      // Fallback to HTMLImageElement below
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = rej;
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.drawImage(img, 0, 0);
    return canvas;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function extractFallbackJpegXObjectsOnPage(
  pdfBytes: Uint8Array,
  pageIndex: number,
  seenPdfLibKeys: Set<string>
): Promise<HTMLCanvasElement[]> {
  const { PDFDocument, PDFName, PDFDict, PDFRawStream, PDFArray } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const page = pdfDoc.getPage(pageIndex);
  const canvases: HTMLCanvasElement[] = [];
  const visitedDicts = new Set<any>();

  const walkResources = async (resources: any) => {
    if (!resources || !(resources instanceof PDFDict) || visitedDicts.has(resources)) return;
    visitedDicts.add(resources);
    const xobjects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (!xobjects) return;

    for (const [, ref] of xobjects.entries()) {
      const obj = pdfDoc.context.lookup(ref);
      if (!(obj instanceof PDFRawStream)) continue;
      const subtype = obj.dict.lookupMaybe(PDFName.of('Subtype'), PDFName);
      if (subtype === PDFName.of('Form')) {
        await walkResources(obj.dict.lookupMaybe(PDFName.of('Resources'), PDFDict));
        continue;
      }
      if (subtype !== PDFName.of('Image')) continue;

      const key = ref?.toString?.() || `${pageIndex}_${canvases.length}`;
      if (seenPdfLibKeys.has(key)) continue;

      const filterObj = obj.dict.get(PDFName.of('Filter'));
      const resolvedFilter = pdfDoc.context.lookup(filterObj);
      const isDct =
        resolvedFilter === PDFName.of('DCTDecode') ||
        (resolvedFilter instanceof PDFArray &&
          resolvedFilter.size() > 0 &&
          pdfDoc.context.lookup(resolvedFilter.get(resolvedFilter.size() - 1)) ===
            PDFName.of('DCTDecode'));
      if (!isDct) continue;

      const cs = pdfDoc.context.lookup(obj.dict.get(PDFName.of('ColorSpace')));
      if (cs === PDFName.of('DeviceCMYK')) continue;

      const canvas = await decodeImageBytesToCanvas(obj.contents, 'image/jpeg');
      if (canvas && canvas.width >= 12 && canvas.height >= 12) {
        seenPdfLibKeys.add(key);
        canvases.push(canvas);
      }
    }
  };

  await walkResources(page.node.Resources());
  return canvases;
}

const ExtractPdfImagesTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [format, setFormat] = useState<'png' | 'jpeg'>('png');
  const [completedFormat, setCompletedFormat] = useState<'png' | 'jpeg' | null>(null);
  const [items, setItems] = useState<ExtractedImageItem[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [inspectItem, setInspectItem] = useState<ExtractedImageItem | null>(null);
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
    setCompletedFormat(null);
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
    setCompletedFormat(null);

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
      const seenPdfLibKeys = new Set<string>();
      let imgSeq = 1;

      for (let p = 1; p <= doc.numPages; p++) {
        if (cancelledRef.current) throw new Error('Cancelled');
        setStatusText(`Inspecting page ${p} of ${doc.numPages}...`);

        const page = await doc.getPage(p);
        const ops = await page.getOperatorList();
        const pageCanvases: HTMLCanvasElement[] = [];
        let pageMissedOp = false;

        for (let k = 0; k < ops.fnArray.length; k++) {
          if (cancelledRef.current) throw new Error('Cancelled');
          const fn = ops.fnArray[k];
          const isImageOp =
            fn === pdfjs.OPS.paintImageXObject ||
            fn === pdfjs.OPS.paintImageXObjectRepeat ||
            fn === pdfjs.OPS.paintInlineImageXObject ||
            fn === pdfjs.OPS.paintInlineImageXObjectGroup ||
            fn === pdfjs.OPS.paintImageMaskXObject;
          if (!isImageOp) continue;

          const rawArg = ops.argsArray[k]?.[0];
          let imgObj: any = null;
          let dedupeKey = '';
          const minSize = fn === pdfjs.OPS.paintImageMaskXObject ? 24 : 12;

          if (
            (fn === pdfjs.OPS.paintInlineImageXObject ||
              fn === pdfjs.OPS.paintInlineImageXObjectGroup) &&
            rawArg &&
            typeof rawArg === 'object'
          ) {
            imgObj = rawArg;
            dedupeKey = `inline_${p}_${k}`;
          } else {
            const objId =
              typeof rawArg === 'string'
                ? rawArg
                : rawArg && typeof rawArg === 'object' && typeof rawArg.data === 'string'
                  ? rawArg.data
                  : '';
            if (!objId) continue;
            dedupeKey = objId;
            if (seenKeys.has(dedupeKey)) continue;
            imgObj = await resolvePdfJsObj(page, objId);
            if (!imgObj) {
              pageMissedOp = true;
              continue;
            }
          }

          if (dedupeKey && seenKeys.has(dedupeKey)) continue;
          const canvas = pdfImageObjToCanvas(imgObj);
          if (!canvas) {
            pageMissedOp = true;
            continue;
          }
          if (canvas.width < minSize || canvas.height < minSize) continue;

          if (dedupeKey) seenKeys.add(dedupeKey);
          pageCanvases.push(canvas);
        }

        if (pageCanvases.length === 0 || pageMissedOp) {
          try {
            const fallbackCanvases = await extractFallbackJpegXObjectsOnPage(
              data,
              p - 1,
              seenPdfLibKeys
            );
            for (const c of fallbackCanvases) {
              if (
                pageCanvases.some((existing) => existing.width === c.width && existing.height === c.height)
              ) {
                continue;
              }
              pageCanvases.push(c);
            }
          } catch {
            // Non-fatal fallback
          }
        }

        for (const canvas of pageCanvases) {
          if (cancelledRef.current) throw new Error('Cancelled');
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
      setCompletedFormat(format);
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
    setCompletedFormat(null);
    setSourceFile(null);
    setPageCount(0);
    setError('');
  };

  const isStale = items.length > 0 && completedFormat !== null && completedFormat !== format;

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

      {!sourceFile && error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)}${pageCount ? ` · ${pageCount} pages` : ''}`}
            onReset={handleReset}
            accept=".pdf,application/pdf"
            onFileSelected={handleFileSelected}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="grid grid-cols-2 sm:inline-flex gap-0.5 rounded-md bg-surface-subtle p-1 shadow-[var(--shadow-recessed)]">
              {([
                { id: 'png', label: 'PNG' },
                { id: 'jpeg', label: 'JPG' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={processing}
                  aria-pressed={format === opt.id}
                  onClick={() => setFormat(opt.id)}
                  className={`min-h-[38px] px-4 text-xs font-mono rounded-[5px] transition-[background-color,color,box-shadow] ${
                    format === opt.id
                      ? 'bg-card text-foreground font-semibold shadow-[var(--shadow-bench)]'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              loading={processing}
              disabled={processing}
              onClick={handleExtract}
              className="w-full sm:w-auto min-h-[44px]"
            >
              {!processing && <Images className="w-4 h-4" />}
              {processing ? 'Extracting…' : 'Extract images'}
            </Button>
          </div>

          {processing && (
            <ProcessingStatusBar
              status={statusText || 'Scanning PDF pages…'}
              progress={progress}
              onCancel={() => {
                cancelledRef.current = true;
                setProcessing(false);
              }}
            />
          )}
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {isStale && !processing && (
        <StaleResultNotice message="Output format changed. Extract again to update files." />
      )}

      {sourceFile && !processing && pageCount > 0 && items.length === 0 && !error && (
        <WarningBanner message="No embedded raster images found in this PDF. For vector pages, use PDF to Image." />
      )}

      {items.length > 0 && !isStale && (
        <div className="p-5 rounded-lg border border-border bg-card shadow-[var(--shadow-bench)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
            <span className="text-sm font-semibold text-foreground tabular-nums">
              {items.length} {items.length === 1 ? 'image' : 'images'}
            </span>
            {zipBlob && sourceFile && (
              <Button
                type="button"
                onClick={() => downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_images.zip`)}
                className="min-h-[40px] bg-foreground text-background hover:opacity-90"
              >
                <PackageCheck className="w-4 h-4" />
                Download ZIP ({formatBytes(zipBlob.size)})
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((item) => (
              <figure
                key={item.id}
                className="group rounded-lg border border-border hover:border-border-strong bg-card overflow-hidden transition-colors flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setInspectItem(item)}
                  aria-label={`Preview ${item.filename}`}
                  className="relative aspect-[4/3] w-full checkerboard-stage overflow-hidden flex items-center justify-center"
                >
                  <img
                    src={item.url}
                    alt={item.filename}
                    className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                  <span
                    aria-hidden="true"
                    className="opacity-0 group-hover:opacity-100 transition-opacity absolute inset-0 bg-black/25 flex items-center justify-center"
                  >
                    <span className="w-9 h-9 rounded-full bg-surface-elevated/95 text-foreground shadow-[var(--shadow-floating)] inline-flex items-center justify-center">
                      <ZoomIn className="w-4 h-4" />
                    </span>
                  </span>
                </button>
                <figcaption className="px-3 py-2.5 flex items-center justify-between gap-2 border-t border-border-subtle">
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-semibold text-foreground truncate">{item.filename}</p>
                    <p className="text-[11px] font-mono text-muted-foreground tabular-nums">
                      p.{item.pageNum} · {item.width}×{item.height} · {formatBytes(item.blob.size)}
                    </p>
                  </div>
                  <ActionTooltip label="Download image">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Download ${item.filename}`}
                      onClick={() => downloadBlob(item.blob, item.filename)}
                      className="min-w-[40px] min-h-[40px] shrink-0"
                    >
                      <Download className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      <AppDialog
        open={Boolean(inspectItem)}
        onClose={() => setInspectItem(null)}
        ariaLabel={inspectItem ? `Preview ${inspectItem.filename}` : 'Preview image'}
        maxWidthClassName="max-w-4xl"
      >
        {inspectItem && (
          <>
            <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-mono font-semibold text-foreground truncate">{inspectItem.filename}</p>
                <p className="text-xs font-mono text-muted-foreground tabular-nums">
                  Page {inspectItem.pageNum} · {inspectItem.width}×{inspectItem.height} px · {formatBytes(inspectItem.blob.size)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => downloadBlob(inspectItem.blob, inspectItem.filename)}
                >
                  <Download className="w-3.5 h-3.5" />
                  Save
                </Button>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setInspectItem(null)}
                  className="w-10 h-10 inline-flex items-center justify-center rounded-md hover:bg-surface-subtle text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 checkerboard-stage flex-1 overflow-auto flex items-center justify-center">
              <img
                src={inspectItem.url}
                alt={inspectItem.filename}
                className="max-w-full max-h-[70dvh] w-auto h-auto rounded-md object-contain"
              />
            </div>
          </>
        )}
      </AppDialog>
    </div>
  );
};

export default ExtractPdfImagesTool;
