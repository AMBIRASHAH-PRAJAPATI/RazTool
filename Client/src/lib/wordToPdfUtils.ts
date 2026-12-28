import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

export type WordPdfPaper = 'a4' | 'letter';
export type WordPdfMarginPreset = 'narrow' | 'normal' | 'wide';

export const MAX_WORD_FILE_BYTES = 50 * 1024 * 1024;

export const WORD_PAPER_DIMS: Record<WordPdfPaper, { w: number; h: number; label: string }> = {
  a4: { w: 595.28, h: 841.89, label: 'A4' },
  letter: { w: 612, h: 792, label: 'US Letter' },
};

export const WORD_MARGIN_PT: Record<WordPdfMarginPreset, { pt: number; label: string }> = {
  narrow: { pt: 36, label: 'Narrow (0.5 in)' },
  normal: { pt: 54, label: 'Normal (0.75 in)' },
  wide: { pt: 72, label: 'Wide (1 in)' },
};

export interface WordInlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
}

export interface WordTableCell {
  text: string;
  runs?: WordInlineRun[];
  fillColor?: string;
  borderColor?: string;
  borderWidthPt?: number;
  colspan?: number;
  rowspan?: number;
  mergedContinuation?: boolean;
}

export type WordBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3 | 4;
      text: string;
      runs?: WordInlineRun[];
      align?: 'left' | 'center' | 'right';
    }
  | {
      type: 'paragraph';
      runs: WordInlineRun[];
      blockquote?: boolean;
      align?: 'left' | 'center' | 'right';
    }
  | { type: 'list-item'; marker: string; runs: WordInlineRun[] }
  | { type: 'table'; rows: string[][] ; cells?: WordTableCell[][] }
  | { type: 'image'; dataUrl: string; alt: string; align?: 'left' | 'center' | 'right' }
  | { type: 'rule' };

export interface ParsedWordDocument {
  blocks: WordBlock[];
  warnings: string[];
  wordCount: number;
  imageCount: number;
}

export interface WordToPdfOptions {
  paper: WordPdfPaper;
  margin: WordPdfMarginPreset;
  baseFontSize: number;
  includeImages: boolean;
  customFont?: {
    bytes: Uint8Array;
    fontkit?: Parameters<PDFDocument['registerFontkit']>[0];
  };
}

