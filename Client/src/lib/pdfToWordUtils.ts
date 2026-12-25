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
  fontSize?: number;
  fontFamily?: WordFontKind;
}

export interface PdfHorizontalRule {
  x1: number;
  x2: number;
  y: number;
}

export type PdfWordBlock =
  | {
      type: 'heading';
      level: 1 | 2;
      spans?: WordTextSpan[];
      text: string;
      fontSize?: number;
      fontFamily?: WordFontKind;
      align?: 'left' | 'center';
    }
  | { type: 'paragraph'; spans: WordTextSpan[]; text: string; align?: 'left' | 'center' }
  | { type: 'split-row'; left: WordTextSpan[]; right: WordTextSpan[]; text: string }
  | { type: 'list-item'; bullet: boolean; spans: WordTextSpan[]; text: string }
  | { type: 'table'; rows: string[][] };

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
 * Extracts horizontal thin stroke/fill segments (underlines and horizontal rules) in PDF user coordinates
 * from PDF.js `getOperatorList()` output.
 */
export function extractHorizontalRulesFromOpList(
  opList: { fnArray?: number[] | ArrayLike<number>; argsArray?: unknown[] },
  ops: { save: number; restore: number; transform: number; constructPath: number }
): PdfHorizontalRule[] {
  const rules: PdfHorizontalRule[] = [];
  if (!opList?.fnArray || !opList?.argsArray) return rules;

  type Ctm = [number, number, number, number, number, number];
  let ctm: Ctm = [1, 0, 0, 1, 0, 0];
  const stack: Ctm[] = [];

  const applyCtm = (x: number, y: number): [number, number] => [
    ctm[0] * x + ctm[2] * y + ctm[4],
    ctm[1] * x + ctm[3] * y + ctm[5],
  ];

  const fnCount = opList.fnArray.length;
  for (let i = 0; i < fnCount; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === ops.save) {
      stack.push([...ctm]);
    } else if (fn === ops.restore) {
      ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    } else if (fn === ops.transform && Array.isArray(args) && args.length >= 6) {
      const [a1, b1, c1, d1, e1, f1] = ctm;
      const [a2, b2, c2, d2, e2, f2] = args as number[];
      ctm = [
        a1 * a2 + c1 * b2,
        b1 * a2 + d1 * b2,
        a1 * c2 + c1 * d2,
        b1 * c2 + d1 * d2,
        a1 * e2 + c1 * f2 + e1,
        b1 * e2 + d1 * f2 + f1,
      ];
    } else if (fn === ops.constructPath && Array.isArray(args)) {
      const [drawOp, dataArr, minMax] = args as [
        number,
        Array<ArrayLike<number>> | undefined,
        ArrayLike<number> | undefined,
      ];
      // Skip clip-only and endPath operations (25, 26, 27).
      if (drawOp === 25 || drawOp === 26 || drawOp === 27) continue;

      let foundSegment = false;
      const drawData = dataArr?.[0];
      if (drawData && drawData.length > 0) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let hasPts = false;

        const addPt = (px: number, py: number) => {
          const [tx, ty] = applyCtm(px, py);
          if (tx < minX) minX = tx;
          if (tx > maxX) maxX = tx;
          if (ty < minY) minY = ty;
          if (ty > maxY) maxY = ty;
          hasPts = true;
        };
        const flushSubpath = () => {
          if (hasPts && maxY - minY <= 3.5 && maxX - minX >= 8) {
            rules.push({ x1: minX, x2: maxX, y: (minY + maxY) / 2 });
            foundSegment = true;
          }
          minX = Infinity;
          maxX = -Infinity;
          minY = Infinity;
          maxY = -Infinity;
          hasPts = false;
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

      if (!foundSegment && minMax && minMax.length >= 4) {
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
        if (y2 - y1 <= 3.5 && x2 - x1 >= 8) {
          rules.push({ x1, x2, y: (y1 + y2) / 2 });
        }
      }
    }
  }
  return rules;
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
    const piece = `${prefix}${tk.str}`;
    plain += piece;
    rawSpans.push({
      text: piece,
      bold: tk.bold,
      italic: tk.italic,
      underline: tk.underline,
      fontSize: Math.round(tk.size * 2) / 2,
      fontFamily: tk.fontKind,
    });
  }
  return {
    text: plain.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim(),
    spans: mergeSpans(rawSpans),
  };
}

