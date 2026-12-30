import { loadPdfJs } from './pdfJsLoader.ts';

export interface PdfRedactionBox {
  id: string;
  pageNum: number;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  fillHex?: string;
  source?: 'manual' | 'search';
}

export interface RedactRawTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

export interface RedactedPdfResult {
  bytes: Uint8Array;
  pageCount: number;
  redactedPages: number[];
  redactedBoxCount: number;
}

const DEFAULT_MIN_BOX_PCT = 0.6;

export function clampPct(v: number, min = 0, max = 100): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

/**
 * Normalizes two drag corner percentages (0..100) into a bounded top-left redaction box.
 * Returns null if the box is smaller than a deliberate drag (`< 0.6%`).
 */
export function normalizeRedactionBox(
  x1Pct: number,
  y1Pct: number,
  x2Pct: number,
  y2Pct: number,
  pageNum: number,
  id: string,
  source: 'manual' | 'search' = 'manual',
  fillHex?: string
): PdfRedactionBox | null {
  const left = clampPct(Math.min(x1Pct, x2Pct), 0, 100);
  const right = clampPct(Math.max(x1Pct, x2Pct), 0, 100);
  const top = clampPct(Math.min(y1Pct, y2Pct), 0, 100);
  const bottom = clampPct(Math.max(y1Pct, y2Pct), 0, 100);
  const wPct = Number((right - left).toFixed(3));
  const hPct = Number((bottom - top).toFixed(3));
  if (wPct < DEFAULT_MIN_BOX_PCT || hPct < DEFAULT_MIN_BOX_PCT) {
    return null;
  }
  return {
    id,
    pageNum,
    xPct: Number(left.toFixed(3)),
    yPct: Number(top.toFixed(3)),
    wPct,
    hPct,
    ...(fillHex ? { fillHex } : {}),
    source,
  };
}

/**
 * Shifts a redaction box cleanly within page bounds [0..100].
 */
export function moveRedactionBox(
  box: PdfRedactionBox,
  dxPct: number,
  dyPct: number
): PdfRedactionBox {
  const nextX = clampPct(box.xPct + dxPct, 0, Math.max(0, 100 - box.wPct));
  const nextY = clampPct(box.yPct + dyPct, 0, Math.max(0, 100 - box.hPct));
  return {
    ...box,
    xPct: Number(nextX.toFixed(3)),
    yPct: Number(nextY.toFixed(3)),
  };
}

/**
 * Converts a normalized percentage box into canvas integer pixels with a 1px safety bleed
 * so glyph antialiasing around box borders never leaks.
 */
export function boxToCanvasPixels(
  box: PdfRedactionBox,
  canvasW: number,
  canvasH: number
): { x: number; y: number; width: number; height: number } {
  const rawX = Math.floor((box.xPct / 100) * canvasW) - 1;
  const rawY = Math.floor((box.yPct / 100) * canvasH) - 1;
  const rawRight = Math.ceil(((box.xPct + box.wPct) / 100) * canvasW) + 1;
  const rawBottom = Math.ceil(((box.yPct + box.hPct) / 100) * canvasH) + 1;
  const x = Math.max(0, Math.min(canvasW - 1, rawX));
  const y = Math.max(0, Math.min(canvasH - 1, rawY));
  const width = Math.max(1, Math.min(canvasW - x, rawRight - x));
  const height = Math.max(1, Math.min(canvasH - y, rawBottom - y));
  return { x, y, width, height };
}

interface PositionedToken {
  text: string;
  x: number;
  endX: number;
  y: number;
  fontSize: number;
}

/**
 * Searches PDF.js text items on a single page for a case-insensitive phrase and returns
 * tight top-left percentage redaction boxes covering every matching span.
 */
