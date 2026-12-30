export type WordFontKind = 'serif' | 'sans' | 'mono';

export interface PdfFontDescriptorMeta {
  bold?: boolean;
  italic?: boolean;
  fontWeight?: number;
  italicAngle?: number;
  fontFamily?: WordFontKind;
  rawName?: string;
}

export interface RawPdfTextItem {
  str?: string;
  transform?: number[];
  width?: number;
  fontName?: string;
  hasEOL?: boolean;
  color?: string;
}

export type PdfTextStyleMap = Record<
  string,
  | {
      fontFamily?: string;
      fontKind?: WordFontKind;
      bold?: boolean;
      italic?: boolean;
    }
  | undefined
>;

export interface WordTextSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
  linkUrl?: string;
  fontSize?: number;
  fontFamily?: WordFontKind;
}

export interface PdfHorizontalRule {
  x1: number;
  x2: number;
  y: number;
  thickness?: number;
  color?: string;
  tilted?: boolean;
}

export interface PdfVerticalRule {
  x: number;
  y1: number;
  y2: number;
  thickness?: number;
  color?: string;
}

export interface PdfVectorRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fillColor?: string;
  strokeColor?: string;
  lineWidth?: number;
}

export interface PdfVectorArrow {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  direction: 'right' | 'left' | 'up' | 'down';
  color?: string;
}

export interface PdfTextColorSpan {
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface PdfImagePlacement {
  name?: string;
  inlineData?: unknown;
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl?: string;
}

export interface PdfOpListGraphics {
  horizontalRules: PdfHorizontalRule[];
  verticalRules: PdfVerticalRule[];
  rects: PdfVectorRect[];
  arrows: PdfVectorArrow[];
  textColors: PdfTextColorSpan[];
  imagePlacements: PdfImagePlacement[];
}

export interface PdfLinkAnnotation {
  url: string;
  rect: [number, number, number, number];
}

export interface PdfEmbeddedImageBlock {
  x: number;
  y: number;
  widthPt: number;
  heightPt: number;
  dataUrl: string;
}

export interface PdfTableCell {
  text: string;
  spans?: WordTextSpan[];
  align?: 'left' | 'center' | 'right';
  fillColor?: string;
  borderColor?: string;
  borderSize?: number;
  colspan?: number;
  rowspan?: number;
  mergedContinuation?: boolean;
}

export type PdfWordBlock =
  | {
      type: 'heading';
      level: 1 | 2;
      spans?: WordTextSpan[];
      text: string;
      fontSize?: number;
      fontFamily?: WordFontKind;
      align?: 'left' | 'center' | 'right';
    }
  | {
      type: 'paragraph';
      spans: WordTextSpan[];
      text: string;
      align?: 'left' | 'center' | 'right';
      callout?: { fillColor?: string; borderColor?: string; borderSize?: number };
    }
  | { type: 'split-row'; left: WordTextSpan[]; right: WordTextSpan[]; text: string }
  | { type: 'list-item'; bullet: boolean; numbered?: boolean; level?: 0 | 1; spans: WordTextSpan[]; text: string }
  | { type: 'table'; rows: string[][]; cells?: PdfTableCell[][] }
  | {
      type: 'divider';
      orientation: 'horizontal' | 'vertical';
      color?: string;
      thickness?: number;
      text: string;
    }
  | {
      type: 'image';
      dataUrl: string;
      widthPt: number;
      heightPt: number;
      align?: 'left' | 'center' | 'right';
      text: string;
    };

export interface ExtractedPdfWordPage {
  pageNum: number;
  widthPt?: number;
  heightPt?: number;
  dominantFont?: WordFontKind;
  blocks: PdfWordBlock[];
  rawText: string;
  wordCount: number;
}

export interface PdfToWordBuildOptions {
  title?: string;
  detectHeadings: boolean;
  includePageBreaks: boolean;
}

interface TextToken {
  x: number;
  endX: number;
  y: number;
  size: number;
  str: string;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
  linkUrl?: string;
  fontKind: WordFontKind;
  isIconGlyph: boolean;
}

interface ColumnSegment {
  x: number;
  endX: number;
  text: string;
  spans: WordTextSpan[];
}

interface GroupedLine {
  y: number;
  minX: number;
  maxX: number;
  fontSize: number;
  segments: ColumnSegment[];
  fullText: string;
  spans: WordTextSpan[];
  boldRatio: number;
}

const BULLET_GLYPH_RE = /^[•●○▪▫◦·∙‣⁃■□➤➢*-]/;
const BULLET_RE = /^[•●○▪▫◦·∙‣⁃■□➤➢*-]\s+/;
const NUMBER_LIST_RE = /^\d+[.)]\s+/;
const ICON_FONT_RE = /awesome|wingding|webding|dingbat|icomoon|material|feather|lucide|typicons|ionicons/i;
const PUA_RE = /[\uE000-\uF8FF]/g;

/**
 * Strips a leading list bullet glyph and its separating whitespace across span boundaries,
 * preventing double bullets when PDF bullets sit in an isolated smaller span.
 */
export function stripBulletPrefixFromSpans(spans: WordTextSpan[]): WordTextSpan[] {
  if (spans.length === 0) return [];
  const out = spans.map((s) => ({ ...s }));
  const first = out[0];
  if (BULLET_GLYPH_RE.test(first.text.trimStart())) {
    const trimmed = first.text.trimStart();
    if (BULLET_RE.test(trimmed)) {
      first.text = trimmed.replace(BULLET_RE, '');
    } else if (trimmed.length === 1) {
      first.text = '';
      if (out[1]) {
        out[1] = { ...out[1], text: out[1].text.replace(/^\s+/, '') };
      }
    }
  }
  return out.filter((s) => s.text.length > 0);
}

/**
 * Strips a leading ordinal prefix (`1. `, `2) `) across span boundaries for native Word numbering lists.
 */
export function stripNumberPrefixFromSpans(spans: WordTextSpan[]): WordTextSpan[] {
  if (spans.length === 0) return [];
  const out = spans.map((s) => ({ ...s }));
  const first = out[0];
  const trimmed = first.text.trimStart();
  if (NUMBER_LIST_RE.test(trimmed)) {
    first.text = trimmed.replace(NUMBER_LIST_RE, '');
  } else if (/^\d+[.)]?$/.test(trimmed)) {
    first.text = '';
    if (out[1]) {
      out[1] = { ...out[1], text: out[1].text.replace(/^[.)]?\s+/, '') };
    }
  }
  return out.filter((s) => s.text.length > 0);
}

function clampByteHex(val: number): string {
  const n = Math.max(0, Math.min(255, Math.round(val)));
  return n.toString(16).padStart(2, '0').toUpperCase();
}