export async function validateDocxFile(file: File): Promise<string | null> {
  if (!file || file.size === 0) {
    return 'File is empty (0 bytes). Choose a valid .docx document.';
  }
  if (file.size > MAX_WORD_FILE_BYTES) {
    return `File exceeds the 50 MB browser limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.doc')) {
    return 'Legacy .doc binary format is not supported locally. Re-save the document as .docx in Word, Google Docs, or LibreOffice first.';
  }
  const hasDocxExt = lower.endsWith('.docx');
  const isDocxMime =
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (!hasDocxExt && !isDocxMime) {
    return 'Unsupported file type. Select a Microsoft Word (.docx) document.';
  }
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head.length < 4 || head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) {
    return 'File does not look like a valid .docx document (missing ZIP package header).';
  }
  return null;
}

/**
 * Replaces smart quotes, dashes, bullets, and unsupported Unicode glyphs so pdf-lib WinAnsi fonts never throw.
 */
export function normalizeWinAnsiText(raw: string): { text: string; replacedCount: number } {
  const mapped = raw
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u2039\u203A]/g, "'")
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25E6\u25AA]/g, '*')
    .replace(/[\u2192\u21D2]/g, '->')
    .replace(/[\u2190\u21D0]/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2260/g, '!=')
    .replace(/\u2248/g, '~=')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/\r\n?/g, '\n');

  let out = '';
  let replacedCount = 0;
  for (const ch of mapped) {
    const code = ch.charCodeAt(0);
    if (
      code === 0x0a ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff)
    ) {
      out += ch;
    } else if (code >= 0x00 && code < 0x20) {
      // Strip non-printable control chars cleanly.
    } else {
      out += '?';
      replacedCount += 1;
    }
  }
  return { text: out, replacedCount };
}

function parseCssHexColor(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const hex6 = trimmed.match(/^#?([0-9a-f]{6})$/i);
  if (hex6) return `#${hex6[1].toUpperCase()}`;
  const hex3 = trimmed.match(/^#?([0-9a-f]{3})$/i);
  if (hex3) {
    const [r, g, b] = hex3[1].toUpperCase().split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  if (rgbMatch) {
    const hex = [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((v) => Math.max(0, Math.min(255, parseInt(v, 10))).toString(16).padStart(2, '0').toUpperCase())
      .join('');
    return `#${hex}`;
  }
  return undefined;
}

const DOCX_HIGHLIGHT_MAP: Record<string, string> = {
  yellow: '#FEF08A',
  green: '#86EFAC',
  cyan: '#67E8F9',
  magenta: '#F0ABFC',
  blue: '#93C5FD',
  red: '#FCA5A5',
  darkblue: '#1E3A8A',
  darkcyan: '#164E63',
  darkgreen: '#14532D',
  darkmagenta: '#701A75',
  darkred: '#7F1D1D',
  darkyellow: '#713F12',
  darkgray: '#4B5563',
  lightgray: '#E5E7EB',
  black: '#111827',
};

function mapDocxColorToken(val: string | undefined, isHighlight = false): string | undefined {
  if (!val) return undefined;
  const lower = val.trim().toLowerCase();
  if (!lower || lower === 'auto' || lower === 'none' || lower === 'transparent') return undefined;
  if (isHighlight && DOCX_HIGHLIGHT_MAP[lower]) return DOCX_HIGHLIGHT_MAP[lower];
  return parseCssHexColor(lower);
}

interface RunStyleCtx {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
}

function collectRuns(node: Node, ctx: RunStyleCtx = {}): WordInlineRun[] {
  const runs: WordInlineRun[] = [];
  node.childNodes.forEach((child) => {
    if (child.nodeType === 3) {
      const txt = (child.textContent || '').replace(/\s+/g, ' ');
      if (txt) {
        runs.push({
          text: txt,
          bold: ctx.bold,
          italic: ctx.italic,
          underline: ctx.underline,
          strike: ctx.strike,
          color: ctx.color,
          highlight: ctx.highlight,
        });
      }
      return;
    }
    if (child.nodeType !== 1) return;
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'svg') {
      return;
    }
    if (tag === 'br') {
      runs.push({ text: '\n', bold: ctx.bold, italic: ctx.italic });
      return;
    }
    const styleAttr = (el as HTMLElement).getAttribute?.('style') || '';
    const colorMatch = styleAttr.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
    const bgMatch = styleAttr.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);
    const nextCtx: RunStyleCtx = {
      bold: ctx.bold || tag === 'strong' || tag === 'b' || tag === 'th' || /font-weight\s*:\s*(?:bold|[6-9]\d\d)/i.test(styleAttr),
      italic: ctx.italic || tag === 'em' || tag === 'i' || /font-style\s*:\s*italic/i.test(styleAttr),
      underline: ctx.underline || tag === 'u' || /text-decoration[^;]*underline/i.test(styleAttr),
      strike: ctx.strike || tag === 's' || tag === 'del' || /text-decoration[^;]*line-through/i.test(styleAttr),
      color: parseCssHexColor(colorMatch?.[1]) ?? ctx.color,
      highlight:
        tag === 'mark'
          ? parseCssHexColor(bgMatch?.[1]) ?? '#FEF08A'
          : parseCssHexColor(bgMatch?.[1]) ?? ctx.highlight,
    };
    runs.push(...collectRuns(el, nextCtx));
  });
  return mergeAdjacentRuns(runs);
}

function mergeAdjacentRuns(runs: WordInlineRun[]): WordInlineRun[] {
  const merged: WordInlineRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Boolean(prev.bold) === Boolean(run.bold) &&
      Boolean(prev.italic) === Boolean(run.italic) &&
      Boolean(prev.underline) === Boolean(run.underline) &&
      Boolean(prev.strike) === Boolean(run.strike) &&
      prev.color === run.color &&
      prev.highlight === run.highlight
    ) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

function isSafeDataImageUrl(src: string): boolean {
  return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(src.trim());
}

/**
 * Safely parses Mammoth HTML into structured blocks via DOMParser (never injected as raw HTML).
 */
export function parseWordHtmlToBlocks(html: string): WordBlock[] {
  if (typeof DOMParser === 'undefined') {
    const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return plain ? [{ type: 'paragraph', runs: [{ text: plain }] }] : [];
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const blocks: WordBlock[] = [];

  const walkBlockContainer = (container: Element, listDepth = 0) => {
    container.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const txt = (child.textContent || '').trim();
        if (txt) blocks.push({ type: 'paragraph', runs: [{ text: txt }] });
        return;
      }
      if (child.nodeType !== 1) return;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'svg') {
        return;
      }
      if (tag === 'hr') {
        blocks.push({ type: 'rule' });
        return;
      }
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
        const lvl = Math.min(4, parseInt(tag[1], 10)) as 1 | 2 | 3 | 4;
        const styleAttr = (el as HTMLElement).getAttribute?.('style') || '';
        const alignMatch = styleAttr.match(/text-align\s*:\s*(center|right)/i)?.[1]?.toLowerCase() as
          | 'center'
          | 'right'
          | undefined;
        const runs = collectRuns(el);
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ type: 'heading', level: lvl, text, runs, ...(alignMatch ? { align: alignMatch } : {}) });
        return;
      }
      if (tag === 'p' || tag === 'blockquote') {
        const imgs = Array.from(el.querySelectorAll('img'));
        const styleAttr = (el as HTMLElement).getAttribute?.('style') || '';
        const alignMatch = styleAttr.match(/text-align\s*:\s*(center|right)/i)?.[1]?.toLowerCase() as
          | 'center'
          | 'right'
          | undefined;
        const runs = collectRuns(el).map((r) => ({ ...r, text: r.text }));
        const joined = runs.map((r) => r.text).join('').trim();
        if (joined) {
          blocks.push({
            type: 'paragraph',
            runs,
            blockquote: tag === 'blockquote',
            ...(alignMatch ? { align: alignMatch } : {}),
          });
        }
        for (const img of imgs) {
          const src = img.getAttribute('src') || '';
          if (isSafeDataImageUrl(src)) {
            blocks.push({ type: 'image', dataUrl: src.trim(), alt: img.getAttribute('alt') || '' });
          }
        }
        return;
      }
      if (tag === 'ul' || tag === 'ol') {
        let index = 1;
        Array.from(el.children).forEach((li) => {
          const liTag = li.tagName.toLowerCase();
          if (liTag !== 'li') return;
          const marker = tag === 'ol' ? `${index++}.` : '*';
          const indentPrefix = listDepth > 0 ? '  '.repeat(listDepth) : '';
          const directRuns: WordInlineRun[] = [];
          li.childNodes.forEach((n) => {
            if (n.nodeType === 1 && ['ul', 'ol'].includes((n as Element).tagName.toLowerCase())) {
              return;
            }
            if (n.nodeType === 3) {
              const t = (n.textContent || '').replace(/\s+/g, ' ');
              if (t) directRuns.push({ text: t });
            } else if (n.nodeType === 1) {
              directRuns.push(...collectRuns(n));
            }
          });
          const merged = mergeAdjacentRuns(directRuns);
          if (merged.map((r) => r.text).join('').trim()) {
            blocks.push({
              type: 'list-item',
              marker: `${indentPrefix}${marker}`,
              runs: merged,
            });
          }
          Array.from(li.children).forEach((nested) => {
            const nt = nested.tagName.toLowerCase();
            if (nt === 'ul' || nt === 'ol') {
              walkBlockContainer(nested, listDepth + 1);
            }
          });
        });
        return;
      }
      if (tag === 'table') {
        const rows: string[][] = [];
        const richCells: WordTableCell[][] = [];
        const occupied = new Map<string, boolean>();
        const trList = Array.from(el.querySelectorAll('tr'));
        trList.forEach((tr, rIdx) => {
          const rowText: string[] = [];
          const rowCells: WordTableCell[] = [];
          let cIdx = 0;
          const domCells = Array.from(tr.children).filter(
            (c) => c.tagName.toLowerCase() === 'td' || c.tagName.toLowerCase() === 'th'
          );
          for (const domCell of domCells) {
            while (occupied.has(`${rIdx}:${cIdx}`)) {
              rowText.push('');
              rowCells.push({ text: '', mergedContinuation: true });
              cIdx++;
            }
            const colspan = Math.max(1, parseInt(domCell.getAttribute('colspan') || '1', 10) || 1);
            const rowspan = Math.max(1, parseInt(domCell.getAttribute('rowspan') || '1', 10) || 1);
            const runs = collectRuns(domCell);
            const text = runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
            const styleAttr = domCell.getAttribute('style') || '';
            const bgMatch = styleAttr.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);
            const borderMatch = styleAttr.match(/border(?:-color)?\s*:\s*([^;]+)/i);
            const borderHex = borderMatch?.[1]?.match(/#[0-9a-f]{3,6}|rgb\([^)]+\)/i)?.[0];

            for (let dr = 0; dr < rowspan; dr++) {
              for (let dc = 0; dc < colspan; dc++) {
                if (dr !== 0 || dc !== 0) {
                  occupied.set(`${rIdx + dr}:${cIdx + dc}`, true);
                }
              }
            }
            rowText.push(text);
            rowCells.push({
              text,
              runs,
              fillColor: parseCssHexColor(bgMatch?.[1]),
              borderColor: parseCssHexColor(borderHex),
              colspan: colspan > 1 ? colspan : undefined,
              rowspan: rowspan > 1 ? rowspan : undefined,
            });
            for (let dc = 1; dc < colspan; dc++) {
              rowText.push('');
              rowCells.push({ text: '', mergedContinuation: true });
            }
            cIdx += colspan;
          }
          if (rowText.length > 0) {
            rows.push(rowText);
            richCells.push(rowCells);
          }
        });
        if (rows.length > 0) {
          const hasRich = richCells.some((r) =>
            r.some((c) => c.fillColor || c.borderColor || c.colspan || c.rowspan || c.mergedContinuation)
          );
          blocks.push({ type: 'table', rows, ...(hasRich ? { cells: richCells } : {}) });
        }
        return;
      }
      if (tag === 'img') {
        const src = el.getAttribute('src') || '';
        if (isSafeDataImageUrl(src)) {
          blocks.push({ type: 'image', dataUrl: src.trim(), alt: el.getAttribute('alt') || '' });
        }
        return;
      }
      walkBlockContainer(el, listDepth);
    });
  };

  walkBlockContainer(doc.body);
  return blocks;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function readXmlAttr(attrs: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = attrs.match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*"([^"]*)"`, 'i'));
  return m ? decodeXmlEntities(m[1]) : undefined;
}

/**
 * Extracts top-level balanced `<tag ...>...</tag>` elements without DOMParser so OOXML parsing
 * works identically in Browser and Node tests.
 */
function extractXmlElements(xml: string, tagName: string): Array<{ attrs: string; inner: string }> {
  const out: Array<{ attrs: string; inner: string }> = [];
  const openRe = new RegExp(`<${tagName}(?:\\s([^>]*))?(?:\\s*/>|>)`, 'g');
  const tokenRe = new RegExp(`<(\\/)?${tagName}(?:\\s[^>]*)?(\\/)?>`, 'g');

  let match: RegExpExecArray | null;
  while ((match = openRe.exec(xml)) !== null) {
    const startTag = match[0];
    const attrs = match[1] || '';
    if (startTag.endsWith('/>')) {
      out.push({ attrs, inner: '' });
      continue;
    }
    const contentStart = match.index + startTag.length;
    tokenRe.lastIndex = contentStart;
    let depth = 1;
    let tk: RegExpExecArray | null;
    let closeIndex = -1;
    while ((tk = tokenRe.exec(xml)) !== null) {
      if (tk[1]) {
        depth -= 1;
        if (depth === 0) {
          closeIndex = tk.index;
          break;
        }
      } else if (!tk[2]) {
        depth += 1;
      }
    }
    if (closeIndex < 0) break;
    out.push({ attrs, inner: xml.slice(contentStart, closeIndex) });
    openRe.lastIndex = tokenRe.lastIndex;
  }
  return out;
}

