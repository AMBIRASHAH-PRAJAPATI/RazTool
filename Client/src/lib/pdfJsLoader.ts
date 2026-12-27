import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * Shared lazy browser-only loader for `pdfjs-dist` with Vite-bundled worker.
 * Kept dynamic so framework-mode SSG prerendering never touches DOM globals at module load.
 */
export async function loadPdfJs() {
  const [pdfjs, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
  return pdfjs;
}

export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_PAGES = 80;

export function validatePdfFile(file: File, maxBytes = MAX_PDF_BYTES): string | null {
  if (!file || file.size === 0) return 'Selected PDF is empty (0 bytes).';
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    return 'Unsupported file type. Choose a PDF (.pdf) file.';
  }
  if (file.size > maxBytes) {
    return `PDF exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB browser limit.`;
  }
  return null;
}

export interface RenderedPdfThumb {
  pageNum: number;
  thumbUrl: string;
}

export async function renderPdfThumbnails(
  file: File,
  maxThumbSide = 240,
  shouldCancel?: () => boolean
): Promise<RenderedPdfThumb[]> {
  let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
  const thumbs: RenderedPdfThumb[] = [];

  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const pdfjs = await loadPdfJs();
    loadingTask = pdfjs.getDocument({ data });
    const doc = await loadingTask.promise;

    if (shouldCancel?.()) return [];
    if (doc.numPages > MAX_PDF_PAGES) {
      throw new Error(
        `PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} supported in browser memory).`
      );
    }

    for (let i = 1; i <= doc.numPages; i++) {
      if (shouldCancel?.()) {
        thumbs.forEach((t) => {
          if (t.thumbUrl) URL.revokeObjectURL(t.thumbUrl);
        });
        return [];
      }
      const page = await doc.getPage(i);
      const rawVp = page.getViewport({ scale: 1 });
      const scale = Math.min(1, maxThumbSide / Math.max(rawVp.width, rawVp.height));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      let thumbUrl = '';
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.72));
        if (blob) thumbUrl = URL.createObjectURL(blob);
      }
      page.cleanup();
      thumbs.push({ pageNum: i, thumbUrl });
    }

    return thumbs;
  } catch (err) {
    thumbs.forEach((t) => {
      if (t.thumbUrl) URL.revokeObjectURL(t.thumbUrl);
    });
    throw err;
  } finally {
    await loadingTask?.destroy();
  }
}

export interface SinglePdfPreviewInfo {
  pageCount: number;
  widthPt: number;
  heightPt: number;
  thumbUrl: string;
}

/**
 * Inspect PDF page count + page dimensions and render a single preview thumbnail
 * cleanly without rasterizing all pages (used by Watermark, Page Numbers, and Crop PDF).
 */
export async function renderSinglePdfPagePreview(
  file: Blob,
  pageNum = 1,
  maxSide = 560
): Promise<SinglePdfPreviewInfo> {
  let loadingTask: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const pdfjs = await loadPdfJs();
    loadingTask = pdfjs.getDocument({ data });
    const doc = await loadingTask.promise;
    const safePage = Math.max(1, Math.min(pageNum, doc.numPages));
    const page = await doc.getPage(safePage);
    const rawVp = page.getViewport({ scale: 1 });
    const scale = Math.min(2, maxSide / Math.max(rawVp.width, rawVp.height));
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    let thumbUrl = '';
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.84));
      if (blob) thumbUrl = URL.createObjectURL(blob);
    }
    page.cleanup();

    return {
      pageCount: doc.numPages,
      widthPt: Math.round(rawVp.width),
      heightPt: Math.round(rawVp.height),
      thumbUrl,
    };
  } finally {
    await loadingTask?.destroy();
  }
}