function normalizeColorHex(raw: unknown, mode: 'rgb' | 'cmyk' | 'gray' = 'rgb'): string | undefined {
  if (typeof raw === 'string') {
    const cleaned = raw.trim();
    const hex6 = cleaned.match(/^#?([0-9a-f]{6})$/i);
    if (hex6) return `#${hex6[1].toUpperCase()}`;
    const hex3 = cleaned.match(/^#?([0-9a-f]{3})$/i);
    if (hex3) {
      const [r, g, b] = hex3[1].toUpperCase().split('');
      return `#${r}${r}${g}${g}${b}${b}`;
    }
    return undefined;
  }
  if (Array.isArray(raw) && raw.length === 1 && typeof raw[0] === 'string') {
    return normalizeColorHex(raw[0], mode);
  }
  if (!Array.isArray(raw)) return undefined;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return undefined;

  if (mode === 'gray' && nums.length >= 1) {
    const g = nums[0] <= 1 ? nums[0] * 255 : nums[0];
    const h = clampByteHex(g);
    return `#${h}${h}${h}`;
  }
  if (mode === 'cmyk' && nums.length >= 4) {
    const scale = nums.some((n) => n > 1) ? 100 : 1;
    const [c, m, y, k] = nums.map((n) => Math.max(0, Math.min(1, n / scale)));
    const r = 255 * (1 - c) * (1 - k);
    const g = 255 * (1 - m) * (1 - k);
    const b = 255 * (1 - y) * (1 - k);
    return `#${clampByteHex(r)}${clampByteHex(g)}${clampByteHex(b)}`;
  }
  if (nums.length >= 3) {
    const isUnit = nums.slice(0, 3).every((n) => n >= 0 && n <= 1);
    const mul = isUnit ? 255 : 1;
    return `#${clampByteHex(nums[0] * mul)}${clampByteHex(nums[1] * mul)}${clampByteHex(nums[2] * mul)}`;
  }
  return undefined;
}

function isNearWhiteHex(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return r >= 250 && g >= 250 && b >= 250;
}

function isPureBlackHex(hex?: string): boolean {
  return hex === '#000000';
}

export interface PdfGraphicsOpsTable {
  save?: number;
  restore?: number;
  transform?: number;
  constructPath?: number;
  setLineWidth?: number;
  setFillRGBColor?: number;
  setStrokeRGBColor?: number;
  setFillCMYKColor?: number;
  setStrokeCMYKColor?: number;
  setFillGray?: number;
  setStrokeGray?: number;
  setFillColor?: number;
  setStrokeColor?: number;
  setTextMatrix?: number;
  moveText?: number;
  setLeadingMoveText?: number;
  setLeading?: number;
  nextLine?: number;
  beginText?: number;
  endText?: number;
  showText?: number;
  showSpacedText?: number;
  nextLineShowText?: number;
  nextLineSetSpacingShowText?: number;
  paintImageXObject?: number;
  paintInlineImageXObject?: number;
  stroke?: number;
  closeStroke?: number;
  fill?: number;
  eoFill?: number;
  fillStroke?: number;
  eoFillStroke?: number;
  closeFillStroke?: number;
  closeEOFillStroke?: number;
  endPath?: number;
  clip?: number;
  eoClip?: number;
}

function extractShowTextString(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (!Array.isArray(arg)) return '';
  let out = '';
  for (const glyph of arg) {
    if (typeof glyph === 'string') {
      out += glyph;
    } else if (glyph && typeof glyph === 'object') {
      const g = glyph as { unicode?: string; fontChar?: string; isSpace?: boolean };
      if (typeof g.unicode === 'string') {
        out += g.unicode;
      } else if (typeof g.fontChar === 'string') {
        out += g.fontChar;
      } else if (g.isSpace) {
        out += ' ';
      }
    }
  }
  return out;
}

/**
 * Extracts vector rules, callout/table rectangles, arrows, text colors, and image placements
 * from PDF.js `getOperatorList()` output.
 */
export function extractPdfOpListGraphics(
  opList: { fnArray?: number[] | ArrayLike<number>; argsArray?: unknown[] },
  ops: PdfGraphicsOpsTable
): PdfOpListGraphics {
  const result: PdfOpListGraphics = {
    horizontalRules: [],
    verticalRules: [],
    rects: [],
    arrows: [],
    textColors: [],
    imagePlacements: [],
  };
  if (!opList?.fnArray || !opList?.argsArray) return result;

  type Ctm = [number, number, number, number, number, number];
  interface GState {
    ctm: Ctm;
    fillColor?: string;
    strokeColor?: string;
    lineWidth: number;
  }

  let state: GState = {
    ctm: [1, 0, 0, 1, 0, 0],
    fillColor: undefined,
    strokeColor: undefined,
    lineWidth: 1,
  };
  const stack: GState[] = [];

  let textMatrix: Ctm = [1, 0, 0, 1, 0, 0];
  let lineMatrix: Ctm = [1, 0, 0, 1, 0, 0];
  let leading = 12;

  const applyCtm = (x: number, y: number): [number, number] => [
    state.ctm[0] * x + state.ctm[2] * y + state.ctm[4],
    state.ctm[1] * x + state.ctm[3] * y + state.ctm[5],
  ];

  const multiplyMatrix = (m1: Ctm, m2: number[]): Ctm => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];

  const skipDrawOps = new Set<number>([
    ops.endPath ?? 28,
    ops.clip ?? 29,
    ops.eoClip ?? 30,
  ]);
  const fillDrawOps = new Set<number>([
    ops.fill ?? 22,
    ops.eoFill ?? 23,
    ops.fillStroke ?? 24,
    ops.eoFillStroke ?? 25,
    ops.closeFillStroke ?? 26,
    ops.closeEOFillStroke ?? 27,
  ]);
  const strokeDrawOps = new Set<number>([
    ops.stroke ?? 20,
    ops.closeStroke ?? 21,
    ops.fillStroke ?? 24,
    ops.eoFillStroke ?? 25,
    ops.closeFillStroke ?? 26,
    ops.closeEOFillStroke ?? 27,
  ]);

  const fnCount = opList.fnArray.length;
  for (let i = 0; i < fnCount; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === ops.save) {
      stack.push({
        ctm: [...state.ctm],
        fillColor: state.fillColor,
        strokeColor: state.strokeColor,
        lineWidth: state.lineWidth,
      });
    } else if (fn === ops.restore) {
      const prev = stack.pop();
      state = prev || { ctm: [1, 0, 0, 1, 0, 0], lineWidth: 1 };
    } else if (fn === ops.transform && Array.isArray(args) && args.length >= 6) {
      state.ctm = multiplyMatrix(state.ctm, args as number[]);
    } else if (ops.setLineWidth !== undefined && fn === ops.setLineWidth && Array.isArray(args)) {
      const lw = Number(args[0]);
      if (Number.isFinite(lw) && lw > 0) state.lineWidth = lw;
    } else if (
      (ops.setFillRGBColor !== undefined && fn === ops.setFillRGBColor) ||
      (ops.setFillColor !== undefined && fn === ops.setFillColor)
    ) {
      const hex = normalizeColorHex(args, 'rgb');
      if (hex) state.fillColor = hex;
    } else if (
      (ops.setStrokeRGBColor !== undefined && fn === ops.setStrokeRGBColor) ||
      (ops.setStrokeColor !== undefined && fn === ops.setStrokeColor)
    ) {
      const hex = normalizeColorHex(args, 'rgb');
      if (hex) state.strokeColor = hex;
    } else if (ops.setFillCMYKColor !== undefined && fn === ops.setFillCMYKColor) {
      const hex = normalizeColorHex(args, 'cmyk');
      if (hex) state.fillColor = hex;
    } else if (ops.setStrokeCMYKColor !== undefined && fn === ops.setStrokeCMYKColor) {
      const hex = normalizeColorHex(args, 'cmyk');
      if (hex) state.strokeColor = hex;
    } else if (ops.setFillGray !== undefined && fn === ops.setFillGray) {
      const hex = normalizeColorHex(args, 'gray');
      if (hex) state.fillColor = hex;
    } else if (ops.setStrokeGray !== undefined && fn === ops.setStrokeGray) {
      const hex = normalizeColorHex(args, 'gray');
      if (hex) state.strokeColor = hex;
    } else if (ops.beginText !== undefined && fn === ops.beginText) {
      textMatrix = [1, 0, 0, 1, 0, 0];
      lineMatrix = [1, 0, 0, 1, 0, 0];
    } else if (ops.setLeading !== undefined && fn === ops.setLeading && Array.isArray(args)) {
      const lv = Number(args[0]);
      if (Number.isFinite(lv)) leading = lv;
    } else if (ops.setTextMatrix !== undefined && fn === ops.setTextMatrix && Array.isArray(args)) {
      const rawMat = args[0] && typeof args[0] === 'object' ? Object.values(args[0] as Record<string, number>) : (args as number[]);
      if (rawMat.length >= 6) {
        textMatrix = [rawMat[0], rawMat[1], rawMat[2], rawMat[3], rawMat[4], rawMat[5]];
        lineMatrix = [...textMatrix];
      }
    } else if (
      ((ops.moveText !== undefined && fn === ops.moveText) ||
        (ops.setLeadingMoveText !== undefined && fn === ops.setLeadingMoveText)) &&
      Array.isArray(args) &&
      args.length >= 2
    ) {
      const tx = Number(args[0]) || 0;
      const ty = Number(args[1]) || 0;
      if (fn === ops.setLeadingMoveText) leading = -ty;
      lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, tx, ty]);
      textMatrix = [...lineMatrix];
    } else if (ops.nextLine !== undefined && fn === ops.nextLine) {
      lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
      textMatrix = [...lineMatrix];
    } else if (
      ((ops.showText !== undefined && fn === ops.showText) ||
        (ops.showSpacedText !== undefined && fn === ops.showSpacedText) ||
        (ops.nextLineShowText !== undefined && fn === ops.nextLineShowText) ||
        (ops.nextLineSetSpacingShowText !== undefined && fn === ops.nextLineSetSpacingShowText)) &&
      Array.isArray(args)
    ) {
      if (
        (ops.nextLineShowText !== undefined && fn === ops.nextLineShowText) ||
        (ops.nextLineSetSpacingShowText !== undefined && fn === ops.nextLineSetSpacingShowText)
      ) {
        lineMatrix = multiplyMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
        textMatrix = [...lineMatrix];
      }
      const txt = extractShowTextString(args[args.length - 1]).trim();
      if (txt && state.fillColor && !isPureBlackHex(state.fillColor)) {
        const [ux, uy] = applyCtm(textMatrix[4], textMatrix[5]);
        result.textColors.push({ x: ux, y: uy, text: txt, color: state.fillColor });
      }
    } else if (
      ((ops.paintImageXObject !== undefined && fn === ops.paintImageXObject) ||
        (ops.paintInlineImageXObject !== undefined && fn === ops.paintInlineImageXObject)) &&
      Array.isArray(args)
    ) {
      const c0 = applyCtm(0, 0);
      const c1 = applyCtm(1, 0);
      const c2 = applyCtm(0, 1);
      const c3 = applyCtm(1, 1);
      const xs = [c0[0], c1[0], c2[0], c3[0]];
      const ys = [c0[1], c1[1], c2[1], c3[1]];
      const w = Math.max(...xs) - Math.min(...xs);
      const h = Math.max(...ys) - Math.min(...ys);
      if (w >= 12 && h >= 12) {
        const firstArg = args[0];
        result.imagePlacements.push({
          name: typeof firstArg === 'string' ? firstArg : undefined,
          inlineData: typeof firstArg === 'object' && firstArg !== null ? firstArg : undefined,
          x: Math.min(...xs),
          y: Math.min(...ys),
          width: w,
          height: h,
        });
      }
    } else if (fn === ops.constructPath && Array.isArray(args)) {
      const [drawOp, dataArr, minMax] = args as [
        number,
        Array<ArrayLike<number>> | undefined,
        ArrayLike<number> | undefined,
      ];
      if (skipDrawOps.has(drawOp)) continue;

      const hasFill = fillDrawOps.has(drawOp);
      const hasStroke = strokeDrawOps.has(drawOp) || !hasFill;
      const strokeHex = hasStroke ? state.strokeColor : undefined;
      const fillHex = hasFill && !isNearWhiteHex(state.fillColor) ? state.fillColor : undefined;
      const primaryColor = strokeHex || fillHex;

      let foundGeometry = false;
      const drawData = dataArr?.[0];
      if (drawData && drawData.length > 0) {
        let pts: Array<[number, number]> = [];
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;

        const addPt = (px: number, py: number) => {
          const [tx, ty] = applyCtm(px, py);
          pts.push([tx, ty]);
          if (tx < minX) minX = tx;
          if (tx > maxX) maxX = tx;
          if (ty < minY) minY = ty;
          if (ty > maxY) maxY = ty;
        };

        const flushSubpath = () => {
          if (pts.length >= 2) {
            const dx = maxX - minX;
            const dy = maxY - minY;
            const first = pts[0];
            const last = pts[pts.length - 1];
            const slopeDy = Math.abs(last[1] - first[1]);

            if (dx >= 6 && (dy <= 5.5 || (pts.length === 2 && slopeDy <= 5.5))) {
              result.horizontalRules.push({
                x1: minX,
                x2: maxX,
                y: (minY + maxY) / 2,
                thickness: Math.max(state.lineWidth, dy || 0.75),
                color: primaryColor,
                tilted: dy > 1.5,
              });
              foundGeometry = true;
            } else if (dx <= 4.5 && dy >= 12) {
              result.verticalRules.push({
                x: (minX + maxX) / 2,
                y1: minY,
                y2: maxY,
                thickness: Math.max(state.lineWidth, dx || 0.75),
                color: primaryColor,
              });
              foundGeometry = true;
            } else if (pts.length >= 4 && pts.length <= 7 && dx >= 8 && dy >= 6) {
              const axisAlignedEdges = pts.slice(1).every(([px, py], idx) => {
                const [qx, qy] = pts[idx];
                return Math.abs(px - qx) < 1.5 || Math.abs(py - qy) < 1.5;
              });
              if (axisAlignedEdges && (fillHex || strokeHex || dx >= 14)) {
                result.rects.push({
                  x1: minX,
                  y1: minY,
                  x2: maxX,
                  y2: maxY,
                  fillColor: fillHex,
                  strokeColor: strokeHex,
                  lineWidth: state.lineWidth,
                });
                foundGeometry = true;
              } else if (pts.length >= 3 && Math.max(dx, dy) >= 8 && Math.min(dx, dy) <= 22) {
                const netDx = last[0] - first[0];
                const netDy = last[1] - first[1];
                const direction: PdfVectorArrow['direction'] =
                  Math.abs(netDx) >= Math.abs(netDy)
                    ? netDx >= 0
                      ? 'right'
                      : 'left'
                    : netDy >= 0
                      ? 'up'
                      : 'down';
                result.arrows.push({
                  x1: minX,
                  y1: minY,
                  x2: maxX,
                  y2: maxY,
                  direction,
                  color: primaryColor,
                });
                foundGeometry = true;
              }
            }
          }
          pts = [];
          minX = Infinity;
          maxX = -Infinity;
          minY = Infinity;
          maxY = -Infinity;
        };

        let p = 0;
        while (p < drawData.length) {
          const op = drawData[p++];
          if (op === 0 && p + 1 < drawData.length) {
            flushSubpath();
            addPt(drawData[p++], drawData[p++]);
          } else if (op === 1 && p + 1 < drawData.length) {
            addPt(drawData[p++], drawData[p++]);
          } else if (op === 2 && p + 5 < drawData.length) {
            addPt(drawData[p + 4], drawData[p + 5]);
            p += 6;
          } else if (op === 3 && p + 3 < drawData.length) {
            addPt(drawData[p + 2], drawData[p + 3]);
            p += 4;
          } else if (op === 4) {
            flushSubpath();
          } else {
            break;
          }
        }
        flushSubpath();
      }

      if (!foundGeometry && minMax && minMax.length >= 4) {
        const corners = [
          applyCtm(minMax[0], minMax[1]),
          applyCtm(minMax[2], minMax[1]),
          applyCtm(minMax[0], minMax[3]),
          applyCtm(minMax[2], minMax[3]),
        ];
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const x1 = Math.min(...xs);
        const x2 = Math.max(...xs);
        const y1 = Math.min(...ys);
        const y2 = Math.max(...ys);
        const dx = x2 - x1;
        const dy = y2 - y1;
        if (dy <= 5.5 && dx >= 6) {
          result.horizontalRules.push({
            x1,
            x2,
            y: (y1 + y2) / 2,
            thickness: Math.max(state.lineWidth, dy || 0.75),
            color: primaryColor,
          });
        } else if (dx <= 4.5 && dy >= 12) {
          result.verticalRules.push({
            x: (x1 + x2) / 2,
            y1,
            y2,
            thickness: Math.max(state.lineWidth, dx || 0.75),
            color: primaryColor,
          });
        } else if (dx >= 10 && dy >= 8 && (fillHex || strokeHex)) {
          result.rects.push({
            x1,
            y1,
            x2,
            y2,
            fillColor: fillHex,
            strokeColor: strokeHex,
            lineWidth: state.lineWidth,
          });
        }
      }
    }
  }
  return result;
}