interface WordDocxStyleDef {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  color?: string;
  headingLevel?: 1 | 2 | 3 | 4;
}

function parseWordStylesXml(stylesXml: string): Map<string, WordDocxStyleDef> {
  const map = new Map<string, WordDocxStyleDef>();
  for (const styleEl of extractXmlElements(stylesXml, 'w:style')) {
    const styleId = readXmlAttr(styleEl.attrs, 'w:styleId');
    if (!styleId) continue;
    const pPr = extractXmlElements(styleEl.inner, 'w:pPr')[0]?.inner || '';
    const rPr = extractXmlElements(styleEl.inner, 'w:rPr')[0]?.inner || '';
    const outlineMatch = pPr.match(/<w:outlineLvl\b([^>]*)/)?.[1];
    const outlineVal = outlineMatch ? parseInt(readXmlAttr(outlineMatch, 'w:val') || '', 10) : NaN;
    const headingLevel =
      Number.isFinite(outlineVal) && outlineVal >= 0 && outlineVal <= 3
        ? ((outlineVal + 1) as 1 | 2 | 3 | 4)
        : undefined;
    const isFlagOn = (tag: string): boolean => {
      const m = rPr.match(new RegExp(`<${tag}\\b([^>]*)`));
      if (!m) return false;
      const v = readXmlAttr(m[1], 'w:val')?.toLowerCase();
      return v !== '0' && v !== 'false' && v !== 'none';
    };
    const colorAttrs = rPr.match(/<w:color\b([^>]*)/)?.[1] || '';
    map.set(styleId, {
      bold: isFlagOn('w:b') || undefined,
      italic: isFlagOn('w:i') || undefined,
      strike: isFlagOn('w:strike') || isFlagOn('w:dstrike') || undefined,
      color: mapDocxColorToken(readXmlAttr(colorAttrs, 'w:val')),
      headingLevel,
    });
  }
  return map;
}

function parseWordNumberingXml(numberingXml: string): Map<string, boolean> {
  // Maps w:numId -> true if bullet list, false if decimal/numbered list.
  const abstractBulletMap = new Map<string, boolean>();
  for (const abs of extractXmlElements(numberingXml, 'w:abstractNum')) {
    const absId = readXmlAttr(abs.attrs, 'w:abstractNumId');
    if (!absId) continue;
    const lvl0 = extractXmlElements(abs.inner, 'w:lvl')[0]?.inner || abs.inner;
    const numFmt = lvl0.match(/<w:numFmt\b([^>]*)/)?.[1];
    const fmtVal = numFmt ? readXmlAttr(numFmt, 'w:val')?.toLowerCase() : '';
    abstractBulletMap.set(absId, fmtVal === 'bullet');
  }
  const numBulletMap = new Map<string, boolean>();
  for (const numEl of extractXmlElements(numberingXml, 'w:num')) {
    const numId = readXmlAttr(numEl.attrs, 'w:numId');
    const absRef = numEl.inner.match(/<w:abstractNumId\b([^>]*)/)?.[1];
    const absId = absRef ? readXmlAttr(absRef, 'w:val') : undefined;
    if (numId && absId && abstractBulletMap.has(absId)) {
      numBulletMap.set(numId, Boolean(abstractBulletMap.get(absId)));
    }
  }
  return numBulletMap;
}

function parseWordXmlParagraphRuns(
  pXml: string,
  stylesMap: Map<string, WordDocxStyleDef> = new Map()
): {
  runs: WordInlineRun[];
  styleId?: string;
  align?: 'left' | 'center' | 'right';
  isRule: boolean;
  isListItem: boolean;
  numId?: string;
  ilvl: number;
  imageEmbedIds: string[];
} {
  const pPr = extractXmlElements(pXml, 'w:pPr')[0]?.inner || '';
  const styleVal = pPr.match(/<w:pStyle\b([^>]*)/)?.[1];
  const styleId = styleVal ? readXmlAttr(styleVal, 'w:val') : undefined;
  const styleDef = styleId ? stylesMap.get(styleId) : undefined;
  const jcMatch = pPr.match(/<w:jc\b([^>]*)/)?.[1];
  const jcVal = jcMatch ? readXmlAttr(jcMatch, 'w:val')?.toLowerCase() : undefined;
  const align: 'left' | 'center' | 'right' | undefined =
    jcVal === 'center' ? 'center' : jcVal === 'right' || jcVal === 'end' ? 'right' : undefined;

  const numPr = extractXmlElements(pPr, 'w:numPr')[0]?.inner || '';
  const isListItem = Boolean(numPr);
  const numIdAttr = numPr.match(/<w:numId\b([^>]*)/)?.[1];
  const numId = numIdAttr ? readXmlAttr(numIdAttr, 'w:val') : undefined;
  const ilvlAttr = numPr.match(/<w:ilvl\b([^>]*)/)?.[1];
  const ilvl = Math.max(0, Math.min(4, parseInt((ilvlAttr ? readXmlAttr(ilvlAttr, 'w:val') : '0') || '0', 10) || 0));

  const pBdr = extractXmlElements(pPr, 'w:pBdr')[0]?.inner || '';
  const hasBottomRule = /<w:bottom\b/.test(pBdr);

  const imageEmbedIds: string[] = [];
  const imgTagMatches = pXml.matchAll(/<(?:a:blip|v:imagedata)\b([^>]*)/g);
  for (const im of imgTagMatches) {
    const rid = readXmlAttr(im[1] || '', 'r:embed') || readXmlAttr(im[1] || '', 'r:id');
    if (rid) imageEmbedIds.push(rid);
  }

  const runs: WordInlineRun[] = [];
  const runEls = extractXmlElements(pXml, 'w:r');
  for (const rEl of runEls) {
    const rPr = extractXmlElements(rEl.inner, 'w:rPr')[0]?.inner || '';
    const isFlagOn = (tag: string, fallback = false): boolean => {
      const m = rPr.match(new RegExp(`<${tag}\\b([^>]*)`));
      if (!m) return fallback;
      const v = readXmlAttr(m[1], 'w:val')?.toLowerCase();
      return v !== '0' && v !== 'false' && v !== 'none';
    };
    const colorAttrs = rPr.match(/<w:color\b([^>]*)/)?.[1] || '';
    const highlightAttrs = rPr.match(/<w:highlight\b([^>]*)/)?.[1] || '';
    const shdAttrs = rPr.match(/<w:shd\b([^>]*)/)?.[1] || '';
    const bold = isFlagOn('w:b', Boolean(styleDef?.bold));
    const italic = isFlagOn('w:i', Boolean(styleDef?.italic));
    const underline = isFlagOn('w:u');
    const strike = isFlagOn('w:strike') || isFlagOn('w:dstrike', Boolean(styleDef?.strike));
    const color = mapDocxColorToken(readXmlAttr(colorAttrs, 'w:val')) ?? styleDef?.color;
    const highlight =
      mapDocxColorToken(readXmlAttr(highlightAttrs, 'w:val'), true) ??
      mapDocxColorToken(readXmlAttr(shdAttrs, 'w:fill'));

    const textTokens: string[] = [];
    const textRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g;
    let tm: RegExpExecArray | null;
    while ((tm = textRe.exec(rEl.inner)) !== null) {
      if (tm[0].startsWith('<w:br')) textTokens.push('\n');
      else if (tm[0].startsWith('<w:tab')) textTokens.push('  ');
      else textTokens.push(decodeXmlEntities(tm[1] || ''));
    }
    const piece = textTokens.join('');
    if (piece) {
      runs.push({ text: piece, bold, italic, underline, strike, color, highlight });
    }
  }

  const merged = mergeAdjacentRuns(runs);
  const plain = merged.map((r) => r.text).join('').trim();
  return {
    runs: merged,
    styleId,
    align,
    isRule: !plain && hasBottomRule,
    isListItem,
    numId,
    ilvl,
    imageEmbedIds,
  };
}