export function findTextRedactionBoxes(
  items: RedactRawTextItem[],
  pageWidthPt: number,
  pageHeightPt: number,
  pageNum: number,
  query: string,
  fillHex?: string
): PdfRedactionBox[] {
  const needle = query.trim().toLowerCase();
  if (!needle || pageWidthPt <= 0 || pageHeightPt <= 0 || items.length === 0) {
    return [];
  }

  const tokens: PositionedToken[] = [];
  for (const item of items) {
    const text = item.str ?? '';
    if (!text) continue;
    const t =
      Array.isArray(item.transform) && item.transform.length >= 6
        ? item.transform
        : [11, 0, 0, 11, 0, 0];
    const fontSize = Math.max(
      5,
      Math.min(72, Math.hypot(t[0] || 0, t[1] || 0) || Math.abs(t[3] || 11))
    );
    const x = t[4] || 0;
    const y = t[5] || 0;
    const width =
      typeof item.width === 'number' && item.width > 0
        ? item.width
        : text.length * fontSize * 0.5;
    tokens.push({ text, x, endX: x + width, y, fontSize });
  }
  if (tokens.length === 0) return [];

  tokens.sort((a, b) => (Math.abs(b.y - a.y) > 4 ? b.y - a.y : a.x - b.x));

  // Group into same-baseline lines
  const lines: PositionedToken[][] = [];
  let current: PositionedToken[] = [tokens[0]];
  for (let i = 1; i < tokens.length; i++) {
    if (Math.abs(tokens[i].y - current[0].y) <= 4.5) {
      current.push(tokens[i]);
    } else {
      lines.push(current);
      current = [tokens[i]];
    }
  }
  lines.push(current);

  const boxes: PdfRedactionBox[] = [];
  let matchIdx = 0;

  for (const lineTokens of lines) {
    lineTokens.sort((a, b) => a.x - b.x);
    const segments: Array<{ start: number; end: number; tk: PositionedToken }> = [];
    let lineText = '';
    for (let ti = 0; ti < lineTokens.length; ti++) {
      const tk = lineTokens[ti];
      const prev = ti > 0 ? lineTokens[ti - 1] : null;
      if (
        prev &&
        lineText &&
        !lineText.endsWith(' ') &&
        !tk.text.startsWith(' ') &&
        tk.x - prev.endX > tk.fontSize * 0.16
      ) {
        lineText += ' ';
      }
      const start = lineText.length;
      lineText += tk.text;
      segments.push({ start, end: lineText.length, tk });
    }

    const lowerLine = lineText.toLowerCase();
    let searchFrom = 0;
    while (searchFrom < lowerLine.length) {
      const hitStart = lowerLine.indexOf(needle, searchFrom);
      if (hitStart < 0) break;
      const hitEnd = hitStart + needle.length;
      searchFrom = hitStart + Math.max(1, needle.length);

      let minX = Infinity;
      let maxX = -Infinity;
      let minBaselineY = Infinity;
      let maxTopY = -Infinity;
      let maxFont = 10;

      for (const seg of segments) {
        const overlapStart = Math.max(hitStart, seg.start);
        const overlapEnd = Math.min(hitEnd, seg.end);
        if (overlapStart >= overlapEnd) continue;

        const len = Math.max(1, seg.tk.text.length);
        const segW = seg.tk.endX - seg.tk.x;
        const leftFrac = (overlapStart - seg.start) / len;
        const rightFrac = (overlapEnd - seg.start) / len;
        const x1 = seg.tk.x + segW * leftFrac;
        const x2 = seg.tk.x + segW * rightFrac;

        minX = Math.min(minX, x1);
        maxX = Math.max(maxX, x2);
        minBaselineY = Math.min(minBaselineY, seg.tk.y - seg.tk.fontSize * 0.25);
        maxTopY = Math.max(maxTopY, seg.tk.y + seg.tk.fontSize * 0.92);
        maxFont = Math.max(maxFont, seg.tk.fontSize);
      }

      if (Number.isFinite(minX) && maxX > minX) {
        const padX = Math.max(1.5, maxFont * 0.14);
        const x1Pct = ((minX - padX) / pageWidthPt) * 100;
        const x2Pct = ((maxX + padX) / pageWidthPt) * 100;
        const yTopPct = ((pageHeightPt - maxTopY) / pageHeightPt) * 100;
        const yBotPct = ((pageHeightPt - minBaselineY) / pageHeightPt) * 100;

        const normalized = normalizeRedactionBox(
          x1Pct,
          yTopPct,
          x2Pct,
          yBotPct,
          pageNum,
          `redact-search-${pageNum}-${++matchIdx}`,
          'search',
          fillHex
        );
        if (normalized) boxes.push(normalized);
      }
    }
  }

  return boxes;
}

