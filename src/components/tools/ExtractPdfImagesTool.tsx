import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  Images,
  PackageCheck,
  RotateCcw,
  X,
  ZoomIn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppDialog } from '@/components/ui/dialog';
import { FileDropzone } from '@/components/ui/dropzone';
import { SegmentedControl } from '@/components/ui/segmented';
import { ProcessingStageOverlay, type ProcessingStage } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { loadPdfJs, MAX_PDF_PAGES, validatePdfFile } from '@/lib/pdfJsLoader';
import { buildZipBlob } from '@/lib/zipBuilder';
import { ToolErrorBanner, formatBytes } from './ToolWorkspaceShell';

interface ExtractedImageItem {
  id: string;
  pageNum: number;
  width: number;
  height: number;
  blob: Blob;
  url: string;
  filename: string;
}

interface PdfImageObjectLike {
  width?: number;
  height?: number;
  bitmap?: ImageBitmap;
  data?: Uint8ClampedArray | Uint8Array;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

function pdfImageObjToCanvas(imgObj: unknown): HTMLCanvasElement | null {
  if (!imgObj || typeof imgObj !== 'object') return null;

  if (
    (typeof ImageBitmap !== 'undefined' && imgObj instanceof ImageBitmap) ||
    imgObj instanceof HTMLCanvasElement ||
    imgObj instanceof HTMLImageElement
  ) {
    const w = imgObj instanceof HTMLImageElement ? imgObj.naturalWidth || imgObj.width : imgObj.width;
    const h = imgObj instanceof HTMLImageElement ? imgObj.naturalHeight || imgObj.height : imgObj.height;
    if (w <= 0 || h <= 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(imgObj, 0, 0);
    return canvas;
  }

  const obj = imgObj as PdfImageObjectLike;
  const w = obj.width || obj.bitmap?.width || 0;
  const h = obj.height || obj.bitmap?.height || 0;
  if (w <= 0 || h <= 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (obj.bitmap) {
    ctx.drawImage(obj.bitmap, 0, 0);
    return canvas;
  }

  if (obj.data) {
    const src = obj.data;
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

interface PdfObjsLike {
  has: (id: string) => boolean;
  get: (id: string, cb?: (val: unknown) => void) => unknown;
}

function resolvePdfJsObj(page: PDFPageProxy, objId: string, timeoutMs = 8000): Promise<unknown> {
  const objs = page.objs as unknown as PdfObjsLike;
  const commonObjs = page.commonObjs as unknown as PdfObjsLike;
  if (objs?.has(objId)) return Promise.resolve(objs.get(objId));
  if (commonObjs?.has(objId)) return Promise.resolve(commonObjs.get(objId));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val ?? null);
    };
    const timer = setTimeout(() => {
      if (objs?.has(objId)) return finish(objs.get(objId));
      if (commonObjs?.has(objId)) return finish(commonObjs.get(objId));
      finish(null);
    }, timeoutMs);

    const primary = objId.startsWith('g_') ? commonObjs : objs;
    const secondary = objId.startsWith('g_') ? objs : commonObjs;
    try {
      primary?.get(objId, finish);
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
  const visitedDicts = new Set<unknown>();

  const walkResources = async (resources: unknown) => {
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
  const [inspectIdx, setInspectIdx] = useState<number | null>(null);
  const [processing, setProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState<ProcessingStage>('engine');
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [lastOutcome, setLastOutcome] = useState<'success' | 'cancelled' | 'error' | null>(null);

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const extractBtnRef = useRef<HTMLButtonElement | null>(null);
  const downloadBtnRef = useRef<HTMLButtonElement | null>(null);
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
      const msg = `"${file.name}": ${err}`;
      setError(msg);
      toast.error(msg, { id: 'extract-error' });
      return;
    }
    revokeAll(items);
    toast.dismiss('extract-error');
    setItems([]);
    setZipBlob(null);
    setCompletedFormat(null);
    setInspectIdx(null);
    setPageCount(0);
    setError('');
    setLastOutcome(null);
    setSourceFile(file);
  };

  const handleExtract = async () => {
    if (!sourceFile) return;
    cancelledRef.current = false;
    setError('');
    setProcessing(true);
    setProcessingStage('engine');
    setProgress(5);
    setStatusText('Loading PDF engine…');
    revokeAll(items);
    setItems([]);
    setZipBlob(null);
    setCompletedFormat(null);
    setInspectIdx(null);

    let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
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
      setProcessingStage('process');

      const base = stripExtension(sourceFile.name);
      const mime = format === 'png' ? 'image/png' : 'image/jpeg';
      const ext = format === 'png' ? 'png' : 'jpg';
      const seenKeys = new Set<string>();
      const seenPdfLibKeys = new Set<string>();
      let imgSeq = 1;

      for (let p = 1; p <= doc.numPages; p++) {
        if (cancelledRef.current) throw new Error('Cancelled');
        setStatusText(`Inspecting page ${p} of ${doc.numPages}…`);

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
          let imgObj: unknown = null;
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
                : rawArg && typeof rawArg === 'object' && 'data' in rawArg && typeof (rawArg as { data?: unknown }).data === 'string'
                  ? (rawArg as { data: string }).data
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
        setProgress(10 + Math.round((p / doc.numPages) * 78));
      }

      if (found.length > 0) {
        setProcessingStage('verify');
        setStatusText('Packaging ZIP archive…');
        setZipBlob(
          await buildZipBlob(found.map((item) => ({ name: item.filename, blob: item.blob })))
        );
      }
      setItems(found);
      setCompletedFormat(format);
      setProgress(100);
      setLastOutcome('success');
      if (found.length > 0) {
        toast.success(`Found ${plural(found.length, 'embedded image')}`);
      } else {
        toast.info('No embedded raster images found in this PDF');
      }
    } catch (err) {
      revokeAll(found);
      if (!cancelledRef.current) {
        const msg = err instanceof Error ? err.message : 'Failed to extract embedded images.';
        setError(msg);
        setLastOutcome('error');
        toast.error(msg, { id: 'extract-error' });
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
    toast.dismiss('extract-error');
    setItems([]);
    setZipBlob(null);
    setCompletedFormat(null);
    setInspectIdx(null);
    setSourceFile(null);
    setPageCount(0);
    setError('');
    setLastOutcome(null);
  };

  const isStale = items.length > 0 && completedFormat !== null && completedFormat !== format;
  const hasFreshResult = items.length > 0 && !isStale;
  const activeInspect = inspectIdx !== null ? items[inspectIdx] ?? null : null;

  const handlePrimaryDownload = () => {
    if (!hasFreshResult || !sourceFile) return;
    if (zipBlob && items.length > 1) {
      downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_images.zip`);
      toast.success('ZIP download started');
    } else if (items[0]) {
      downloadBlob(items[0].blob, items[0].filename);
      toast.success('Download started');
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,application/pdf"
        disabled={processing}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile ? (
        <div className="space-y-3">
          <FileDropzone
            kind="pdf"
            accept=".pdf,application/pdf"
            title="Drop a PDF file here or click to browse"
            formatsHint="PDF · Raw embedded images + ZIP"
            limitHint={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
            onFiles={(files) => {
              if (files[0]) handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={processing || undefined}
            aria-hidden={processing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)}
                  {pageCount ? ` · ${plural(pageCount, 'page')}` : ''}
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
                      disabled={processing}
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
                      disabled={processing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <SegmentedControl
                  value={format}
                  onValueChange={setFormat}
                  ariaLabel="Extracted image format"
                  size="sm"
                  className="ml-auto sm:ml-0"
                  options={[
                    { value: 'png', label: 'PNG' },
                    { value: 'jpeg', label: 'JPG' },
                  ]}
                />

                {hasFreshResult ? (
                  <Button
                    ref={downloadBtnRef}
                    type="button"
                    onClick={handlePrimaryDownload}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {items.length > 1 ? (
                      <PackageCheck className="size-4" />
                    ) : (
                      <Download className="size-4" />
                    )}
                    {items.length > 1 ? 'Download ZIP' : 'Download image'}
                  </Button>
                ) : (
                  <Button
                    ref={extractBtnRef}
                    type="button"
                    loading={processing}
                    disabled={processing}
                    onClick={handleExtract}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!processing && <Images className="size-4" />}
                    Extract images
                  </Button>
                )}
              </div>
            </div>

            {(error || isStale || (!processing && pageCount > 0 && items.length === 0)) && (
              <div className="px-4 py-3 sm:px-5 space-y-2">
                {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
                {isStale && !processing && (
                  <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Output format changed. Extract again to update images.
                  </p>
                )}
                {!processing && pageCount > 0 && items.length === 0 && !error && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    No embedded raster images found in this PDF. For vector pages, use PDF to Image.
                  </p>
                )}
              </div>
            )}

            {hasFreshResult && (
              <div className="px-4 py-4 sm:px-5 space-y-4 bg-card animate-rb-fade-in">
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
                      <p className="text-sm font-semibold text-foreground">
                        {plural(items.length, 'image')} extracted
                      </p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums">
                        {items.length > 1 && zipBlob
                          ? `${formatBytes(zipBlob.size)} ZIP`
                          : `${items[0].width}×${items[0].height} · ${formatBytes(items[0].blob.size)}`}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label={items.length > 1 ? 'Download ZIP' : 'Download image'}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label={items.length > 1 ? 'Download ZIP' : 'Download image'}
                      onClick={handlePrimaryDownload}
                      className="shrink-0"
                    >
                      {items.length > 1 ? (
                        <PackageCheck className="size-4" />
                      ) : (
                        <Download className="size-4" />
                      )}
                    </Button>
                  </ActionTooltip>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                  {items.map((item, idx) => (
                    <figure
                      key={item.id}
                      className="group rounded-lg border border-border-control/45 hover:border-border-strong bg-card overflow-hidden transition-colors flex flex-col"
                    >
                      <button
                        type="button"
                        onClick={() => setInspectIdx(idx)}
                        aria-label={`Preview ${item.filename}`}
                        className="relative aspect-[4/3] w-full checkerboard-stage overflow-hidden flex items-center justify-center p-2"
                      >
                        <img
                          src={item.url}
                          alt={item.filename}
                          className="w-full h-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-surface-elevated/92 border border-border-control/35 px-2 py-0.5 text-[10px] font-medium text-foreground opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity inline-flex items-center gap-1 shadow-[var(--shadow-bench)]"
                        >
                          <ZoomIn className="size-3" />
                          Zoom
                        </span>
                      </button>
                      <figcaption className="px-2.5 py-2 flex items-center justify-between gap-2 border-t border-border-subtle">
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono font-semibold text-foreground truncate" title={item.filename}>
                            {item.filename}
                          </p>
                          <p className="text-[10px] font-mono text-muted-foreground tabular-nums">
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
                            className="size-8 min-h-[32px] min-w-[32px] shrink-0"
                          >
                            <Download className="size-3.5" />
                          </Button>
                        </ActionTooltip>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}
          </div>

          <ProcessingStageOverlay
            open={processing}
            title={statusText || 'Scanning PDF pages…'}
            progress={progress}
            stage={processingStage}
            detail="Extracting embedded photos and graphics in your browser"
            onCancel={() => {
              cancelledRef.current = true;
              setProcessing(false);
              setLastOutcome('cancelled');
              toast.info('Extraction cancelled');
            }}
            returnFocusRef={extractBtnRef}
            successFocusRef={downloadBtnRef}
            lastOutcome={lastOutcome}
          />
        </div>
      )}

      <AppDialog
        open={activeInspect !== null}
        onClose={() => setInspectIdx(null)}
        ariaLabel={activeInspect ? `Preview ${activeInspect.filename}` : 'Preview image'}
        maxWidthClassName="max-w-4xl"
      >
        {activeInspect && inspectIdx !== null && (
          <>
            <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-mono font-semibold text-foreground truncate">
                  {activeInspect.filename}
                </p>
                <p className="text-xs font-mono text-muted-foreground tabular-nums">
                  Page {activeInspect.pageNum} · {activeInspect.width}×{activeInspect.height} px ·{' '}
                  {formatBytes(activeInspect.blob.size)}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {items.length > 1 && (
                  <>
                    <ActionTooltip label="Previous image">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Previous image"
                        disabled={inspectIdx <= 0}
                        onClick={() => setInspectIdx((i) => (i !== null && i > 0 ? i - 1 : i))}
                      >
                        <ChevronLeft className="size-4" />
                      </Button>
                    </ActionTooltip>
                    <span className="px-1 font-mono text-xs text-foreground tabular-nums">
                      {inspectIdx + 1} / {items.length}
                    </span>
                    <ActionTooltip label="Next image">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Next image"
                        disabled={inspectIdx >= items.length - 1}
                        onClick={() =>
                          setInspectIdx((i) => (i !== null && i < items.length - 1 ? i + 1 : i))
                        }
                      >
                        <ChevronRight className="size-4" />
                      </Button>
                    </ActionTooltip>
                  </>
                )}
                <ActionTooltip label="Download image">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download image"
                    onClick={() => downloadBlob(activeInspect.blob, activeInspect.filename)}
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label="Close preview">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Close preview"
                    onClick={() => setInspectIdx(null)}
                  >
                    <X className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
            </div>
            <div className="p-4 checkerboard-stage flex-1 overflow-auto flex items-center justify-center min-h-[320px]">
              <img
                src={activeInspect.url}
                alt={activeInspect.filename}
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