function parseBorderSpec(xml: string): { color?: string; widthPt?: number } {
  for (const side of ['w:top', 'w:left', 'w:bottom', 'w:right']) {
    const m = xml.match(new RegExp(`<${side}\\b([^>]*)`));
    if (!m) continue;
    const val = readXmlAttr(m[1], 'w:val')?.toLowerCase();
    if (val === 'none' || val === 'nil') continue;
    const color = mapDocxColorToken(readXmlAttr(m[1], 'w:color'));
    const szRaw = Number(readXmlAttr(m[1], 'w:sz'));
    const widthPt = Number.isFinite(szRaw) && szRaw > 0 ? Math.max(0.4, Math.min(6, szRaw / 8)) : undefined;
    if (color || widthPt) return { color, widthPt };
  }
  return {};
}

export function parseWordXmlToBlocks(
  documentXml: string,
  mediaByRelId: Map<string, string> = new Map(),
  stylesMap: Map<string, WordDocxStyleDef> = new Map(),
  numBulletMap: Map<string, boolean> = new Map()
): WordBlock[] {
  const body = extractXmlElements(documentXml, 'w:body')[0]?.inner || documentXml;
  const blocks: WordBlock[] = [];

  // Walk top-level w:p and w:tbl elements in document order.
  const topRe = /<w:(p|tbl)(?:\s[^>]*)?(?:\/>|>)/g;
  const numCounters = new Map<string, number>();
  let cursor = 0;

  while (cursor < body.length) {
    topRe.lastIndex = cursor;
    const m = topRe.exec(body);
    if (!m) break;
    const kind = m[1];
    const startIdx = m.index;
    const tagFull = `w:${kind}`;

    if (m[0].endsWith('/>')) {
      cursor = topRe.lastIndex;
      continue;
    }

    const tokenRe = new RegExp(`<(\\/)?${tagFull}(?:\\s[^>]*)?(\\/)?>`, 'g');
    tokenRe.lastIndex = topRe.lastIndex;
    let depth = 1;
    let tk: RegExpExecArray | null;
    let closeEnd = body.length;
    let innerEnd = body.length;
    while ((tk = tokenRe.exec(body)) !== null) {
      if (tk[1]) {
        depth -= 1;
        if (depth === 0) {
          innerEnd = tk.index;
          closeEnd = tokenRe.lastIndex;
          break;
        }
      } else if (!tk[2]) {
        depth += 1;
      }
    }
    const elementInner = body.slice(topRe.lastIndex, innerEnd);
    cursor = Math.max(startIdx + 1, closeEnd);

    if (kind === 'p') {
      const p = parseWordXmlParagraphRuns(elementInner, stylesMap);
      if (p.isRule) {
        blocks.push({ type: 'rule' });
        numCounters.clear();
        continue;
      }
      const joined = p.runs.map((r) => r.text).join('').trim();
      if (joined) {
        const styleDef = p.styleId ? stylesMap.get(p.styleId) : undefined;
        const headingMatch = p.styleId?.match(/^(?:Heading|Titre|Title)(\d?)$/i);
        const headingLevel =
          styleDef?.headingLevel ??
          (headingMatch
            ? (Math.max(1, Math.min(4, headingMatch[1] ? parseInt(headingMatch[1], 10) : 1)) as 1 | 2 | 3 | 4)
            : undefined);
        if (headingLevel) {
          blocks.push({
            type: 'heading',
            level: headingLevel,
            text: joined,
            runs: p.runs,
            ...(p.align ? { align: p.align } : {}),
          });
          numCounters.clear();
        } else if (p.isListItem) {
          const isBulletList = p.numId ? Boolean(numBulletMap.get(p.numId)) : false;
          const indentPrefix = p.ilvl > 0 ? '  '.repeat(p.ilvl) : '';
          let marker: string;
          if (isBulletList) {
            marker = `${indentPrefix}*`;
          } else {
            const key = `${p.numId || 'default'}:${p.ilvl}`;
            const nextNum = (numCounters.get(key) ?? 0) + 1;
            numCounters.set(key, nextNum);
            marker = `${indentPrefix}${nextNum}.`;
          }
          blocks.push({ type: 'list-item', marker, runs: p.runs });
        } else {
          blocks.push({
            type: 'paragraph',
            runs: p.runs,
            ...(p.align ? { align: p.align } : {}),
          });
          numCounters.clear();
        }
      }
      for (const relId of p.imageEmbedIds) {
        const dataUrl = mediaByRelId.get(relId);
        if (dataUrl && isSafeDataImageUrl(dataUrl)) {
          blocks.push({
            type: 'image',
            dataUrl,
            alt: '',
            ...(p.align ? { align: p.align } : {}),
          });
        }
      }
    } else if (kind === 'tbl') {
      numCounters.clear();
      const tblPr = extractXmlElements(elementInner, 'w:tblPr')[0]?.inner || '';
      const defaultBorder = parseBorderSpec(extractXmlElements(tblPr, 'w:tblBorders')[0]?.inner || '');

      const trEls = extractXmlElements(elementInner, 'w:tr');
      const rows: string[][] = [];
      const cells: WordTableCell[][] = [];
      const vMergeTracker = new Map<number, { rowIdx: number; cell: WordTableCell }>();

      trEls.forEach((trEl, rIdx) => {
        const tcEls = extractXmlElements(trEl.inner, 'w:tc');
        const rowText: string[] = [];
        const rowCells: WordTableCell[] = [];
        let colCursor = 0;

        for (const tcEl of tcEls) {
          const tcPr = extractXmlElements(tcEl.inner, 'w:tcPr')[0]?.inner || '';
          const gridSpanAttrs = tcPr.match(/<w:gridSpan\b([^>]*)/)?.[1] || '';
          const colspan = Math.max(1, parseInt(readXmlAttr(gridSpanAttrs, 'w:val') || '1', 10) || 1);

          const vMergeMatch = tcPr.match(/<w:vMerge\b([^>]*)/);
          const vMergeVal = vMergeMatch ? readXmlAttr(vMergeMatch[1], 'w:val')?.toLowerCase() : undefined;
          const isVMergeContinue = Boolean(vMergeMatch) && vMergeVal !== 'restart';

          const shdAttrs = tcPr.match(/<w:shd\b([^>]*)/)?.[1] || '';
          const fillColor = mapDocxColorToken(readXmlAttr(shdAttrs, 'w:fill'));
          const tcBorder = parseBorderSpec(extractXmlElements(tcPr, 'w:tcBorders')[0]?.inner || '');

          const cellParas = extractXmlElements(tcEl.inner, 'w:p');
          const allRuns: WordInlineRun[] = [];
          cellParas.forEach((cp, cpIdx) => {
            const parsed = parseWordXmlParagraphRuns(cp.inner, stylesMap);
            if (cpIdx > 0 && parsed.runs.length > 0 && allRuns.length > 0) {
              allRuns.push({ text: '\n' });
            }
            allRuns.push(...parsed.runs);
          });
          const mergedRuns = mergeAdjacentRuns(allRuns);
          const cellText = mergedRuns.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();

          if (isVMergeContinue && vMergeTracker.has(colCursor)) {
            const origin = vMergeTracker.get(colCursor)!;
            origin.cell.rowspan = (origin.cell.rowspan ?? 1) + 1;
            for (let dc = 0; dc < colspan; dc++) {
              rowText.push('');
              rowCells.push({ text: '', mergedContinuation: true });
            }
          } else {
            const cellObj: WordTableCell = {
              text: cellText,
              runs: mergedRuns.length > 0 ? mergedRuns : undefined,
              fillColor,
              borderColor: tcBorder.color ?? defaultBorder.color,
              borderWidthPt: tcBorder.widthPt ?? defaultBorder.widthPt,
              colspan: colspan > 1 ? colspan : undefined,
            };
            if (vMergeVal === 'restart') {
              cellObj.rowspan = 1;
              vMergeTracker.set(colCursor, { rowIdx: rIdx, cell: cellObj });
            } else {
              vMergeTracker.delete(colCursor);
            }
            rowText.push(cellText);
            rowCells.push(cellObj);
            for (let dc = 1; dc < colspan; dc++) {
              rowText.push('');
              rowCells.push({ text: '', mergedContinuation: true });
            }
          }
          colCursor += colspan;
        }
        if (rowText.length > 0) {
          rows.push(rowText);
          cells.push(rowCells);
        }
      });

      if (rows.length > 0) {
        blocks.push({ type: 'table', rows, cells });
      }
    }
  }

  return blocks;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join(''));
}