/**
 * Permanently burns redaction rectangles onto PDF pages by rasterizing every redacted page
 * through PDF.js + Canvas so underlying text/links cannot be extracted or uncovered,
 * while copying unredacted pages verbatim as vector pages.
 */
export async function buildRedactedPdf(params: {
  fileBytes: Uint8Array;
  boxes: PdfRedactionBox[];
  fillHex: string;
  stripMetadata: boolean;
  onProgress?: (pct: number, status: string) => void;
  isCancelled?: () => boolean;
}): Promise<RedactedPdfResult> {
  const { fileBytes, boxes, fillHex, stripMetadata, onProgress, isCancelled } = params;
  if (boxes.length === 0) {
    throw new Error('Add at least one redaction box before exporting.');
  }

  const boxesByPage = new Map<number, PdfRedactionBox[]>();
  for (const box of boxes) {
    const arr = boxesByPage.get(box.pageNum) || [];
    arr.push(box);
    boxesByPage.set(box.pageNum, arr);
  }

  const [{ PDFDict, PDFDocument, PDFName }, pdfjs] = await Promise.all([
    import('pdf-lib'),
    loadPdfJs(),
  ]);

  onProgress?.(8, 'Loading PDF pages...');
  const srcPdfDoc = await PDFDocument.load(fileBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  const loadingTask = pdfjs.getDocument({ data: fileBytes.slice() });
  try {
    const pdfjsDoc = await loadingTask.promise;
    const pageCount = Math.min(srcPdfDoc.getPageCount(), pdfjsDoc.numPages);
    const outDoc = await PDFDocument.create({ updateMetadata: !stripMetadata });
    const redactedPages: number[] = [];

    for (let p = 1; p <= pageCount; p++) {
      if (isCancelled?.()) throw new Error('Redaction cancelled.');

      const pageBoxes = boxesByPage.get(p);
      if (!pageBoxes || pageBoxes.length === 0) {
        const [copied] = await outDoc.copyPages(srcPdfDoc, [p - 1]);
        outDoc.addPage(copied);
      } else {
        onProgress?.(
          Math.round(12 + ((p - 1) / Math.max(1, pageCount)) * 78),
          `Rasterizing and burning redactions on page ${p} of ${pageCount}...`
        );
        const pdfPage = await pdfjsDoc.getPage(p);
        const vp1 = pdfPage.getViewport({ scale: 1 });
        const targetScale = Math.max(1.25, Math.min(2.2, 2100 / Math.max(vp1.width, vp1.height)));
        const vp = pdfPage.getViewport({ scale: targetScale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          pdfPage.cleanup();
          throw new Error('Browser Canvas 2D context is unavailable for redaction.');
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pdfPage.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        pdfPage.cleanup();

        // Permanently overwrite redacted pixels using each box's own fill color.
        for (const box of pageBoxes) {
          ctx.fillStyle = box.fillHex || fillHex;
          const px = boxToCanvasPixels(box, canvas.width, canvas.height);
          ctx.fillRect(px.x, px.y, px.width, px.height);
        }

        const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
        if (!pngBlob) {
          throw new Error(`Failed to encode flattened image for page ${p}.`);
        }
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const embedded = await outDoc.embedPng(pngBytes);
        const outPage = outDoc.addPage([vp1.width, vp1.height]);
        outPage.drawImage(embedded, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        redactedPages.push(p);
      }
    }

    if (stripMetadata) {
      try {
        outDoc.catalog.delete(PDFName.of('Metadata'));
      } catch {
        // Ignore if catalog has no XMP stream.
      }
      const infoRef = outDoc.context.trailerInfo.Info;
      const infoDict = infoRef ? outDoc.context.lookupMaybe(infoRef, PDFDict) : undefined;
      if (infoDict) {
        for (const key of Array.from(infoDict.keys())) {
          infoDict.delete(key);
        }
      }
    } else {
      outDoc.setProducer('RazWebTools');
    }

    onProgress?.(95, 'Saving redacted PDF...');
    const saved = await outDoc.save();
    return {
      bytes: saved,
      pageCount,
      redactedPages,
      redactedBoxCount: boxes.length,
    };
  } finally {
    await loadingTask.destroy();
  }
}