/**
 * Extracts horizontal thin stroke/fill segments (underlines and horizontal rules) in PDF user coordinates
 * from PDF.js `getOperatorList()` output.
 */
export function extractHorizontalRulesFromOpList(
  opList: { fnArray?: number[] | ArrayLike<number>; argsArray?: unknown[] },
  ops: PdfGraphicsOpsTable
): PdfHorizontalRule[] {
  return extractPdfOpListGraphics(opList, ops).horizontalRules;
}

export function normalizePdfFontKey(name: string | undefined): string {
  if (!name) return '';
  return name.replace(/^[A-Z]{6}\+/, '').replace(/^\/+/, '').trim().toLowerCase();
}

/**
 * Parses OpenType/TrueType SFNT binary `head` and `OS/2` tables to extract exact weight and italic flags.
 */
export function inspectSfntFontStyle(data: Uint8Array | null | undefined): {
  bold: boolean;
  italic: boolean;
  weight: number;
} {
  if (!data || data.length < 16) return { bold: false, italic: false, weight: 0 };
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const numTables = dv.getUint16(4, false);
  let bold = false;
  let italic = false;
  let weight = 0;

  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > data.length) break;
    const tag = String.fromCharCode(data[rec], data[rec + 1], data[rec + 2], data[rec + 3]);
    const off = dv.getUint32(rec + 8, false);
    const len = dv.getUint32(rec + 12, false);
    if (tag === 'head' && len >= 46 && off + 46 <= data.length) {
      const macStyle = dv.getUint16(off + 44, false);
      if (macStyle & 0x01) bold = true;
      if (macStyle & 0x02) italic = true;
    } else if (tag === 'OS/2' && len >= 64 && off + 64 <= data.length) {
      weight = dv.getUint16(off + 4, false);
      const fsSel = dv.getUint16(off + 62, false);
      if (weight >= 600 || (fsSel & 0x20) !== 0) bold = true;
      if ((fsSel & 0x01) !== 0 || (fsSel & 0x200) !== 0) italic = true;
    }
  }
  return { bold, italic, weight };
}

/**
 * Inspects PDF Font & FontDescriptor dictionaries via `pdf-lib` (`/FontWeight`, `/ItalicAngle`, `/Flags`, `/BaseFont`)
 * so embedded composite fonts with opaque or subsetted names retain exact weight, italic, and serif metadata.
 */
export async function extractPdfLibFontDescriptors(
  pdfBytes: Uint8Array
): Promise<Map<string, PdfFontDescriptorMeta>> {
  const map = new Map<string, PdfFontDescriptorMeta>();
  try {
    const { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } = await import('pdf-lib');
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true, updateMetadata: false });

    const recordFontDict = (fontDict: import('pdf-lib').PDFDict) => {
      const baseFontObj = fontDict.lookupMaybe(PDFName.of('BaseFont'), PDFName);
      const rawBase = baseFontObj?.decodeText();

      let descriptor = fontDict.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
      if (!descriptor) {
        const descendants = fontDict.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray);
        if (descendants && descendants.size() > 0) {
          const firstDesc = descendants.lookupMaybe(0, PDFDict);
          if (firstDesc) {
            descriptor = firstDesc.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict);
          }
        }
      }

      const fontNameObj = descriptor?.lookupMaybe(PDFName.of('FontName'), PDFName);
      const rawName = fontNameObj?.decodeText() || rawBase;
      if (!rawName && !rawBase) return;

      const weightNum = descriptor?.lookupMaybe(PDFName.of('FontWeight'), PDFNumber)?.asNumber();
      const italicAngle = descriptor?.lookupMaybe(PDFName.of('ItalicAngle'), PDFNumber)?.asNumber();
      const flags = descriptor?.lookupMaybe(PDFName.of('Flags'), PDFNumber)?.asNumber() ?? 0;

      const boldFromWeight = typeof weightNum === 'number' && weightNum >= 600;
      const boldFromFlags = (flags & 262144) !== 0; // ForceBold bit 19
      const italicFromAngle = typeof italicAngle === 'number' && Math.abs(italicAngle) >= 1.5;
      const italicFromFlags = (flags & 64) !== 0; // Italic bit 7
      const isMono = (flags & 1) !== 0; // FixedPitch bit 1
      const isSerif = (flags & 2) !== 0; // Serif bit 2

      const meta: PdfFontDescriptorMeta = {
        bold: boldFromWeight || boldFromFlags || undefined,
        italic: italicFromAngle || italicFromFlags || undefined,
        fontWeight: weightNum,
        italicAngle,
        fontFamily: isMono ? 'mono' : isSerif ? 'serif' : undefined,
        rawName: rawName || rawBase,
      };

      for (const candidate of [rawBase, rawName]) {
        if (!candidate) continue;
        map.set(candidate.toLowerCase(), meta);
        const norm = normalizePdfFontKey(candidate);
        if (norm) map.set(norm, meta);
      }
    };

    for (const page of doc.getPages()) {
      const resources = page.node.Resources();
      if (!resources) continue;
      const fontMap = resources.lookupMaybe(PDFName.of('Font'), PDFDict);
      if (!fontMap) continue;
      for (const [, val] of fontMap.entries()) {
        const resolved = doc.context.lookup(val);
        if (resolved instanceof PDFDict) {
          recordFontDict(resolved);
        }
      }
    }
  } catch {
    // Fallback gracefully if a PDF has malformed font dictionaries.
  }
  return map;
}

function detectFontStyle(
  fontName: string | undefined,
  styles?: PdfTextStyleMap
): { bold: boolean; italic: boolean; fontKind: WordFontKind; isIconFont: boolean } {
  const entry = fontName ? styles?.[fontName] : undefined;
  const family = entry?.fontFamily || '';
  const combined = `${fontName || ''} ${family}`.toLowerCase();
  const bold =
    Boolean(entry?.bold) ||
    /(bold|black|heavy|semibold|demi|700|800|900|[-_]bd\b|cmbx|bx\d+|ob\b|obi\b|oz\b)/.test(combined);
  const italic =
    Boolean(entry?.italic) ||
    /(italic|oblique|slant|[-_]it\b|cmti|cmsl|oi\b|obi\b)/.test(combined);
  const isIconFont = ICON_FONT_RE.test(combined);
  let fontKind: WordFontKind = entry?.fontKind || 'sans';
  if (!entry?.fontKind) {
    if (/mono|courier|consolas|menlo|jetbrains|fira\s?code|cmtt/.test(combined)) {
      fontKind = 'mono';
    } else if (/serif|times|georgia|garamond|libertin|cambria|palatino|newcm|charter/.test(combined)) {
      fontKind = 'serif';
    }
  }
  return { bold, italic, fontKind, isIconFont };
}

function cleanPdfGlyphString(raw: string, isIconFont: boolean): string {
  const withoutPua = raw.replace(PUA_RE, '').replace(/\uFFFD/g, '');
  if (!withoutPua.trim()) return '';
  if (isIconFont) return '';
  // Drop isolated typographic icon substitutes (for example ï or § used by icon subsets before links).
  if (/^[ï§¶†‡¤¦]$/.test(withoutPua.trim())) return '';
  return withoutPua;
}

function mergeSpans(spans: WordTextSpan[]): WordTextSpan[] {
  const out: WordTextSpan[] = [];
  for (const s of spans) {
    if (!s.text) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(s.bold) &&
      Boolean(prev.italic) === Boolean(s.italic) &&
      Boolean(prev.underline) === Boolean(s.underline) &&
      Boolean(prev.strike) === Boolean(s.strike) &&
      prev.color === s.color &&
      prev.highlight === s.highlight &&
      prev.linkUrl === s.linkUrl &&
      prev.fontSize === s.fontSize &&
      prev.fontFamily === s.fontFamily
    ) {
      prev.text += s.text;
    } else {
      out.push({ ...s });
    }
  }
  return out;
}

function tokensToSpans(tokens: TextToken[]): { text: string; spans: WordTextSpan[] } {
  const rawSpans: WordTextSpan[] = [];
  let plain = '';
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    let prefix = '';
    if (prev && plain && !plain.endsWith(' ') && !tk.str.startsWith(' ')) {
      const gap = tk.x - prev.endX;
      const isTightPunct = /^[,.;:!?\])]/.test(tk.str);
      if (gap > tk.size * 0.85 && !isTightPunct) {
        prefix = ' \u00A0 ';
      } else if ((gap > tk.size * 0.14 || prev.endX === prev.x) && (!isTightPunct || gap > tk.size * 0.35)) {
        prefix = ' ';
      }
    }
    const fontSz = Math.round(tk.size * 2) / 2;
    const isolateSeparator =
      Boolean(prefix) && Boolean(tk.underline || tk.strike || tk.linkUrl || tk.color || tk.highlight);
    if (isolateSeparator) {
      rawSpans.push({
        text: prefix,
        bold: false,
        italic: false,
        fontSize: fontSz,
        fontFamily: tk.fontKind,
      });
      plain += prefix;
      rawSpans.push({
        text: tk.str,
        bold: tk.bold,
        italic: tk.italic,
        underline: tk.underline,
        strike: tk.strike,
        color: tk.color,
        highlight: tk.highlight,
        linkUrl: tk.linkUrl,
        fontSize: fontSz,
        fontFamily: tk.fontKind,
      });
      plain += tk.str;
    } else {
      const piece = `${prefix}${tk.str}`;
      plain += piece;
      rawSpans.push({
        text: piece,
        bold: tk.bold,
        italic: tk.italic,
        underline: tk.underline,
        strike: tk.strike,
        color: tk.color,
        highlight: tk.highlight,
        linkUrl: tk.linkUrl,
        fontSize: fontSz,
        fontFamily: tk.fontKind,
      });
    }
  }
  return {
    text: plain.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim(),
    spans: mergeSpans(rawSpans),
  };
}