export async function parseDocxFile(file: File): Promise<ParsedWordDocument> {
  const arrayBuffer = await file.arrayBuffer();
  const mammothMod = (await import('mammoth')) as {
    convertToHtml?: (input: { arrayBuffer?: ArrayBuffer; buffer?: Uint8Array }) => Promise<{ value: string; messages: Array<{ type: string; message: string }> }>;
    default?: {
      convertToHtml: (input: { arrayBuffer?: ArrayBuffer; buffer?: Uint8Array }) => Promise<{ value: string; messages: Array<{ type: string; message: string }> }>;
    };
  };
  const convertToHtml = mammothMod.convertToHtml ?? mammothMod.default?.convertToHtml;

  let res: { value: string; messages: Array<{ type: string; message: string }> } = {
    value: '',
    messages: [],
  };
  if (convertToHtml) {
    try {
      const maybeNodeBuf = (globalThis as { Buffer?: { from: (ab: ArrayBuffer) => Uint8Array } }).Buffer;
      const mammothInput =
        typeof window === 'undefined' && maybeNodeBuf
          ? { buffer: maybeNodeBuf.from(arrayBuffer) }
          : { arrayBuffer };
      res = await convertToHtml(mammothInput);
    } catch {
      // Fallback to direct OOXML extraction below if mammoth cannot unpack in the current runtime.
    }
  } else {
    throw new Error('Could not initialize the local Word document reader.');
  }
  const htmlBlocks = res.value ? parseWordHtmlToBlocks(res.value) : [];

  // Inspect OOXML directly for text colors, highlights, underlines, table cell shading/borders & merged cells.
  let xmlBlocks: WordBlock[] = [];
  try {
    const jszipMod = (await import('jszip')) as {
      default?: { loadAsync: (data: ArrayBuffer) => Promise<{ file: (path: string) => { async: (type: 'string' | 'uint8array') => Promise<unknown> } | null }> };
      loadAsync?: (data: ArrayBuffer) => Promise<{ file: (path: string) => { async: (type: 'string' | 'uint8array') => Promise<unknown> } | null }>;
    };
    const loadAsync = jszipMod.default?.loadAsync ?? jszipMod.loadAsync;
    if (loadAsync) {
      const zip = await loadAsync(arrayBuffer);
      const docXmlFile = zip.file('word/document.xml');
      if (docXmlFile) {
        const [docXml, stylesXml, numberingXml] = await Promise.all([
          docXmlFile.async('string') as Promise<string>,
          zip.file('word/styles.xml')?.async('string') as Promise<string> | undefined,
          zip.file('word/numbering.xml')?.async('string') as Promise<string> | undefined,
        ]);
        const stylesMap = stylesXml ? parseWordStylesXml(stylesXml) : new Map<string, WordDocxStyleDef>();
        const numBulletMap = numberingXml ? parseWordNumberingXml(numberingXml) : new Map<string, boolean>();
        const mediaMap = new Map<string, string>();
        const relsFile = zip.file('word/_rels/document.xml.rels');
        if (relsFile) {
          const relsXml = (await relsFile.async('string')) as string;
          for (const relMatch of relsXml.matchAll(/<Relationship\b([^>]*)/g)) {
            const attrs = relMatch[1] || '';
            const id = readXmlAttr(attrs, 'Id');
            const target = readXmlAttr(attrs, 'Target');
            if (!id || !target) continue;
            const mediaPath = target.startsWith('word/') ? target : `word/${target.replace(/^\/+/, '')}`;
            const mediaFile = zip.file(mediaPath);
            if (mediaFile) {
              const ext = mediaPath.split('.').pop()?.toLowerCase();
              const mime =
                ext === 'png'
                  ? 'image/png'
                  : ext === 'jpg' || ext === 'jpeg'
                    ? 'image/jpeg'
                    : ext === 'webp'
                      ? 'image/webp'
                      : ext === 'gif'
                        ? 'image/gif'
                        : null;
              if (mime) {
                const bytes = (await mediaFile.async('uint8array')) as Uint8Array;
                mediaMap.set(id, `data:${mime};base64,${uint8ToBase64(bytes)}`);
              }
            }
          }
        }
        xmlBlocks = parseWordXmlToBlocks(docXml, mediaMap, stylesMap, numBulletMap);
      }
    }
  } catch {
    // Graceful fallback to HTML parse alone if zip/XML is malformed.
  }

  let blocks: WordBlock[];
  if (typeof DOMParser === 'undefined' || htmlBlocks.length === 0) {
    blocks = xmlBlocks.length > 0 ? xmlBlocks : htmlBlocks;
  } else if (xmlBlocks.length > 0) {
    // Enrich Mammoth blocks with XML run colors/highlights/underlines/strike/align and rich table cell metadata.
    const xmlTextBlocks = xmlBlocks.filter((b) => b.type === 'heading' || b.type === 'paragraph' || b.type === 'list-item');
    const xmlTables = xmlBlocks.filter((b): b is Extract<WordBlock, { type: 'table' }> => b.type === 'table');
    let xmlTextCursor = 0;
    let xmlTableCursor = 0;
    const normalizeCmp = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

    blocks = htmlBlocks.map((hb) => {
      if (hb.type === 'table') {
        const xmlTbl = xmlTables[xmlTableCursor];
        if (xmlTbl) {
          xmlTableCursor += 1;
          return { ...hb, rows: xmlTbl.rows.length > 0 ? xmlTbl.rows : hb.rows, cells: xmlTbl.cells };
        }
        return hb;
      }
      if (hb.type === 'heading' || hb.type === 'paragraph' || hb.type === 'list-item') {
        const hbPlain = normalizeCmp(
          hb.type === 'heading' ? hb.text : hb.runs.map((r) => r.text).join('')
        );
        const matchLimit = Math.min(xmlTextBlocks.length, xmlTextCursor + 6);
        let matchedIdx = -1;
        for (let scan = xmlTextCursor; scan < matchLimit; scan++) {
          const xb = xmlTextBlocks[scan];
          const xbRuns = xb.type === 'heading' ? xb.runs || [{ text: xb.text, bold: true }] : xb.type === 'paragraph' || xb.type === 'list-item' ? xb.runs : [];
          const xbPlain = normalizeCmp(xbRuns.map((r) => r.text).join(''));
          if (xbPlain && xbPlain === hbPlain) {
            matchedIdx = scan;
            break;
          }
        }
        if (matchedIdx < 0 && hbPlain.length >= 6) {
          for (let scan = xmlTextCursor; scan < matchLimit; scan++) {
            const xb = xmlTextBlocks[scan];
            const xbRuns = xb.type === 'heading' ? xb.runs || [{ text: xb.text, bold: true }] : xb.type === 'paragraph' || xb.type === 'list-item' ? xb.runs : [];
            const xbPlain = normalizeCmp(xbRuns.map((r) => r.text).join(''));
            if (xbPlain.length >= 6 && (xbPlain.includes(hbPlain) || hbPlain.includes(xbPlain))) {
              matchedIdx = scan;
              break;
            }
          }
        }
        if (matchedIdx >= 0) {
          const xb = xmlTextBlocks[matchedIdx];
          const xbRuns = xb.type === 'heading' ? xb.runs || [{ text: xb.text, bold: true }] : xb.type === 'paragraph' || xb.type === 'list-item' ? xb.runs : [];
          xmlTextCursor = matchedIdx + 1;
          if (hb.type === 'heading') {
            return { ...hb, runs: xbRuns, ...(xb.type !== 'list-item' && xb.align ? { align: xb.align } : {}) };
          }
          if (hb.type === 'paragraph') {
            return { ...hb, runs: xbRuns, ...(xb.type !== 'list-item' && xb.align ? { align: xb.align } : {}) };
          }
          return { ...hb, runs: xbRuns };
        }
      }
      return hb;
    });
  } else {
    blocks = htmlBlocks;
  }

  let words = 0;
  let imageCount = 0;

  for (const b of blocks) {
    if (b.type === 'heading') {
      words += b.text.split(/\s+/).filter(Boolean).length;
    } else if (b.type === 'paragraph' || b.type === 'list-item') {
      const txt = b.runs.map((r) => r.text).join(' ');
      words += txt.split(/\s+/).filter(Boolean).length;
    } else if (b.type === 'table') {
      for (const row of b.rows) {
        for (const cell of row) words += cell.split(/\s+/).filter(Boolean).length;
      }
    } else if (b.type === 'image') {
      imageCount += 1;
    }
  }

  const warnings = (res.messages || [])
    .filter((m) => m.type === 'warning' && m.message)
    .slice(0, 6)
    .map((m) => m.message);

  return { blocks, warnings, wordCount: words, imageCount };
}