function groupLinesFromTokens(tokens: TextToken[]): GroupedLine[] {
  const lines: GroupedLine[] = [];
  let bucket: TextToken[] = [];
  let bucketY = tokens[0].y;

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
    const colThreshold = Math.max(20, avgSize * 2.0);

    const segments: ColumnSegment[] = [];
    let currentTokens: TextToken[] = [filtered[0]];
    for (let i = 1; i < filtered.length; i++) {
      const prev = filtered[i - 1];
      const cur = filtered[i];
      const gapX = cur.x - prev.endX;
      if (prev.endX > prev.x && gapX > colThreshold) {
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
 * Reconstructs reading-order headings, centered lines, split header rows, tables, lists, and paragraphs.
 */
export function buildPdfWordBlocksFromItems(
  items: RawPdfTextItem[],
  styles?: PdfTextStyleMap,
  horizontalRules?: PdfHorizontalRule[]
): PdfWordBlock[] {
  if (!Array.isArray(items) || items.length === 0) return [];

  const tokens: TextToken[] = [];
  for (const item of items) {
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
    tokens.push({
      x,
      endX: x + width,
      y,
      size,
      str: cleaned,
      bold,
      italic,
      fontKind,
      isIconGlyph: isIconFont,
    });
  }
  if (tokens.length === 0) return [];

  tokens.sort((a, b) => (Math.abs(b.y - a.y) > 4.5 ? b.y - a.y : a.x - b.x));

  if (horizontalRules && horizontalRules.length > 0) {
    const tkLeft = Math.min(...tokens.map((t) => t.x));
    const tkRight = Math.max(...tokens.map((t) => t.endX));
    const tkSpan = Math.max(100, tkRight - tkLeft);
    const inlineRules = horizontalRules.filter((r) => r.x2 - r.x1 < tkSpan * 0.78);
    for (const tk of tokens) {
      if (tk.endX <= tk.x) continue;
      const tkW = tk.endX - tk.x;
      const hasUnderline = inlineRules.some(
        (r) =>
          r.y >= tk.y - tk.size * 0.42 &&
          r.y <= tk.y + tk.size * 0.12 &&
          Math.min(tk.endX, r.x2) - Math.max(tk.x, r.x1) >= Math.min(4, tkW * 0.45)
      );
      if (hasUnderline) tk.underline = true;
    }
  }

  const lines = groupLinesFromTokens(tokens);
  if (lines.length === 0) return [];

  const sortedSizes = [...lines.map((l) => l.fontSize)].sort((a, b) => a - b);
  const medianSize = sortedSizes[Math.floor(sortedSizes.length / 2)] || 11;

  const pageLeft = Math.min(...lines.map((l) => l.minX));
  const pageRight = Math.max(...lines.map((l) => l.maxX));
  const pageSpan = Math.max(100, pageRight - pageLeft);
  const pageCenter = (pageLeft + pageRight) / 2;

  const isLineCentered = (line: GroupedLine): 'left' | 'center' => {
    const lineSpan = Math.max(1, line.maxX - line.minX);
    const lineCenter = (line.minX + line.maxX) / 2;
    if (
      lineSpan < pageSpan * 0.85 &&
      line.minX > pageLeft + 18 &&
      Math.abs(lineCenter - pageCenter) < 28
    ) {
      return 'center';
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

  const blocks: PdfWordBlock[] = [];
  let paraText = '';
  let paraSpans: WordTextSpan[] = [];
  let paraAlign: 'left' | 'center' = 'left';
  let prevParaLine: GroupedLine | null = null;
  let i = 0;

  const flushPara = () => {
    const trimmed = paraText.trim();
    if (trimmed) {
      blocks.push({ type: 'paragraph', spans: mergeSpans(paraSpans), text: trimmed, align: paraAlign });
    }
    paraText = '';
    paraSpans = [];
    paraAlign = 'left';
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
        blocks.push({
          type: 'split-row',
          left: leftSeg.spans,
          right: rightSeg.spans,
          text: `${leftSeg.text}  ${rightSeg.text}`,
        });
        i++;
        continue;
      }
    }

    // Multi-column aligned table (3+ columns or interior tabular grid).
    if (
      line.segments.length >= 2 &&
      i + 1 < lines.length &&
      lines[i + 1].segments.length >= 2
    ) {
      const colAnchors = line.segments.map((s) => s.x);
      const isColAligned = (segX: number) =>
        colAnchors.findIndex((cx) => Math.abs(segX - cx) < 36);

      const tableRows: string[][] = [line.segments.map((s) => s.text)];
      let j = i + 1;
      let prevRowY = line.y;

      while (j < lines.length) {
        const nextLine = lines[j];
        const yGap = prevRowY - nextLine.y;
        const alignsSomeColumn = nextLine.segments.some((s) => isColAligned(s.x) >= 0);

        if (nextLine.segments.length >= 2 && nextLine.segments.length <= colAnchors.length + 1 && alignsSomeColumn) {
          const row = new Array<string>(colAnchors.length).fill('');
          nextLine.segments.forEach((seg, idx) => {
            const colIdx = isColAligned(seg.x);
            const target = colIdx >= 0 ? colIdx : Math.min(idx, colAnchors.length - 1);
            row[target] = row[target] ? `${row[target]} ${seg.text}` : seg.text;
          });
          tableRows.push(row);
          prevRowY = nextLine.y;
          j++;
        } else if (
          nextLine.segments.length === 1 &&
          yGap > 0 &&
          yGap < nextLine.fontSize * 1.9 &&
          isColAligned(nextLine.segments[0].x) > 0
        ) {
          const target = isColAligned(nextLine.segments[0].x);
          const lastRow = tableRows[tableRows.length - 1];
          lastRow[target] = lastRow[target]
            ? `${lastRow[target]} ${nextLine.segments[0].text}`
            : nextLine.segments[0].text;
          prevRowY = nextLine.y;
          j++;
        } else {
          break;
        }
      }

      if (tableRows.length >= 2) {
        flushPara();
        blocks.push({ type: 'table', rows: tableRows });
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

    if (isLargeH1 || isLargeH2) {
      flushPara();
      blocks.push({
        type: 'heading',
        level: isLargeH1 ? 1 : 2,
        spans: line.spans,
        text: line.fullText,
        fontSize: Math.round(line.fontSize * 2) / 2,
        fontFamily: line.spans[0]?.fontFamily,
        align,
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

      blocks.push({
        type: 'list-item',
        bullet: isBullet,
        spans: mergeSpans(bulletSpans),
        text: bulletText,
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
      prevParaLine = line;
    }

    i++;
  }
  flushPara();

  return blocks;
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
    HeadingLevel,
    Packer,
    PageBreak,
    Paragraph,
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

  const makeRun = (s: WordTextSpan, fallbackSizePt = 10, forceBold?: boolean) =>
    new TextRun({
      text: s.text.replace(/\u00A0/g, ' '),
      bold: forceBold ?? s.bold,
      italics: s.italic,
      underline: s.underline ? { type: UnderlineType.SINGLE } : undefined,
      size: Math.round((s.fontSize ?? fallbackSizePt) * 2),
      font: wordFontName(s.fontFamily),
    });

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0 && options.includePageBreaks) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    if (page.blocks.length === 0) {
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
      if (block.type === 'heading' && options.detectHeadings) {
        const fallbackSz = block.fontSize ?? (block.level === 1 ? 15 : 11);
        const headingSpans = block.spans && block.spans.length > 0
          ? block.spans
          : [{ text: block.text, bold: true, fontSize: fallbackSz, fontFamily: block.fontFamily }];
        children.push(
          new Paragraph({
            heading: block.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
            alignment: block.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
            children: headingSpans.map((s) =>
              makeRun(s, fallbackSz, s.bold ?? block.level === 2)
            ),
            spacing: { before: 100, after: 40 },
          })
        );
      } else if (block.type === 'heading') {
        const fallbackSz = block.fontSize ?? 10;
        const headingSpans = block.spans && block.spans.length > 0
          ? block.spans
          : [{ text: block.text, bold: true, fontSize: fallbackSz, fontFamily: block.fontFamily }];
        children.push(
          new Paragraph({
            alignment: block.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
            children: headingSpans.map((s) => makeRun(s, fallbackSz)),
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
                        children: block.left.map((s) => makeRun(s, 10)),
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
                        children: block.right.map((s) => makeRun(s, 10)),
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
        const rows = block.rows.map(
          (row, rIdx) =>
            new TableRow({
              children: Array.from({ length: colCount }, (_, cIdx) => {
                const cellText = row[cIdx] ?? '';
                return new TableCell({
                  width: { size: Math.floor(100 / colCount), type: WidthType.PERCENTAGE },
                  children: [
                    new Paragraph({
                      children: [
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
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'D0CCC2' },
                    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D0CCC2' },
                    left: { style: BorderStyle.SINGLE, size: 4, color: 'D0CCC2' },
                    right: { style: BorderStyle.SINGLE, size: 4, color: 'D0CCC2' },
                  },
                });
              }),
            })
        );
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          })
        );
        children.push(new Paragraph({ children: [], spacing: { after: 60 } }));
      } else if (block.type === 'list-item') {
        const cleanSpans = block.bullet ? stripBulletPrefixFromSpans(block.spans) : block.spans;
        const fallbackText = block.bullet ? block.text.replace(BULLET_RE, '') : block.text;
        children.push(
          new Paragraph({
            bullet: block.bullet ? { level: 0 } : undefined,
            children:
              cleanSpans.length > 0
                ? cleanSpans.map((s) => makeRun(s, 9.5))
                : [new TextRun({ text: fallbackText, size: 19, font: wordFontName(page.dominantFont) })],
            spacing: { after: 35, line: 235 },
          })
        );
      } else {
        children.push(
          new Paragraph({
            alignment: block.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
            children: block.spans.map((s) => makeRun(s, 9.5)),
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
    creator: 'RazTool',
    title: options.title || 'Converted Document',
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