interface VerticalSplitBoundary {
  x: number;
  y1: number;
  y2: number;
}

function groupLinesFromTokens(
  tokens: TextToken[],
  verticalBoundaries: VerticalSplitBoundary[] = []
): GroupedLine[] {
  const lines: GroupedLine[] = [];
  let bucket: TextToken[] = [];
  let bucketY = tokens[0].y;

  const hasVerticalDividerBetween = (prev: TextToken, cur: TextToken, y: number): boolean => {
    if (verticalBoundaries.length === 0) return false;
    const gapX = cur.x - prev.endX;
    if (gapX < 2) return false;
    return verticalBoundaries.some(
      (vb) =>
        vb.y1 - 3 <= y &&
        y <= vb.y2 + 3 &&
        vb.x >= prev.endX - 2 &&
        vb.x <= cur.x + 2
    );
  };

  const flushBucket = () => {
    if (bucket.length === 0) return;
    bucket.sort((a, b) => a.x - b.x);
    // Drop standalone icon-font glyphs (such as single '#', 'ï', '§' before contact labels).
    const filtered = bucket.filter((tk, idx) => {
      if (tk.isIconGlyph) return false;
      const t = tk.str.trim();
      if (t === '#' && (idx === 0 || (bucket[idx - 1] && tk.x - bucket[idx - 1].endX > tk.size * 0.4))) {
        const next = bucket[idx + 1];
        if (!next || next.x - tk.endX > tk.size * 0.25) return false;
      }
      return true;
    });
    if (filtered.length === 0) {
      bucket = [];
      return;
    }

    const avgSize = filtered.reduce((s, t) => s + t.size, 0) / filtered.length;
    const colThreshold = Math.max(13, avgSize * 1.7);

    const segments: ColumnSegment[] = [];
    let currentTokens: TextToken[] = [filtered[0]];
    for (let i = 1; i < filtered.length; i++) {
      const prev = filtered[i - 1];
      const cur = filtered[i];
      const gapX = cur.x - prev.endX;
      if (
        (prev.endX > prev.x && gapX > colThreshold) ||
        hasVerticalDividerBetween(prev, cur, bucketY)
      ) {
        const res = tokensToSpans(currentTokens);
        const lastEnd = Math.max(...currentTokens.map((t) => t.endX));
        if (res.text) {
          segments.push({ x: currentTokens[0].x, endX: lastEnd, text: res.text, spans: res.spans });
        }
        currentTokens = [cur];
      } else {
        currentTokens.push(cur);
      }
    }
    const tailRes = tokensToSpans(currentTokens);
    const tailEnd = Math.max(...currentTokens.map((t) => t.endX));
    if (tailRes.text) {
      segments.push({ x: currentTokens[0].x, endX: tailEnd, text: tailRes.text, spans: tailRes.spans });
    }

    if (segments.length > 0) {
      const allRes = tokensToSpans(filtered);
      const boldChars = filtered.filter((t) => t.bold).reduce((s, t) => s + t.str.length, 0);
      const totalChars = Math.max(1, filtered.reduce((s, t) => s + t.str.length, 0));
      lines.push({
        y: bucketY,
        minX: filtered[0].x,
        maxX: Math.max(...filtered.map((t) => t.endX)),
        fontSize: avgSize,
        segments,
        fullText: allRes.text,
        spans: allRes.spans,
        boldRatio: boldChars / totalChars,
      });
    }
    bucket = [];
  };

  for (const tk of tokens) {
    if (Math.abs(tk.y - bucketY) > 4.5) {
      flushBucket();
      bucketY = tk.y;
    }
    bucket.push(tk);
  }
  flushBucket();
  return lines;
}

/**
 * Reconstructs reading-order headings, centered lines, split header rows, rich tables, lists, dividers, images, and paragraphs.
 */