function hexToPdfRgb(hex: string | undefined, fallback: ReturnType<typeof rgb>): ReturnType<typeof rgb> {
  if (!hex) return fallback;
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) return fallback;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if ([r, g, b].some((v) => !Number.isFinite(v))) return fallback;
  return rgb(r, g, b);
}

interface PdfFontBundle {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  symbol: PDFFont;
  zapf: PDFFont;
  custom?: PDFFont;
}

interface PdfFontSegment {
  text: string;
  font: PDFFont;
  substitutedCount: number;
}

function preNormalizeTypography(raw: string): string {
  return raw
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u2039\u203A]/g, "'")
    .replace(/\u2026/g, '...')
    .replace(/\u2212/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/\r\n?/g, '\n');
}

function canEncodeGlyph(font: PDFFont, ch: string): boolean {
  try {
    font.encodeText(ch);
    return true;
  } catch {
    return false;
  }
}

function segmentTextForPdfFonts(
  raw: string,
  bold: boolean,
  italic: boolean,
  fonts: PdfFontBundle
): PdfFontSegment[] {
  const baseFont =
    fonts.custom ??
    (bold && italic
      ? fonts.boldItalic
      : bold
        ? fonts.bold
        : italic
          ? fonts.italic
          : fonts.regular);

  const normalized = preNormalizeTypography(raw);
  const segments: PdfFontSegment[] = [];

  const pushSeg = (ch: string, font: PDFFont, sub = 0) => {
    const prev = segments[segments.length - 1];
    if (prev && prev.font === font) {
      prev.text += ch;
      prev.substitutedCount += sub;
    } else {
      segments.push({ text: ch, font, substitutedCount: sub });
    }
  };

  for (const ch of normalized) {
    const code = ch.charCodeAt(0);
    if (code >= 0x00 && code < 0x20 && code !== 0x0a) continue;

    if (fonts.custom && canEncodeGlyph(fonts.custom, ch)) {
      pushSeg(ch, fonts.custom);
      continue;
    }
    // Prefer Symbol for native arrows and math relations, ZapfDingbats for check/star marks.
    if (/[\u2190\u2192\u2194\u21D0\u21D2\u2260\u2248\u2264\u2265]/.test(ch) && canEncodeGlyph(fonts.symbol, ch)) {
      pushSeg(ch, fonts.symbol);
      continue;
    }
    if (/[\u2713\u2714\u2605]/.test(ch) && canEncodeGlyph(fonts.zapf, ch)) {
      pushSeg(ch, fonts.zapf);
      continue;
    }
    if (
      ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) &&
      canEncodeGlyph(baseFont, ch)
    ) {
      pushSeg(ch, baseFont);
      continue;
    }
    if (canEncodeGlyph(fonts.symbol, ch)) {
      pushSeg(ch, fonts.symbol);
      continue;
    }
    if (canEncodeGlyph(fonts.zapf, ch)) {
      pushSeg(ch, fonts.zapf);
      continue;
    }
    pushSeg('?', baseFont, 1);
  }

  return segments;
}

interface StyledFragment {
  segments: PdfFontSegment[];
  width: number;
  underline?: boolean;
  strike?: boolean;
  colorRgb: ReturnType<typeof rgb>;
  highlightRgb?: ReturnType<typeof rgb>;
  isSpace: boolean;
}

function measureSegmentsWidth(segments: PdfFontSegment[], size: number): number {
  let w = 0;
  for (const seg of segments) {
    w += seg.font.widthOfTextAtSize(seg.text, size);
  }
  return w;
}

function wrapStyledRunsToLines(
  runs: WordInlineRun[],
  defaults: { bold?: boolean; italic?: boolean; defaultColorRgb: ReturnType<typeof rgb> },
  fontSize: number,
  maxWidth: number,
  fonts: PdfFontBundle
): { lines: StyledFragment[][]; substitutedCount: number } {
  let substitutedCount = 0;

  // Expand newline splits into logical lines.
  const logicalLines: WordInlineRun[][] = [[]];
  for (const run of runs) {
    const parts = preNormalizeTypography(run.text).split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) logicalLines.push([]);
      if (part) {
        logicalLines[logicalLines.length - 1].push({ ...run, text: part });
      }
    });
  }

  const outLines: StyledFragment[][] = [];

  for (const lineRuns of logicalLines) {
    const tokens: StyledFragment[] = [];
    for (const run of lineRuns) {
      const chunks = run.text.match(/(\S+|\s+)/g) || [];
      const isBold = run.bold ?? defaults.bold ?? false;
      const isItalic = run.italic ?? defaults.italic ?? false;
      const colorRgb = hexToPdfRgb(run.color, defaults.defaultColorRgb);
      const highlightRgb = run.highlight ? hexToPdfRgb(run.highlight, defaults.defaultColorRgb) : undefined;

      for (const chunk of chunks) {
        const isSpace = /^\s+$/.test(chunk);
        const segs = segmentTextForPdfFonts(chunk, isBold, isItalic, fonts);
        for (const sg of segs) substitutedCount += sg.substitutedCount;
        const width = measureSegmentsWidth(segs, fontSize);
        tokens.push({
          segments: segs,
          width,
          underline: run.underline,
          strike: run.strike,
          colorRgb,
          highlightRgb,
          isSpace,
        });
      }
    }

    if (tokens.length === 0) {
      outLines.push([]);
      continue;
    }

    let current: StyledFragment[] = [];
    let currentWidth = 0;

    for (const tok of tokens) {
      if (current.length === 0 && tok.isSpace) continue;

      if (currentWidth + tok.width <= maxWidth) {
        current.push(tok);
        currentWidth += tok.width;
      } else if (tok.width <= maxWidth) {
        while (current.length > 0 && current[current.length - 1].isSpace) {
          currentWidth -= current.pop()!.width;
        }
        if (current.length > 0) outLines.push(current);
        current = tok.isSpace ? [] : [tok];
        currentWidth = tok.isSpace ? 0 : tok.width;
      } else {
        // Split extra-long tokens character by character.
        const rawChars = tok.segments.map((s) => s.text).join('');
        let subBuf = '';
        const baseFont = tok.segments[0]?.font ?? fonts.regular;
        const flushSub = () => {
          if (!subBuf) return;
          const segs = [{ text: subBuf, font: baseFont, substitutedCount: 0 }];
          const w = measureSegmentsWidth(segs, fontSize);
          if (currentWidth + w > maxWidth && current.length > 0) {
            outLines.push(current);
            current = [];
            currentWidth = 0;
          }
          current.push({ ...tok, segments: segs, width: w });
          currentWidth += w;
          subBuf = '';
        };
        for (const ch of rawChars) {
          const candW = baseFont.widthOfTextAtSize(subBuf + ch, fontSize);
          if (currentWidth + candW > maxWidth && (subBuf || current.length > 0)) {
            if (!subBuf) {
              outLines.push(current);
              current = [];
              currentWidth = 0;
            } else {
              flushSub();
              outLines.push(current);
              current = [];
              currentWidth = 0;
            }
          }
          subBuf += ch;
        }
        flushSub();
      }
    }
    while (current.length > 0 && current[current.length - 1].isSpace) {
      current.pop();
    }
    if (current.length > 0 || outLines.length === 0) {
      outLines.push(current);
    }
  }

  return { lines: outLines.length > 0 ? outLines : [[]], substitutedCount };
}

