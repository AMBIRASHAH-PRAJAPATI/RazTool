/**
 * Pure, DOM-free PDF layout and color helpers shared across v1.7 PDF tools.
 * Testable directly in Node via `tests/core.test.ts`.
 */

export interface PdfRgb01 {
  r: number;
  g: number;
  b: number;
}

export type PdfPageNumberFormat = 'number' | 'of' | 'page';
export type PdfPageCornerPosition =
  | 'bottom-center'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-center'
  | 'top-right'
  | 'top-left';

export interface PdfCropMarginsPct {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Convert #rrggbb hex string to 0..1 RGB floats compatible with pdf-lib `rgb()`. */
export function hexToPdfRgb(hex: string): PdfRgb01 {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 0.08, g: 0.08, b: 0.075 };
  return {
    r: Number((parseInt(clean.slice(0, 2), 16) / 255).toFixed(4)),
    g: Number((parseInt(clean.slice(2, 4), 16) / 255).toFixed(4)),
    b: Number((parseInt(clean.slice(4, 6), 16) / 255).toFixed(4)),
  };
}

/** Format page number string with optional user prefix and numbering style. */
export function formatPageNumberLabel(
  displayedNum: number,
  displayedTotal: number,
  format: PdfPageNumberFormat,
  prefix = ''
): string {
  const safePrefix = prefix ? `${prefix.trim()} ` : '';
  if (format === 'of') return `${safePrefix}${displayedNum} of ${displayedTotal}`;
  if (format === 'page') return `${safePrefix}Page ${displayedNum} of ${displayedTotal}`;
  return `${safePrefix}${displayedNum}`;
}

/**
 * Compute bottom-left PDF coordinates (in points) for page numbering text.
 * Keeps `marginPt` padding inside every edge and centers horizontally when requested.
 */
export function computePdfPageNumberCoords(
  pageW: number,
  pageH: number,
  position: PdfPageCornerPosition,
  marginPt: number,
  textWidthPt: number,
  fontSizePt: number
): { x: number; y: number } {
  const safeMargin = Math.max(0, Math.min(marginPt, Math.min(pageW, pageH) * 0.25));
  const isTop = position.startsWith('top-');
  const y = isTop
    ? Math.max(0, pageH - safeMargin - fontSizePt * 0.85)
    : safeMargin === 0
      ? 2
      : safeMargin;

  let x = safeMargin;
  if (position.endsWith('-center')) {
    x = Math.max(safeMargin, (pageW - textWidthPt) / 2);
  } else if (position.endsWith('-right')) {
    x = Math.max(safeMargin, pageW - safeMargin - textWidthPt);
  }
  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
  };
}

/**
 * Compute a new PDF CropBox/MediaBox from top/right/bottom/left percentage margins.
 * Remember PDF Y=0 is at the BOTTOM edge, so `bottom` shifts `y` upward while
 * `top` + `bottom` together reduce `height`. Ensures at least 24pt width/height.
 */
export function computePdfCropMarginsBox(
  origX: number,
  origY: number,
  origW: number,
  origH: number,
  marginsPct: PdfCropMarginsPct
): { x: number; y: number; width: number; height: number } {
  const clampPct = (v: number) => Math.max(0, Math.min(45, Number.isFinite(v) ? v : 0));
  const top = clampPct(marginsPct.top);
  const right = clampPct(marginsPct.right);
  const bottom = clampPct(marginsPct.bottom);
  const left = clampPct(marginsPct.left);

  // Prevent opposite margins from crossing 90% total trim.
  const totalH = left + right;
  const effLeft = totalH > 90 ? (left / totalH) * 90 : left;
  const effRight = totalH > 90 ? (right / totalH) * 90 : right;

  const totalV = top + bottom;
  const effTop = totalV > 90 ? (top / totalV) * 90 : top;
  const effBottom = totalV > 90 ? (bottom / totalV) * 90 : bottom;

  const x = origX + (origW * effLeft) / 100;
  const y = origY + (origH * effBottom) / 100;
  const width = Math.max(24, origW * (1 - (effLeft + effRight) / 100));
  const height = Math.max(24, origH * (1 - (effTop + effBottom) / 100));

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
  };
}

/**
 * Reconstruct readable lines from PDF.js `getTextContent().items` using vertical Y jumps.
 */
export function joinPdfTextItems(
  items: Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>
): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;

  for (const item of items) {
    const str = item.str ?? '';
    const y = Array.isArray(item.transform) && item.transform.length >= 6 ? item.transform[5] : null;
    if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
      if (currentLine.trim()) lines.push(currentLine.trimEnd());
      currentLine = str;
    } else {
      if (currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += str;
    }
    if (item.hasEOL) {
      if (currentLine.trim()) lines.push(currentLine.trimEnd());
      currentLine = '';
      lastY = null;
    } else if (y !== null) {
      lastY = y;
    }
  }
  if (currentLine.trim()) lines.push(currentLine.trimEnd());
  return lines.join('\n');
}

export type StandardPdfPaper = 'a4' | 'letter' | 'legal' | 'a5';

export const PDF_PAPER_DIMS_PT: Record<StandardPdfPaper, { w: number; h: number; label: string }> = {
  a4: { w: 595.28, h: 841.89, label: 'A4 (210×297 mm)' },
  letter: { w: 612, h: 792, label: 'US Letter (8.5×11 in)' },
  legal: { w: 612, h: 1008, label: 'US Legal (8.5×14 in)' },
  a5: { w: 419.53, h: 595.28, label: 'A5 (148×210 mm)' },
};

/**
 * Compute target PDF page size + embedded page draw rectangle when standardizing pages
 * to A4/Letter/Legal/A5 in either Fit (contain) or Fill (cover) mode.
 */
export function computePdfResizePlacement(
  srcW: number,
  srcH: number,
  paper: StandardPdfPaper,
  orientation: 'auto' | 'portrait' | 'landscape',
  fitMode: 'contain' | 'cover',
  marginPt = 12
): { targetW: number; targetH: number; x: number; y: number; drawW: number; drawH: number } {
  const base = PDF_PAPER_DIMS_PT[paper];
  const wantLandscape =
    orientation === 'landscape' || (orientation === 'auto' && srcW > srcH);
  const targetW = wantLandscape ? base.h : base.w;
  const targetH = wantLandscape ? base.w : base.h;

  const safeMargin = fitMode === 'contain' ? Math.max(0, Math.min(marginPt, Math.min(targetW, targetH) * 0.2)) : 0;
  const availW = Math.max(24, targetW - safeMargin * 2);
  const availH = Math.max(24, targetH - safeMargin * 2);
  const scaleX = availW / Math.max(1, srcW);
  const scaleY = availH / Math.max(1, srcH);
  const scale = fitMode === 'cover' ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);

  const drawW = srcW * scale;
  const drawH = srcH * scale;
  return {
    targetW: Number(targetW.toFixed(2)),
    targetH: Number(targetH.toFixed(2)),
    x: Number(((targetW - drawW) / 2).toFixed(2)),
    y: Number(((targetH - drawH) / 2).toFixed(2)),
    drawW: Number(drawW.toFixed(2)),
    drawH: Number(drawH.toFixed(2)),
  };
}