export function buildPdfWordBlocksFromItems(
  items: RawPdfTextItem[],
  styles?: PdfTextStyleMap,
  horizontalRules?: PdfHorizontalRule[],
  extras?: {
    graphics?: PdfOpListGraphics;
    links?: PdfLinkAnnotation[];
    images?: PdfEmbeddedImageBlock[];
  }
): PdfWordBlock[] {
  const graphics = extras?.graphics;
  const mergedRules = horizontalRules ?? graphics?.horizontalRules ?? [];
  const embeddedImages = extras?.images ?? [];

  if ((!Array.isArray(items) || items.length === 0) && embeddedImages.length === 0) {
    return [];
  }

  const tokens: TextToken[] = [];
  for (const item of items || []) {
    const t =
      Array.isArray(item.transform) && item.transform.length >= 6
        ? item.transform
        : [11, 0, 0, 11, 0, 0];
    const size = Math.max(6, Math.min(72, Math.hypot(t[0] || 0, t[1] || 0) || Math.abs(t[3] || 11)));
    const { bold, italic, fontKind, isIconFont } = detectFontStyle(item.fontName, styles);
    const cleaned = cleanPdfGlyphString(item.str ?? '', isIconFont);
    if (!cleaned.trim()) continue;
    const x = t[4] || 0;
    const y = t[5] || 0;
    const width = typeof item.width === 'number' && item.width > 0 ? item.width : 0;

    let color = item.color ? normalizeColorHex(item.color, 'rgb') : undefined;
    if (color && isPureBlackHex(color)) color = undefined;
    if (!color && graphics && graphics.textColors.length > 0) {
      const cleanedTrim = cleaned.trim();
      const matchedColor = graphics.textColors.find((tc) => {
        if (Math.abs(tc.y - y) > 4.5) return false;
        if (Math.abs(tc.x - x) <= 28) return true;
        return cleanedTrim.length >= 2 && (tc.text.includes(cleanedTrim) || cleanedTrim.includes(tc.text));
      });
      if (matchedColor) color = matchedColor.color;
    }

    let linkUrl: string | undefined;
    if (extras?.links && extras.links.length > 0) {
      const tkEndX = width > 0 ? x + width : x + cleaned.length * size * 0.45;
      const tkW = Math.max(1, tkEndX - x);
      const tkTopY = y + size * 0.85;
      const tkBotY = y - size * 0.2;
      let bestOverlap = 0;
      for (const lnk of extras.links) {
        const [rx1, ry1, rx2, ry2] = lnk.rect;
        const ax1 = Math.min(rx1, rx2) - 1.5;
        const ax2 = Math.max(rx1, rx2) + 1.5;
        const ay1 = Math.min(ry1, ry2) - 3;
        const ay2 = Math.max(ry1, ry2) + 3;
        if (tkTopY >= ay1 && tkBotY <= ay2) {
          const overlapX = Math.min(tkEndX, ax2) - Math.max(x, ax1);
          if (overlapX >= Math.min(tkW * 0.45, 8) && overlapX > bestOverlap) {
            bestOverlap = overlapX;
            linkUrl = lnk.url;
          }
        }
      }
    }

    tokens.push({
      x,
      endX: x + width,
      y,
      size,
      str: cleaned,
      bold,
      italic,
      color,
      linkUrl,
      fontKind,
      isIconGlyph: isIconFont,
    });
  }

  if (tokens.length === 0) {
    return [...embeddedImages]
      .sort((a, b) => b.y - a.y)
      .map((img) => ({
        type: 'image' as const,
        dataUrl: img.dataUrl,
        widthPt: Math.round(img.widthPt),
        heightPt: Math.round(img.heightPt),
        align: 'center' as const,
        text: `[Embedded image ${Math.round(img.widthPt)}x${Math.round(img.heightPt)}]`,
      }));
  }

  tokens.sort((a, b) => (Math.abs(b.y - a.y) > 4.5 ? b.y - a.y : a.x - b.x));

  const strikeUsedRules = new Set<PdfHorizontalRule>();
  if (mergedRules.length > 0) {
    const tkLeft = Math.min(...tokens.map((t) => t.x));
    const tkRight = Math.max(...tokens.map((t) => t.endX));
    const tkSpan = Math.max(100, tkRight - tkLeft);
    const inlineRules = mergedRules.filter((r) => r.x2 - r.x1 < tkSpan * 0.78);
    for (const tk of tokens) {
      if (tk.endX <= tk.x) continue;
      const tkW = tk.endX - tk.x;
      const hasUnderline = inlineRules.some(
        (r) =>
          r.y >= tk.y - tk.size * 0.48 &&
          r.y <= tk.y + tk.size * 0.18 &&
          Math.min(tk.endX, r.x2) - Math.max(tk.x, r.x1) >= Math.max(4, tkW * 0.55)
      );
      if (hasUnderline) tk.underline = true;

      const strikeMatch = inlineRules.find(
        (r) =>
          r.y >= tk.y + tk.size * 0.2 &&
          r.y <= tk.y + tk.size * 0.56 &&
          Math.min(tk.endX, r.x2) - Math.max(tk.x, r.x1) >= Math.max(4, tkW * 0.55)
      );
      if (strikeMatch) {
        tk.strike = true;
        strikeUsedRules.add(strikeMatch);
      }
    }
  }

  const rects = graphics?.rects ?? [];
  const usedRects = new Set<PdfVectorRect>();
  const tableYRanges: Array<{ top: number; bottom: number }> = [];

  if (rects.length > 0) {
    const tkLeft = Math.min(...tokens.map((t) => t.x));
    const tkRight = Math.max(...tokens.map((t) => t.endX));
    const tkSpanAll = Math.max(100, tkRight - tkLeft);
    for (const tk of tokens) {
      if (tk.endX <= tk.x) continue;
      const midX = (tk.x + tk.endX) / 2;
      const midY = tk.y + tk.size * 0.35;
      const hiRect = rects.find(
        (rc) =>
          Boolean(rc.fillColor) &&
          !isNearWhiteHex(rc.fillColor) &&
          rc.y2 - rc.y1 <= tk.size * 2.1 &&
          rc.x2 - rc.x1 < tkSpanAll * 0.65 &&
          rc.x1 <= midX &&
          rc.x2 >= midX &&
          rc.y1 <= midY &&
          rc.y2 >= midY
      );
      if (hiRect?.fillColor) {
        tk.highlight = hiRect.fillColor;
        usedRects.add(hiRect);
      }
    }
  }

  const verticalBoundaries: VerticalSplitBoundary[] = [];
  if (graphics) {
    for (const vr of graphics.verticalRules) {
      verticalBoundaries.push({ x: vr.x, y1: vr.y1, y2: vr.y2 });
    }
    for (const rc of graphics.rects) {
      if (rc.y2 - rc.y1 >= 8 && rc.x2 - rc.x1 >= 12) {
        verticalBoundaries.push({ x: rc.x1, y1: rc.y1, y2: rc.y2 });
        verticalBoundaries.push({ x: rc.x2, y1: rc.y1, y2: rc.y2 });
      }
    }
  }

  const rawLines = groupLinesFromTokens(tokens, verticalBoundaries);
  if (rawLines.length === 0) return [];

  const rawPageLeft = Math.min(...rawLines.map((l) => l.minX));
  // Pair vertically centered left-column table labels (e.g. "IVR" centered beside wrapped right-column text)
  // back into 2-column rows before block classification.
  const lines: GroupedLine[] = [];
  for (let li = 0; li < rawLines.length; li++) {
    const cur = rawLines[li];
    const next = li + 1 < rawLines.length ? rawLines[li + 1] : null;
    if (
      cur.segments.length === 1 &&
      next &&
      next.segments.length === 1 &&
      cur.minX > rawPageLeft + 40 &&
      next.maxX + 4 < cur.minX &&
      cur.y - next.y >= 0 &&
      cur.y - next.y <= Math.max(11, cur.fontSize * 1.3)
    ) {
      const mergedSegs = [next.segments[0], cur.segments[0]];
      const mergedSpans = mergeSpans([...next.spans, { text: ' ' }, ...cur.spans]);
      const combinedLine: GroupedLine = {
        y: cur.y,
        minX: next.minX,
        maxX: Math.max(cur.maxX, next.maxX),
        fontSize: cur.fontSize,
        segments: mergedSegs,
        fullText: `${next.fullText} ${cur.fullText}`,
        spans: mergedSpans,
        boldRatio: Math.max(cur.boldRatio, next.boldRatio),
      };
      // Check if an indented continuation line belongs to the right cell right beneath next.
      const after = li + 2 < rawLines.length ? rawLines[li + 2] : null;
      if (
        after &&
        after.segments.length === 1 &&
        after.minX >= cur.minX - 6 &&
        next.y - after.y > 0 &&
        next.y - after.y <= Math.max(12, after.fontSize * 1.5)
      ) {
        const rightSeg = mergedSegs[1];
        rightSeg.text = `${rightSeg.text} ${after.segments[0].text}`;
        rightSeg.spans = mergeSpans([...rightSeg.spans, { text: ' ' }, ...after.segments[0].spans]);
        rightSeg.endX = Math.max(rightSeg.endX, after.segments[0].endX);
        combinedLine.maxX = Math.max(combinedLine.maxX, after.maxX);
        combinedLine.fullText = `${combinedLine.fullText} ${after.fullText}`;
        li += 2;
      } else {
        li += 1;
      }
      lines.push(combinedLine);
      continue;
    }
    lines.push(cur);
  }

  const sortedSizes = [...lines.map((l) => l.fontSize)].sort((a, b) => a - b);
  const medianSize = sortedSizes[Math.floor(sortedSizes.length / 2)] || 11;

  const pageLeft = Math.min(...lines.map((l) => l.minX));
  const pageRight = Math.max(...lines.map((l) => l.maxX));
  const pageSpan = Math.max(100, pageRight - pageLeft);
  const pageCenter = (pageLeft + pageRight) / 2;

  const isLineCentered = (line: GroupedLine): 'left' | 'center' | 'right' => {
    const lineSpan = Math.max(1, line.maxX - line.minX);
    const lineCenter = (line.minX + line.maxX) / 2;
    if (
      lineSpan < pageSpan * 0.85 &&
      line.minX > pageLeft + 18 &&
      Math.abs(lineCenter - pageCenter) < 28
    ) {
      return 'center';
    }
    if (
      lineSpan < pageSpan * 0.52 &&
      line.minX > pageCenter + 12 &&
      line.maxX >= pageRight - 28
    ) {
      return 'right';
    }
    return 'left';
  };

  const didPreviousLineEndEarly = (prevLine: GroupedLine, nextLine: GroupedLine): boolean => {
    const remainingSpace = pageRight - prevLine.maxX;
    if (remainingSpace <= 28) return false;
    const firstWord = nextLine.fullText.split(/\s+/)[0] || '';
    const estFirstWordWidth = firstWord.length * nextLine.fontSize * 0.52;
    return estFirstWordWidth + 14 < remainingSpace;
  };

  const startsWithSectionPrefix = (line: GroupedLine): boolean => {
    if (/^[A-Za-z0-9 &/+().-]{2,48}:\s/.test(line.fullText)) return true;
    if (/^[A-Za-z0-9 &/+().-]{2,48}\s\|\s/.test(line.fullText)) return true;
    return false;
  };

  interface PositionedBlock {
    y: number;
    block: PdfWordBlock;
  }
  const positioned: PositionedBlock[] = [];

  let paraText = '';
  let paraSpans: WordTextSpan[] = [];
  let paraAlign: 'left' | 'center' | 'right' = 'left';
  let baseListMinX: number | null = null;
  let paraYMin = Infinity;
  let paraYMax = -Infinity;
  let paraXMin = Infinity;
  let paraXMax = -Infinity;
  let prevParaLine: GroupedLine | null = null;
  let i = 0;

  const flushPara = () => {
    const trimmed = paraText.trim();
    if (trimmed) {
      let callout: { fillColor?: string; borderColor?: string; borderSize?: number } | undefined;
      if (rects.length > 0 && Number.isFinite(paraYMin)) {
        const midX = (paraXMin + paraXMax) / 2;
        const midY = (paraYMin + paraYMax) / 2;
        const box = rects
          .filter(
            (r) =>
              !usedRects.has(r) &&
              r.x1 <= midX &&
              r.x2 >= midX &&
              r.y1 <= midY &&
              r.y2 >= midY &&
              (r.fillColor || r.strokeColor)
          )
          .sort((a, b) => (a.x2 - a.x1) * (a.y2 - a.y1) - (b.x2 - b.x1) * (b.y2 - b.y1))[0];
        if (box) {
          usedRects.add(box);
          callout = {
            fillColor: box.fillColor,
            borderColor: box.strokeColor,
            borderSize: box.lineWidth,
          };
        }
      }
      positioned.push({
        y: Number.isFinite(paraYMax) ? paraYMax : 0,
        block: {
          type: 'paragraph',
          spans: mergeSpans(paraSpans),
          text: trimmed,
          align: paraAlign,
          ...(callout ? { callout } : {}),
        },
      });
    }
    paraText = '';
    paraSpans = [];
    paraAlign = 'left';
    paraYMin = Infinity;
    paraYMax = -Infinity;
    paraXMin = Infinity;
    paraXMax = -Infinity;
    prevParaLine = null;
  };

  while (i < lines.length) {
    const line = lines[i];

    // Two-column split row where left text sits at left edge and right metadata/date sits flush right.
    if (line.segments.length === 2) {
      const [leftSeg, rightSeg] = line.segments;
      const startsNearLeft = leftSeg.x <= pageLeft + 24;
      const endsNearRight = rightSeg.endX >= pageRight - 28;
      const wideMiddleGap = rightSeg.x - leftSeg.endX > pageSpan * 0.14;
      if (startsNearLeft && endsNearRight && wideMiddleGap) {
        flushPara();
        positioned.push({
          y: line.y,
          block: {
            type: 'split-row',
            left: leftSeg.spans,
            right: rightSeg.spans,
            text: `${leftSeg.text}  ${rightSeg.text}`,
          },
        });
        i++;
        continue;
      }
    }

    // Multi-column aligned table (2+ columns, merged header rows, and full-width subheaders).
    const nextMultiLine = i + 1 < lines.length && lines[i + 1].segments.length >= 2 ? lines[i + 1] : null;
    const isLineShadedCellWrapped = rects.some(
      (rc) =>
        Boolean(rc.fillColor) &&
        rc.y2 - rc.y1 <= 48 &&
        rc.y1 <= line.y + 4 &&
        rc.y2 >= line.y - 4 &&
        line.minX >= rc.x1 - 6 &&
        line.maxX <= rc.x2 + 6
    );
    const nextIsShadedCellWrapped =
      nextMultiLine !== null &&
      rects.some(
        (rc) =>
          Boolean(rc.fillColor) &&
          rc.y2 - rc.y1 <= 48 &&
          rc.y1 <= nextMultiLine.y + 4 &&
          rc.y2 >= nextMultiLine.y - 4
      );
    const matchesNextMultiCols =
      line.segments.length >= 2 &&
      nextMultiLine !== null &&
      (nextMultiLine.segments.filter((ns) =>
        line.segments.some((ls) => Math.abs(ls.x - ns.x) < 28)
      ).length >= 2 ||
        (isLineShadedCellWrapped && nextIsShadedCellWrapped));
    const isMergedTableHeaderStart =
      line.segments.length === 1 &&
      nextMultiLine !== null &&
      line.y - nextMultiLine.y <= Math.max(line.fontSize, nextMultiLine.fontSize) * 3.5 &&
      rects.some(
        (rc) =>
          rc.y2 - rc.y1 <= 48 &&
          rc.x1 <= line.segments[0].x + 6 &&
          rc.x2 >= nextMultiLine.segments[1].x - 4 &&
          rc.y1 <= line.y + 4 &&
          rc.y2 >= line.y - 4
      );

    if (matchesNextMultiCols || isMergedTableHeaderStart) {
      // Seed global column X anchors from the widest multi-segment rows in this band
      // (plus first row columns when dual-line headers omit Col 0) so centered sparse rows
      // like "$20 per test — all test types" never introduce phantom extra columns.
      const colAnchors: number[] = [];
      const addColAnchor = (x: number) => {
        if (!colAnchors.some((cx) => Math.abs(cx - x) < 28)) {
          colAnchors.push(x);
          colAnchors.sort((a, b) => a - b);
        }
      };
      const seedEnd = Math.min(lines.length, i + 8);
      let maxSeedCols = 0;
      for (let s = i; s < seedEnd; s++) {
        if (lines[s].segments.length > maxSeedCols) maxSeedCols = lines[s].segments.length;
      }
      for (let s = i; s < seedEnd; s++) {
        if (lines[s].segments.length === maxSeedCols && maxSeedCols >= 2) {
          lines[s].segments.forEach((seg) => addColAnchor(seg.x));
          break;
        }
      }
      if (colAnchors.length < 2 && nextMultiLine) {
        nextMultiLine.segments.forEach((seg) => addColAnchor(seg.x));
      }

      const isColAligned = (segX: number) =>
        colAnchors.findIndex((cx) => Math.abs(segX - cx) < 30);

      const lineInsideTableRect = (ln: GroupedLine) =>
        rects.some(
          (rc) =>
            rc.y2 - rc.y1 <= 48 &&
            rc.y1 <= ln.y + 4 &&
            rc.y2 >= ln.y - 4 &&
            ln.minX >= rc.x1 - 6 &&
            ln.maxX <= rc.x2 + 6
        );

      const collectedLines: Array<{ ln: GroupedLine; isFullBanner?: boolean }> = [];
      let j = i;
      let prevRowY = line.y;

      while (j < lines.length) {
        const nextLine = lines[j];
        const yGap = j === i ? 0 : prevRowY - nextLine.y;
        const alignsSomeColumn = nextLine.segments.some((s) => isColAligned(s.x) >= 0);

        if (nextLine.segments.length >= 2 && nextLine.segments.length <= colAnchors.length + 1 && alignsSomeColumn) {
          // Only discover new column anchors when a row actually has MORE columns than currently anchored.
          if (nextLine.segments.length > colAnchors.length && colAnchors.length < 8) {
            nextLine.segments.forEach((seg) => addColAnchor(seg.x));
          }
          collectedLines.push({ ln: nextLine });
          prevRowY = nextLine.y;
          j++;
        } else if (
          nextLine.segments.length === 1 &&
          collectedLines.length > 0 &&
          yGap > 0 &&
          yGap < nextLine.fontSize * 1.9 &&
          isColAligned(nextLine.segments[0].x) > 0 &&
          !lineInsideTableRect(nextLine)
        ) {
          // Continuation wrap inside a single cell of the previous row.
          collectedLines.push({ ln: nextLine });
          prevRowY = nextLine.y;
          j++;
        } else if (
          nextLine.segments.length === 1 &&
          (j === i ||
            (yGap <= Math.max(26, nextLine.fontSize * 3.8) &&
              !(nextLine.fontSize >= medianSize * 1.18 && !lineInsideTableRect(nextLine))))
        ) {
          // Full-width table section header or subnote row inside or bridged between matching multi-column rows.
          const hasUpcomingAligned =
            j + 1 < lines.length &&
            lines.slice(j + 1, Math.min(lines.length, j + 4)).some(
              (future) =>
                future.segments.length >= 2 &&
                future.segments.length <= colAnchors.length + 1 &&
                future.segments.filter((s) => isColAligned(s.x) >= 0).length >= 2 &&
                nextLine.y - future.y <= 32
            );
          if (j === i || lineInsideTableRect(nextLine) || hasUpcomingAligned) {
            collectedLines.push({ ln: nextLine, isFullBanner: true });
            prevRowY = nextLine.y;
            j++;
          } else {
            break;
          }
        } else {
          break;
        }
      }

      // Trim trailing standalone 1-segment rows unless clearly inside a table rect.
      while (
        collectedLines.length > 0 &&
        collectedLines[collectedLines.length - 1].isFullBanner &&
        !lineInsideTableRect(collectedLines[collectedLines.length - 1].ln)
      ) {
        collectedLines.pop();
        j--;
      }

      const colCount = colAnchors.length;
      const rowSegments: Array<Array<ColumnSegment | null>> = [];
      const rowYs: number[] = [];

      const findRectForPoint = (x: number, y: number): PdfVectorRect | undefined =>
        rects
          .filter((rc) => rc.x1 <= x + 6 && rc.x2 >= x - 6 && rc.y1 <= y + 4 && rc.y2 >= y - 4)
          .sort((a, b) => (a.x2 - a.x1) * (a.y2 - a.y1) - (b.x2 - b.x1) * (b.y2 - b.y1))[0];

      for (const entry of collectedLines) {
        const nextLine = entry.ln;
        if (
          !entry.isFullBanner &&
          nextLine.segments.length === 1 &&
          rowSegments.length > 0 &&
          isColAligned(nextLine.segments[0].x) > 0
        ) {
          const target = isColAligned(nextLine.segments[0].x);
          const prevRow = rowSegments[rowSegments.length - 1];
          const prevCell = prevRow[target];
          const seg = nextLine.segments[0];
          if (prevCell) {
            prevCell.text = `${prevCell.text} ${seg.text}`;
            prevCell.spans = mergeSpans([...prevCell.spans, { text: ' ' }, ...seg.spans]);
            prevCell.endX = Math.max(prevCell.endX, seg.endX);
          } else {
            prevRow[target] = { ...seg };
          }
          continue;
        }

        const row = new Array<ColumnSegment | null>(colCount).fill(null);
        if (entry.isFullBanner) {
          row[0] = { ...nextLine.segments[0] };
        } else {
          nextLine.segments.forEach((seg, idx) => {
            let target = isColAligned(seg.x);
            if (target < 0) {
              // Map centered values inside multi-column bands to the overlapping column rect or earliest column covered.
              const segMidX = (seg.x + seg.endX) / 2;
              const enclosing = findRectForPoint(segMidX, nextLine.y);
              if (enclosing) {
                const colInRect = colAnchors.findIndex(
                  (cx) => cx >= enclosing.x1 - 12 && cx <= enclosing.x2 + 4
                );
                if (colInRect >= 0) target = colInRect;
              }
              if (target < 0) {
                let bestDist = Infinity;
                colAnchors.forEach((cx, ci) => {
                  const d = Math.abs(cx - seg.x);
                  if (d < bestDist) {
                    bestDist = d;
                    target = ci;
                  }
                });
                if (target < 0) target = Math.min(idx, colCount - 1);
              }
            }
            const existing = row[target];
            if (existing) {
              existing.text = `${existing.text} ${seg.text}`;
              existing.spans = mergeSpans([...existing.spans, { text: ' ' }, ...seg.spans]);
              existing.endX = Math.max(existing.endX, seg.endX);
            } else {
              row[target] = { ...seg };
            }
          });
        }

        // Merge stacked two-line header/cell content inside the exact same shaded PDF cell rectangle
        // (e.g. "Tier 1" + "Standard" inside one #231F20 header box), never across separate table rows.
        const prevIdx = rowSegments.length - 1;
        let mergedIntoPrevHeader = false;
        if (prevIdx === 0 && collectedLines.length >= 2) {
          const prevY = rowYs[prevIdx];
          const verticalDist = prevY - nextLine.y;
          const ruleBetween = mergedRules.some(
            (r) => r.y < prevY - 1 && r.y > nextLine.y + 1 && r.x2 - r.x1 >= 40
          );
          if (verticalDist > 0 && verticalDist <= nextLine.fontSize * 2.0 && !ruleBetween) {
            const prevRects = rowSegments[prevIdx].map((s) =>
              s ? findRectForPoint((s.x + s.endX) / 2, prevY) : undefined
            );
            const curRects = row.map((s) =>
              s ? findRectForPoint((s.x + s.endX) / 2, nextLine.y) : undefined
            );
            const sharesShadedCellBox = row.some((s, c) => {
              if (!s) return false;
              const cr = curRects[c];
              return (
                cr &&
                Boolean(cr.fillColor) &&
                cr.y2 - cr.y1 <= nextLine.fontSize * 3.6 &&
                prevRects.some((pr) => pr && pr === cr)
              );
            });
            if (sharesShadedCellBox) {
              for (let c = 0; c < colCount; c++) {
                const curSeg = row[c];
                const prevSeg = rowSegments[prevIdx][c];
                if (curSeg && prevSeg) {
                  prevSeg.text = `${prevSeg.text}\n${curSeg.text}`;
                  prevSeg.spans = mergeSpans([...prevSeg.spans, { text: '\n' }, ...curSeg.spans]);
                  prevSeg.endX = Math.max(prevSeg.endX, curSeg.endX);
                } else if (curSeg && !prevSeg) {
                  rowSegments[prevIdx][c] = { ...curSeg };
                }
              }
              mergedIntoPrevHeader = true;
            }
          }
        }
        if (!mergedIntoPrevHeader) {
          rowSegments.push(row);
          rowYs.push(nextLine.y);
        }
      }

      if (rowSegments.length >= 2) {
        flushPara();
        tableYRanges.push({ top: rowYs[0] + 10, bottom: rowYs[rowYs.length - 1] - 12 });
        // Re-anchor any centered value cell whose rect or wide span covers earlier empty price columns
        // (e.g. "$80 — flat rate" centered across Tiers 1–3 or "$20 per test — all test types" across Live + IVR).
        for (let r = 0; r < rowSegments.length; r++) {
          const ry = rowYs[r];
          const populatedRightCols: number[] = [];
          for (let c = 1; c < colCount; c++) {
            if (rowSegments[r][c]) populatedRightCols.push(c);
          }
          if (populatedRightCols.length === 1 && rowSegments[r][0] && colCount >= 3) {
            const c = populatedRightCols[0];
            const seg = rowSegments[r][c]!;
            const rect = findRectForPoint((seg.x + seg.endX) / 2, ry);
            const spansMultipleRightCols =
              c > 1 &&
              ((rect && rect.y2 - rect.y1 <= 48 && rect.x1 <= colAnchors[1] + 16) ||
                seg.endX - seg.x > 46 ||
                seg.text.includes('flat rate') ||
                seg.text.includes('per role') ||
                seg.text.includes('all test types'));
            if (spansMultipleRightCols) {
              rowSegments[r][1] = seg;
              if (c !== 1) rowSegments[r][c] = null;
            }
          } else {
            for (let c = 1; c < colCount; c++) {
              const seg = rowSegments[r][c];
              if (!seg) continue;
              const rect = findRectForPoint((seg.x + seg.endX) / 2, ry);
              if (!rect || rect.y2 - rect.y1 > 48) continue;
              let earliestCol = c;
              while (
                earliestCol > 0 &&
                !rowSegments[r][earliestCol - 1] &&
                rect.x1 <= colAnchors[earliestCol - 1] + 10
              ) {
                earliestCol--;
              }
              if (earliestCol < c) {
                rowSegments[r][earliestCol] = seg;
                rowSegments[r][c] = null;
              }
            }
          }
        }

        const tableRows: string[][] = rowSegments.map((row) =>
          row.map((seg) => seg?.text ?? '')
        );

        let hasRichMeta = false;
        const tableCells: PdfTableCell[][] = rowSegments.map((row) =>
          row.map((seg) => ({
            text: seg?.text ?? '',
            spans: seg?.spans,
          }))
        );

        for (let r = 0; r < rowSegments.length; r++) {
          const ry = rowYs[r];
          for (let c = 0; c < colCount; c++) {
            const cell = tableCells[r][c];
            if (cell.mergedContinuation) continue;
            const seg = rowSegments[r][c];
            const cx = seg ? (seg.x + seg.endX) / 2 : colAnchors[c] + 12;
            const cellRect = seg ? findRectForPoint(cx, ry) : findRectForPoint(colAnchors[c] + 12, ry);

            // Determine colspan from wide rect, wide segment coverage, banner row, or single centered right-side label.
            if (seg && c + 1 < colCount) {
              const onlyRightCell =
                c === 1 &&
                Boolean(rowSegments[r][0]) &&
                rowSegments[r].slice(2).every((s) => s === null) &&
                (seg.endX - seg.x > 46 ||
                  seg.x > colAnchors[1] + 16 ||
                  seg.text.includes('flat rate') ||
                  seg.text.includes('per role') ||
                  seg.text.includes('all test types'));
              let spanCols = 1;
              while (c + spanCols < colCount && !rowSegments[r][c + spanCols]) {
                const coveredBySegment = seg.endX >= colAnchors[c + spanCols] - 4;
                const coveredByRect = Boolean(cellRect && cellRect.y2 - cellRect.y1 <= 48 && cellRect.x2 >= colAnchors[c + spanCols] - 4);
                const isBannerRow = c === 0 && rowSegments[r].slice(1).every((s) => s === null);
                if (coveredBySegment || coveredByRect || isBannerRow || onlyRightCell) {
                  tableCells[r][c + spanCols].mergedContinuation = true;
                  spanCols++;
                } else {
                  break;
                }
              }
              if (spanCols > 1) {
                cell.colspan = spanCols;
                if (c > 0 && ((cellRect && seg.x > cellRect.x1 + 12) || onlyRightCell || seg.x > colAnchors[1] + 14)) {
                  cell.align = 'center';
                }
                hasRichMeta = true;
              }
            }

            if (cellRect) {
              usedRects.add(cellRect);
              if (cellRect.fillColor) {
                cell.fillColor = cellRect.fillColor;
                hasRichMeta = true;
              }
              if (cellRect.strokeColor) {
                cell.borderColor = cellRect.strokeColor;
                cell.borderSize = cellRect.lineWidth;
                hasRichMeta = true;
              }
              let spanRows = 1;
              while (
                r + spanRows < rowSegments.length &&
                rowYs[r + spanRows] >= cellRect.y1 - 4 &&
                !rowSegments[r + spanRows][c] &&
                !tableCells[r + spanRows][c].mergedContinuation
              ) {
                tableCells[r + spanRows][c].mergedContinuation = true;
                spanRows++;
              }
              if (spanRows > 1) {
                cell.rowspan = spanRows;
                hasRichMeta = true;
              }
            }
          }
        }

        positioned.push({
          y: rowYs[0],
          block: {
            type: 'table',
            rows: tableRows,
            ...(hasRichMeta ? { cells: tableCells } : {}),
          },
        });
        i = j;
        continue;
      }
    }

    const prevLine = i > 0 ? lines[i - 1] : null;
    const gap = prevLine ? prevLine.y - line.y : 0;
    const align = isLineCentered(line);
    const isLargeH1 = line.fontSize >= medianSize * 1.4 && line.fullText.length <= 100;
    const isLargeH2 =
      !isLargeH1 &&
      !startsWithSectionPrefix(line) &&
      (line.fontSize >= medianSize * 1.18 ||
        (line.boldRatio >= 0.85 &&
          line.fullText.length <= 45 &&
          line.fullText.split(/\s+/).length <= 5 &&
          (!prevLine || gap > line.fontSize * 1.35)));
    const isBullet = BULLET_RE.test(line.fullText);
    const isNumbered = NUMBER_LIST_RE.test(line.fullText);

    if (!isBullet && !isNumbered && baseListMinX !== null && lines[i].minX <= baseListMinX + 4) {
      baseListMinX = null;
    }

    if (isLargeH1 || isLargeH2) {
      flushPara();
      positioned.push({
        y: line.y,
        block: {
          type: 'heading',
          level: isLargeH1 ? 1 : 2,
          spans: line.spans,
          text: line.fullText,
          fontSize: Math.round(line.fontSize * 2) / 2,
          fontFamily: line.spans[0]?.fontFamily,
          align,
        },
      });
    } else if (isBullet || isNumbered) {
      flushPara();
      const bulletSpans: WordTextSpan[] = [...line.spans];
      let bulletText = line.fullText;
      let k = i + 1;
      let prevBulletLine = line;

      while (k < lines.length) {
        const nextLine = lines[k];
        const nextGap = prevBulletLine.y - nextLine.y;
        const nextIsBullet = BULLET_RE.test(nextLine.fullText) || NUMBER_LIST_RE.test(nextLine.fullText);
        const nextIsHeading =
          nextLine.fontSize >= medianSize * 1.18 ||
          (nextLine.boldRatio >= 0.85 && nextLine.fullText.length <= 65 && nextGap > nextLine.fontSize * 1.35);
        const nextIsSplit =
          nextLine.segments.length === 2 &&
          nextLine.segments[0].x <= pageLeft + 24 &&
          nextLine.segments[1].endX >= pageRight - 28 &&
          nextLine.segments[1].x - nextLine.segments[0].endX > pageSpan * 0.14;
        const prevEndedShort = didPreviousLineEndEarly(prevBulletLine, nextLine);
        const outdented = nextLine.minX < line.minX - 4;
        const nextIsPrefixed = startsWithSectionPrefix(nextLine);

        if (
          !nextIsBullet &&
          !nextIsHeading &&
          !nextIsSplit &&
          !prevEndedShort &&
          !outdented &&
          !nextIsPrefixed &&
          nextLine.segments.length === 1 &&
          nextGap > 0 &&
          nextGap <= Math.max(line.fontSize, nextLine.fontSize) * 1.55
        ) {
          bulletText += ` ${nextLine.fullText}`;
          bulletSpans.push(
            { text: ' ', fontSize: nextLine.spans[0]?.fontSize, fontFamily: nextLine.spans[0]?.fontFamily },
            ...nextLine.spans
          );
          prevBulletLine = nextLine;
          k++;
        } else {
          break;
        }
      }

      const listLevel: 0 | 1 =
        baseListMinX !== null && line.minX - baseListMinX >= 12 ? 1 : 0;
      if (baseListMinX === null || line.minX < baseListMinX) {
        baseListMinX = line.minX;
      }

      positioned.push({
        y: line.y,
        block: {
          type: 'list-item',
          bullet: isBullet,
          numbered: isNumbered && !isBullet,
          level: listLevel,
          spans: mergeSpans(bulletSpans),
          text: bulletText,
        },
      });
      i = k;
      continue;
    } else {
      const largeGap = prevLine !== null && gap > Math.max(prevLine.fontSize, line.fontSize) * 1.55;
      const explicitBreak =
        prevParaLine !== null &&
        (align === 'center' ||
          didPreviousLineEndEarly(prevParaLine, line) ||
          startsWithSectionPrefix(line));
      if (largeGap || explicitBreak || (paraText && paraAlign !== align)) flushPara();
      if (paraText) {
        paraText += ` ${line.fullText}`;
        paraSpans.push(
          { text: ' ', fontSize: line.spans[0]?.fontSize, fontFamily: line.spans[0]?.fontFamily },
          ...line.spans
        );
      } else {
        paraText = line.fullText;
        paraSpans = [...line.spans];
        paraAlign = align;
      }
      paraYMin = Math.min(paraYMin, line.y);
      paraYMax = Math.max(paraYMax, line.y);
      paraXMin = Math.min(paraXMin, line.minX);
      paraXMax = Math.max(paraXMax, line.maxX);
      prevParaLine = line;
    }

    i++;
  }
  flushPara();

  const emittedDividerYs: number[] = [];
  for (const r of mergedRules) {
    if (r.x2 - r.x1 >= pageSpan * 0.55) {
      const overlapsTextLine = lines.some((l) => Math.abs(l.y - r.y) < 3);
      const insideTable = tableYRanges.some((tr) => r.y <= tr.top && r.y >= tr.bottom);
      const isUsedRectEdge = Array.from(usedRects).some(
        (rc) =>
          (Math.abs(r.y - rc.y1) < 3 || Math.abs(r.y - rc.y2) < 3) &&
          Math.min(r.x2, rc.x2) - Math.max(r.x1, rc.x1) > 20
      );
      const nearDuplicate = emittedDividerYs.some((ey) => Math.abs(ey - r.y) < 6);
      if (!overlapsTextLine && !insideTable && !isUsedRectEdge && !nearDuplicate && !strikeUsedRules.has(r)) {
        emittedDividerYs.push(r.y);
        positioned.push({
          y: r.y,
          block: {
            type: 'divider',
            orientation: 'horizontal',
            color: r.color,
            thickness: r.thickness,
            text: '',
          },
        });
      }
    }
  }
  if (graphics) {
    for (const vr of graphics.verticalRules) {
      if (vr.y2 - vr.y1 >= 36) {
        const insideUsedRect = Array.from(usedRects).some(
          (rc) => vr.x >= rc.x1 - 3 && vr.x <= rc.x2 + 3 && vr.y1 >= rc.y1 - 3 && vr.y2 <= rc.y2 + 3
        );
        const insideTable = tableYRanges.some(
          (tr) => !(vr.y2 < tr.bottom || vr.y1 > tr.top)
        );
        if (!insideUsedRect && !insideTable) {
          positioned.push({
            y: vr.y2,
            block: {
              type: 'divider',
              orientation: 'vertical',
              color: vr.color,
              thickness: vr.thickness,
              text: '|',
            },
          });
        }
      }
    }
    const arrowGlyphs: Record<PdfVectorArrow['direction'], string> = {
      right: '→',
      left: '←',
      up: '↑',
      down: '↓',
    };
    for (const arr of graphics.arrows) {
      const nearLine = lines.find((l) => Math.abs(l.y - (arr.y1 + arr.y2) / 2) <= 6);
      if (!nearLine) {
        const glyph = arrowGlyphs[arr.direction];
        positioned.push({
          y: (arr.y1 + arr.y2) / 2,
          block: {
            type: 'paragraph',
            spans: [{ text: glyph, color: arr.color, fontSize: medianSize }],
            text: glyph,
            align: 'center',
          },
        });
      }
    }
  }

  for (const img of embeddedImages) {
    positioned.push({
      y: img.y + img.heightPt,
      block: {
        type: 'image',
        dataUrl: img.dataUrl,
        widthPt: Math.round(img.widthPt),
        heightPt: Math.round(img.heightPt),
        align: 'center',
        text: `[Embedded image ${Math.round(img.widthPt)}x${Math.round(img.heightPt)}]`,
      },
    });
  }

  positioned.sort((a, b) => b.y - a.y);
  return positioned.map((p) => p.block);
}