function drawStyledFragmentLine(
  page: PDFPage,
  line: StyledFragment[],
  startX: number,
  baselineY: number,
  fontSize: number
) {
  let cursorX = startX;
  for (const frag of line) {
    if (frag.width <= 0) continue;
    if (frag.highlightRgb) {
      page.drawRectangle({
        x: cursorX - 0.5,
        y: baselineY - fontSize * 0.22,
        width: frag.width + 1,
        height: fontSize * 1.15,
        color: frag.highlightRgb,
      });
    }
    let segX = cursorX;
    for (const seg of frag.segments) {
      if (seg.text) {
        page.drawText(seg.text, {
          x: segX,
          y: baselineY,
          size: fontSize,
          font: seg.font,
          color: frag.colorRgb,
        });
        segX += seg.font.widthOfTextAtSize(seg.text, fontSize);
      }
    }
    if (frag.underline && !frag.isSpace) {
      page.drawLine({
        start: { x: cursorX, y: baselineY - Math.max(1.2, fontSize * 0.12) },
        end: { x: cursorX + frag.width, y: baselineY - Math.max(1.2, fontSize * 0.12) },
        thickness: Math.max(0.6, fontSize * 0.065),
        color: frag.colorRgb,
      });
    }
    if (frag.strike && !frag.isSpace) {
      page.drawLine({
        start: { x: cursorX, y: baselineY + fontSize * 0.28 },
        end: { x: cursorX + frag.width, y: baselineY + fontSize * 0.28 },
        thickness: Math.max(0.6, fontSize * 0.065),
        color: frag.colorRgb,
      });
    }
    cursorX += frag.width;
  }
}

function dataUrlToUint8Array(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}

async function normalizeImageForPdf(dataUrl: string): Promise<{ kind: 'png' | 'jpg'; bytes: Uint8Array } | null> {
  const decoded = dataUrlToUint8Array(dataUrl);
  if (!decoded) return null;
  if (decoded.mime === 'image/png') return { kind: 'png', bytes: decoded.bytes };
  if (decoded.mime === 'image/jpeg' || decoded.mime === 'image/jpg') {
    return { kind: 'jpg', bytes: decoded.bytes };
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  // Convert WebP or GIF data URLs to PNG via offscreen canvas in browser.
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = dataUrl;
  });
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return { kind: 'png', bytes: new Uint8Array(await blob.arrayBuffer()) };
}