/**
 * Generates a clean .docx Blob from extracted PDF text blocks, split rows, and tables using `docx`.
 */
export async function buildDocxBlobFromPages(
  pages: ExtractedPdfWordPage[],
  options: PdfToWordBuildOptions
): Promise<Blob> {
  const docx = await import('docx');
  const {
    AlignmentType,
    BorderStyle,
    Document,
    ExternalHyperlink,
    HeadingLevel,
    ImageRun,
    LevelFormat,
    Packer,
    PageBreak,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    UnderlineType,
    WidthType,
  } = docx;

  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  const wordFontName = (kind?: WordFontKind) =>
    kind === 'serif' ? 'Times New Roman' : kind === 'mono' ? 'Consolas' : 'Calibri';

  const makeRun = (
    s: WordTextSpan,
    fallbackSizePt = 10,
    forceBold?: boolean,
    onDarkSurface = false
  ) => {
    const cleanColor = s.color ? s.color.replace(/^#/, '') : undefined;
    const safeColor =
      cleanColor && !onDarkSurface && isNearWhiteHex(`#${cleanColor}`) ? '111827' : cleanColor;
    return new TextRun({
      text: s.text.replace(/\u00A0/g, ' '),
      bold: forceBold ?? s.bold,
      italics: s.italic,
      strike: s.strike,
      underline: s.underline
        ? { type: UnderlineType.SINGLE }
        : s.linkUrl
          ? { type: UnderlineType.NONE }
          : undefined,
      color: safeColor ?? (s.linkUrl ? '000000' : undefined),
      shading: s.highlight
        ? { fill: s.highlight.replace(/^#/, ''), type: ShadingType.CLEAR, color: 'auto' }
        : undefined,
      size: Math.round((s.fontSize ?? fallbackSizePt) * 2),
      font: wordFontName(s.fontFamily),
    });
  };

  const makeParagraphChildren = (
    spans: WordTextSpan[],
    fallbackSizePt = 10,
    forceBold?: boolean,
    onDarkSurface = false
  ): Array<InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>> => {
    const out: Array<InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>> = [];
    let activeLink: string | undefined;
    let linkRuns: InstanceType<typeof TextRun>[] = [];

    const flushLink = () => {
      if (activeLink && linkRuns.length > 0) {
        out.push(new ExternalHyperlink({ link: activeLink, children: linkRuns }));
      }
      activeLink = undefined;
      linkRuns = [];
    };

    for (const s of spans) {
      const run = makeRun(s, fallbackSizePt, forceBold, onDarkSurface);
      if (s.linkUrl) {
        if (activeLink && activeLink !== s.linkUrl) flushLink();
        activeLink = s.linkUrl;
        linkRuns.push(run);
      } else {
        flushLink();
        out.push(run);
      }
    }
    flushLink();
    return out;
  };

  const decodeDataUrlBytes = (dataUrl: string): { type: 'png' | 'jpg'; bytes: Uint8Array } | null => {
    const m = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/i);
    if (!m) return null;
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
    return { type: m[1].toLowerCase() === 'png' ? 'png' : 'jpg', bytes };
  };

  const toDocxAlignment = (align?: 'left' | 'center' | 'right') =>
    align === 'center'
      ? AlignmentType.CENTER
      : align === 'right'
        ? AlignmentType.RIGHT
        : AlignmentType.LEFT;

  const isDarkColorHex = (hex?: string): boolean => {
    if (!hex) return false;
    const c = hex.replace(/^#/, '');
    if (c.length !== 6) return false;
    return 0.299 * parseInt(c.slice(0, 2), 16) + 0.587 * parseInt(c.slice(2, 4), 16) + 0.114 * parseInt(c.slice(4, 6), 16) < 145;
  };

  let numberedListInstance = 0;
  let inNumberedSequence = false;

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0 && options.includePageBreaks) {
      inNumberedSequence = false;
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    if (page.blocks.length === 0) {
      inNumberedSequence = false;
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `[Page ${page.pageNum} has no selectable text]`,
              italics: true,
              color: '666666',
              size: 22,
            }),
          ],
          spacing: { after: 140 },
        })
      );
      return;
    }

    for (const block of page.blocks) {
      const isNumberedItem =
        block.type === 'list-item' && (Boolean(block.numbered) || (!block.bullet && NUMBER_LIST_RE.test(block.text)));
      if (!isNumberedItem) {
        inNumberedSequence = false;
      }

      if (block.type === 'heading' && options.detectHeadings) {
        const fallbackSz = block.fontSize ?? (block.level === 1 ? 15 : 11);
        const headingSpans =
          block.spans && block.spans.length > 0
            ? block.spans
            : [{ text: block.text, bold: true, fontSize: fallbackSz, fontFamily: block.fontFamily }];
        children.push(
          new Paragraph({
            heading: block.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
            alignment: toDocxAlignment(block.align),
            children: makeParagraphChildren(
              headingSpans,
              fallbackSz,
              headingSpans.some((s) => s.bold) ? undefined : block.level === 2
            ),
            spacing: { before: 100, after: 40 },
          })
        );
      } else if (block.type === 'heading') {
        const fallbackSz = block.fontSize ?? 10;
        const headingSpans =
          block.spans && block.spans.length > 0
            ? block.spans
            : [{ text: block.text, bold: true, fontSize: fallbackSz, fontFamily: block.fontFamily }];
        children.push(
          new Paragraph({
            alignment: toDocxAlignment(block.align),
            children: makeParagraphChildren(headingSpans, fallbackSz),
            spacing: { after: 60 },
          })
        );
      } else if (block.type === 'split-row') {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: {
              top: noBorder,
              bottom: noBorder,
              left: noBorder,
              right: noBorder,
              insideHorizontal: noBorder,
              insideVertical: noBorder,
            },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: 72, type: WidthType.PERCENTAGE },
                    borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                    children: [
                      new Paragraph({
                        children: makeParagraphChildren(block.left, 10),
                        spacing: { after: 20 },
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 28, type: WidthType.PERCENTAGE },
                    borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        children: makeParagraphChildren(block.right, 10),
                        spacing: { after: 20 },
                      }),
                    ],
                  }),
                ],
              }),
            ],
          })
        );
      } else if (block.type === 'table') {
        const colCount = Math.max(1, ...block.rows.map((r) => r.length));
        const richCells = block.cells;
        const rows = block.rows.map((row, rIdx) => {
          const rowCells: InstanceType<typeof TableCell>[] = [];
          for (let cIdx = 0; cIdx < colCount; cIdx++) {
            const meta = richCells?.[rIdx]?.[cIdx];
            if (meta?.mergedContinuation) continue;
            const cellText = meta?.text ?? row[cIdx] ?? '';
            const spanList = meta?.spans && meta.spans.length > 0 ? meta.spans : null;
            const colSpan = meta?.colspan && meta.colspan > 1 ? meta.colspan : undefined;
            const rowSpan = meta?.rowspan && meta.rowspan > 1 ? meta.rowspan : undefined;
            const borderHex = (meta?.borderColor || 'D0CCC2').replace(/^#/, '');
            const borderSz = Math.max(4, Math.round((meta?.borderSize ?? 0.5) * 8));
            const cellBorder = { style: BorderStyle.SINGLE, size: borderSz, color: borderHex };

            rowCells.push(
              new TableCell({
                width: { size: Math.floor((100 * (colSpan || 1)) / colCount), type: WidthType.PERCENTAGE },
                columnSpan: colSpan,
                rowSpan,
                shading: meta?.fillColor
                  ? { fill: meta.fillColor.replace(/^#/, ''), type: ShadingType.CLEAR, color: 'auto' }
                  : undefined,
                children: [
                  new Paragraph({
                    alignment: meta?.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
                    children: spanList
                      ? makeParagraphChildren(
                          spanList,
                          9,
                          rIdx === 0 ? true : undefined,
                          isDarkColorHex(meta?.fillColor)
                        )
                      : [
                          new TextRun({
                            text: cellText,
                            bold: rIdx === 0,
                            size: 18,
                          }),
                        ],
                    spacing: { after: 30 },
                  }),
                ],
                borders: {
                  top: cellBorder,
                  bottom: cellBorder,
                  left: cellBorder,
                  right: cellBorder,
                },
              })
            );
          }
          return new TableRow({ children: rowCells });
        });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          })
        );
        children.push(new Paragraph({ children: [], spacing: { after: 60 } }));
      } else if (block.type === 'list-item') {
        if (isNumberedItem && !inNumberedSequence) {
          numberedListInstance += 1;
          inNumberedSequence = true;
        }
        const cleanSpans = block.bullet
          ? stripBulletPrefixFromSpans(block.spans)
          : isNumberedItem
            ? stripNumberPrefixFromSpans(block.spans)
            : block.spans;
        const fallbackText = block.bullet
          ? block.text.replace(BULLET_RE, '')
          : isNumberedItem
            ? block.text.replace(NUMBER_LIST_RE, '')
            : block.text;
        const listLevel = block.level ?? 0;
        children.push(
          new Paragraph({
            bullet: block.bullet ? { level: listLevel } : undefined,
            numbering: isNumberedItem
              ? { reference: 'razwebtools-decimal-list', level: listLevel, instance: numberedListInstance }
              : undefined,
            children:
              cleanSpans.length > 0
                ? makeParagraphChildren(cleanSpans, 9.5)
                : [new TextRun({ text: fallbackText, size: 19, font: wordFontName(page.dominantFont) })],
            spacing: { after: 35, line: 235 },
          })
        );
      } else if (block.type === 'divider') {
        const divColor = (block.color || 'A3A3A3').replace(/^#/, '');
        const divSize = Math.max(4, Math.round((block.thickness ?? 0.75) * 8));
        if (block.orientation === 'vertical') {
          children.push(
            new Paragraph({
              border: { left: { style: BorderStyle.SINGLE, size: divSize, color: divColor, space: 6 } },
              children: [new TextRun({ text: ' ', size: 18 })],
              spacing: { after: 45 },
            })
          );
        } else {
          children.push(
            new Paragraph({
              border: { bottom: { style: BorderStyle.SINGLE, size: divSize, color: divColor, space: 2 } },
              children: [],
              spacing: { after: 60 },
            })
          );
        }
      } else if (block.type === 'image') {
        const img = decodeDataUrlBytes(block.dataUrl);
        if (img) {
          const maxW = 460;
          const scale = block.widthPt > maxW ? maxW / block.widthPt : 1;
          children.push(
            new Paragraph({
              alignment: block.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
              children: [
                new ImageRun({
                  type: img.type,
                  data: img.bytes,
                  transformation: {
                    width: Math.max(24, Math.round(block.widthPt * scale)),
                    height: Math.max(24, Math.round(block.heightPt * scale)),
                  },
                }),
              ],
              spacing: { after: 80 },
            })
          );
        }
      } else {
        const calloutBorder = block.callout?.borderColor
          ? {
              style: BorderStyle.SINGLE,
              size: Math.max(4, Math.round((block.callout.borderSize ?? 0.75) * 8)),
              color: block.callout.borderColor.replace(/^#/, ''),
              space: 6,
            }
          : undefined;
        const onDarkCallout = isDarkColorHex(block.callout?.fillColor);
        children.push(
          new Paragraph({
            alignment: toDocxAlignment(block.align),
            shading: block.callout?.fillColor
              ? {
                  fill: block.callout.fillColor.replace(/^#/, ''),
                  type: ShadingType.CLEAR,
                  color: 'auto',
                }
              : undefined,
            border: calloutBorder
              ? { top: calloutBorder, bottom: calloutBorder, left: calloutBorder, right: calloutBorder }
              : undefined,
            children: makeParagraphChildren(block.spans, 9.5, undefined, onDarkCallout),
            spacing: { after: 55, line: 235 },
          })
        );
      }
    }
  });

  if (children.length === 0) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: 'Empty PDF document.', size: 20 })],
      })
    );
  }

  const firstPage = pages[0];
  const widthTwips = Math.round(Math.max(400, Math.min(1200, firstPage?.widthPt || 595)) * 20);
  const heightTwips = Math.round(Math.max(500, Math.min(1600, firstPage?.heightPt || 842)) * 20);

  const doc = new Document({
    creator: 'RazWebTools',
    title: options.title || 'Converted Document',
    numbering: {
      config: [
        {
          reference: 'razwebtools-decimal-list',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1.',
              alignment: AlignmentType.START,
              style: {
                paragraph: {
                  indent: { left: 540, hanging: 240 },
                },
              },
            },
            {
              level: 1,
              format: LevelFormat.LOWER_LETTER,
              text: '%2)',
              alignment: AlignmentType.START,
              style: {
                paragraph: {
                  indent: { left: 900, hanging: 240 },
                },
              },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: widthTwips, height: heightTwips },
            margin: { top: 680, bottom: 680, left: 720, right: 720 },
          },
        },
        children,
      },
    ],
  });

  if (typeof Packer.toBlob === 'function' && typeof Blob !== 'undefined') {
    const blob = await Packer.toBlob(doc);
    return new Blob([await blob.arrayBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }
  const buf = await Packer.toBuffer(doc);
  return new Blob([new Uint8Array(buf)], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