export async function renderWordBlocksToPdf(
  blocks: WordBlock[],
  options: WordToPdfOptions,
  onProgress?: (pct: number) => void
): Promise<{ bytes: Uint8Array; pageCount: number; substitutedChars: number }> {
  const doc = await PDFDocument.create();
  let customFont: PDFFont | undefined;
  if (options.customFont?.bytes && options.customFont.fontkit) {
    doc.registerFontkit(options.customFont.fontkit);
    customFont = await doc.embedFont(options.customFont.bytes, { subset: true });
  }
  const fonts: PdfFontBundle = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    symbol: await doc.embedFont(StandardFonts.Symbol),
    zapf: await doc.embedFont(StandardFonts.ZapfDingbats),
    custom: customFont,
  };

  const dims = WORD_PAPER_DIMS[options.paper];
  const marginPt = WORD_MARGIN_PT[options.margin].pt;
  const contentWidth = dims.w - marginPt * 2;
  const baseSize = Math.max(6, Math.min(36, Math.round(options.baseFontSize) || 11));
  const inkDark = rgb(0.11, 0.11, 0.1);
  const inkMuted = rgb(0.35, 0.35, 0.32);
  const borderGray = rgb(0.82, 0.8, 0.76);
  const headerBg = rgb(0.95, 0.94, 0.92);

  let page: PDFPage = doc.addPage([dims.w, dims.h]);
  let cursorY = dims.h - marginPt;
  let substitutedChars = 0;

  const ensureSpace = (neededPt: number) => {
    if (cursorY - neededPt < marginPt) {
      page = doc.addPage([dims.w, dims.h]);
      cursorY = dims.h - marginPt;
    }
  };

  if (blocks.length === 0) {
    ensureSpace(24);
    page.drawText('No extractable text or images were found in this Word document.', {
      x: marginPt,
      y: cursorY - baseSize,
      size: baseSize,
      font: fonts.italic,
      color: inkMuted,
    });
  }

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    onProgress?.(Math.min(95, Math.round(((i + 1) / Math.max(1, blocks.length)) * 90)));

    if (block.type === 'rule') {
      ensureSpace(16);
      cursorY -= 6;
      page.drawLine({
        start: { x: marginPt, y: cursorY },
        end: { x: dims.w - marginPt, y: cursorY },
        thickness: 0.75,
        color: borderGray,
      });
      cursorY -= 10;
      continue;
    }

    if (block.type === 'heading') {
      const size =
        block.level === 1
          ? baseSize + 9
          : block.level === 2
            ? baseSize + 5
            : block.level === 3
              ? baseSize + 2.5
              : baseSize + 1;
      const lineHeight = size * 1.3;
      const runs =
        block.runs && block.runs.length > 0
          ? block.runs
          : [{ text: block.text, bold: true }];
      const wrapped = wrapStyledRunsToLines(
        runs,
        { bold: true, defaultColorRgb: inkDark },
        size,
        contentWidth,
        fonts
      );
      substitutedChars += wrapped.substitutedCount;
      cursorY -= block.level === 1 ? 8 : 6;
      for (const line of wrapped.lines) {
        ensureSpace(lineHeight);
        const lineW = line.reduce((s, f) => s + f.width, 0);
        const lineX =
          block.align === 'center'
            ? marginPt + Math.max(0, (contentWidth - lineW) / 2)
            : block.align === 'right'
              ? marginPt + Math.max(0, contentWidth - lineW)
              : marginPt;
        drawStyledFragmentLine(page, line, lineX, cursorY - size, size);
        cursorY -= lineHeight;
      }
      cursorY -= 6;
      continue;
    }

    if (block.type === 'paragraph' || block.type === 'list-item') {
      const lineHeight = baseSize * 1.45;
      const isList = block.type === 'list-item';
      const indentX = isList ? 18 : block.blockquote ? 16 : 0;
      const defaultColorRgb =
        block.type === 'paragraph' && block.blockquote ? inkMuted : inkDark;
      const availWidth = Math.max(80, contentWidth - indentX);
      const wrapped = wrapStyledRunsToLines(
        block.runs,
        {
          italic: block.type === 'paragraph' && Boolean(block.blockquote),
          defaultColorRgb,
        },
        baseSize,
        availWidth,
        fonts
      );
      substitutedChars += wrapped.substitutedCount;

      for (let li = 0; li < wrapped.lines.length; li++) {
        ensureSpace(lineHeight);
        if (isList && li === 0) {
          const leadingSpaces = block.marker.search(/\S/);
          const markerX = marginPt + Math.max(0, leadingSpaces) * 4;
          const markerSegs = segmentTextForPdfFonts(block.marker.trim(), true, false, fonts);
          for (const sg of markerSegs) substitutedChars += sg.substitutedCount;
          let mx = markerX;
          for (const sg of markerSegs) {
            page.drawText(sg.text, {
              x: mx,
              y: cursorY - baseSize,
              size: baseSize,
              font: sg.font,
              color: inkDark,
            });
            mx += sg.font.widthOfTextAtSize(sg.text, baseSize);
          }
        }
        if (block.type === 'paragraph' && block.blockquote) {
          page.drawLine({
            start: { x: marginPt + 4, y: cursorY },
            end: { x: marginPt + 4, y: cursorY - lineHeight + 2 },
            thickness: 2,
            color: borderGray,
          });
        }
        if (wrapped.lines[li].length > 0) {
          const lineW = wrapped.lines[li].reduce((s, f) => s + f.width, 0);
          const blockAlign = block.type === 'paragraph' ? block.align : undefined;
          const lineX =
            blockAlign === 'center'
              ? marginPt + indentX + Math.max(0, (availWidth - lineW) / 2)
              : blockAlign === 'right'
                ? marginPt + indentX + Math.max(0, availWidth - lineW)
                : marginPt + indentX;
          drawStyledFragmentLine(page, wrapped.lines[li], lineX, cursorY - baseSize, baseSize);
        }
        cursorY -= lineHeight;
      }
      cursorY -= isList ? 3 : 7;
      continue;
    }

    if (block.type === 'table') {
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const colWidth = contentWidth / colCount;
      const cellPad = 6;
      const cellFontSize = Math.max(8.5, baseSize - 1);
      const cellLineHeight = cellFontSize * 1.35;
      const richCells = block.cells;

      interface PreparedCell {
        lines: StyledFragment[][];
        fillColor?: ReturnType<typeof rgb>;
        borderColor: ReturnType<typeof rgb>;
        borderWidth: number;
        colspan: number;
        rowspan: number;
        mergedContinuation: boolean;
        neededHeight: number;
      }

      const rowHeights: number[] = [];
      const preparedGrid: PreparedCell[][] = block.rows.map((row, rIdx) => {
        const isHeader = rIdx === 0;
        let rowMaxH = cellLineHeight + cellPad * 2;
        const prepRow: PreparedCell[] = Array.from({ length: colCount }, (_, cIdx) => {
          const meta = richCells?.[rIdx]?.[cIdx];
          if (meta?.mergedContinuation) {
            return {
              lines: [[]],
              borderColor: borderGray,
              borderWidth: 0.6,
              colspan: 1,
              rowspan: 1,
              mergedContinuation: true,
              neededHeight: 0,
            };
          }
          const colspan = Math.max(1, Math.min(colCount - cIdx, meta?.colspan ?? 1));
          const rowspan = Math.max(1, Math.min(block.rows.length - rIdx, meta?.rowspan ?? 1));
          const runs =
            meta?.runs && meta.runs.length > 0
              ? meta.runs
              : [{ text: meta?.text ?? row[cIdx] ?? '', bold: isHeader }];
          const wrapped = wrapStyledRunsToLines(
            runs,
            { bold: isHeader, defaultColorRgb: inkDark },
            cellFontSize,
            Math.max(24, colWidth * colspan - cellPad * 2),
            fonts
          );
          substitutedChars += wrapped.substitutedCount;
          const neededHeight = Math.max(1, wrapped.lines.length) * cellLineHeight + cellPad * 2;
          if (rowspan === 1 && neededHeight > rowMaxH) rowMaxH = neededHeight;
          return {
            lines: wrapped.lines,
            fillColor: meta?.fillColor
              ? hexToPdfRgb(meta.fillColor, headerBg)
              : isHeader
                ? headerBg
                : undefined,
            borderColor: meta?.borderColor ? hexToPdfRgb(meta.borderColor, borderGray) : borderGray,
            borderWidth: meta?.borderWidthPt ?? 0.6,
            colspan,
            rowspan,
            mergedContinuation: false,
            neededHeight,
          };
        });
        rowHeights.push(rowMaxH);
        return prepRow;
      });

      // Ensure multi-row vertically merged cells fit inside the sum of their spanned row heights.
      for (let rIdx = 0; rIdx < preparedGrid.length; rIdx++) {
        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          const cell = preparedGrid[rIdx][cIdx];
          if (cell.rowspan > 1 && !cell.mergedContinuation) {
            let sumH = 0;
            for (let dr = 0; dr < cell.rowspan; dr++) sumH += rowHeights[rIdx + dr];
            if (cell.neededHeight > sumH) {
              rowHeights[rIdx + cell.rowspan - 1] += cell.neededHeight - sumH;
            }
          }
        }
      }

      for (let rIdx = 0; rIdx < preparedGrid.length; rIdx++) {
        const rowHeight = rowHeights[rIdx];
        ensureSpace(rowHeight + 2);
        const rowTopY = cursorY;

        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          const cell = preparedGrid[rIdx][cIdx];
          if (cell.mergedContinuation) continue;
          let boxH = 0;
          for (let dr = 0; dr < cell.rowspan; dr++) {
            boxH += rowHeights[rIdx + dr] ?? rowHeight;
          }
          const maxBoxH = Math.max(rowHeight, Math.min(boxH, rowTopY - marginPt));
          const x = marginPt + cIdx * colWidth;
          const boxW = colWidth * cell.colspan;
          const yBottom = rowTopY - maxBoxH;

          page.drawRectangle({
            x,
            y: yBottom,
            width: boxW,
            height: maxBoxH,
            color: cell.fillColor,
            borderColor: cell.borderColor,
            borderWidth: cell.borderWidth,
          });
          for (let li = 0; li < cell.lines.length; li++) {
            if (cell.lines[li].length === 0) continue;
            const baselineY = rowTopY - cellPad - cellFontSize - li * cellLineHeight;
            if (baselineY < yBottom + 2) break;
            drawStyledFragmentLine(page, cell.lines[li], x + cellPad, baselineY, cellFontSize);
          }
        }
        cursorY -= rowHeight;
      }
      cursorY -= 10;
      continue;
    }

    if (block.type === 'image' && options.includeImages) {
      const imgData = await normalizeImageForPdf(block.dataUrl);
      if (!imgData) continue;
      const embedded =
        imgData.kind === 'png'
          ? await doc.embedPng(imgData.bytes)
          : await doc.embedJpg(imgData.bytes);
      const maxDrawH = dims.h - marginPt * 2;
      const scale = Math.min(1, contentWidth / embedded.width, maxDrawH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      ensureSpace(drawH + 8);
      const imgX =
        block.align === 'center'
          ? marginPt + Math.max(0, (contentWidth - drawW) / 2)
          : block.align === 'right'
            ? marginPt + Math.max(0, contentWidth - drawW)
            : marginPt;
      page.drawImage(embedded, {
        x: imgX,
        y: cursorY - drawH,
        width: drawW,
        height: drawH,
      });
      cursorY -= drawH + 10;
    }
  }

  onProgress?.(98);
  const bytes = await doc.save();
  onProgress?.(100);
  return { bytes, pageCount: doc.getPageCount(), substitutedChars };
}
