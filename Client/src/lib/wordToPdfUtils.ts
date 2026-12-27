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
}

export type WordBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; runs: WordInlineRun[]; blockquote?: boolean }
  | { type: 'list-item'; marker: string; runs: WordInlineRun[] }
  | { type: 'table'; rows: string[][] }
  | { type: 'image'; dataUrl: string; alt: string }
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

function collectRuns(node: Node, bold = false, italic = false): WordInlineRun[] {
  const runs: WordInlineRun[] = [];
  node.childNodes.forEach((child) => {
    if (child.nodeType === 3) {
      const txt = (child.textContent || '').replace(/\s+/g, ' ');
      if (txt) runs.push({ text: txt, bold, italic });
      return;
    }
    if (child.nodeType !== 1) return;
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'svg') {
      return;
    }
    if (tag === 'br') {
      runs.push({ text: '\n', bold, italic });
      return;
    }
    const nextBold = bold || tag === 'strong' || tag === 'b' || tag === 'th';
    const nextItalic = italic || tag === 'em' || tag === 'i';
    runs.push(...collectRuns(el, nextBold, nextItalic));
  });
  return mergeAdjacentRuns(runs);
}

function mergeAdjacentRuns(runs: WordInlineRun[]): WordInlineRun[] {
  const merged: WordInlineRun[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && Boolean(prev.bold) === Boolean(run.bold) && Boolean(prev.italic) === Boolean(run.italic)) {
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
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) blocks.push({ type: 'heading', level: lvl, text });
        return;
      }
      if (tag === 'p' || tag === 'blockquote') {
        const imgs = Array.from(el.querySelectorAll('img'));
        const runs = collectRuns(el).map((r) => ({ ...r, text: r.text }));
        const joined = runs.map((r) => r.text).join('').trim();
        if (joined) {
          blocks.push({
            type: 'paragraph',
            runs,
            blockquote: tag === 'blockquote',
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
        el.querySelectorAll('tr').forEach((tr) => {
          const cells = Array.from(tr.children)
            .filter((c) => c.tagName.toLowerCase() === 'td' || c.tagName.toLowerCase() === 'th')
            .map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim());
          if (cells.length > 0) rows.push(cells);
        });
        if (rows.length > 0) blocks.push({ type: 'table', rows });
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

export async function parseDocxFile(file: File): Promise<ParsedWordDocument> {
  const arrayBuffer = await file.arrayBuffer();
  const mammothMod = (await import('mammoth')) as {
    convertToHtml?: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string; messages: Array<{ type: string; message: string }> }>;
    default?: {
      convertToHtml: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string; messages: Array<{ type: string; message: string }> }>;
    };
  };
  const convertToHtml = mammothMod.convertToHtml ?? mammothMod.default?.convertToHtml;
  if (!convertToHtml) {
    throw new Error('Could not initialize the local Word document reader.');
  }

  const res = await convertToHtml({ arrayBuffer });
  const blocks = parseWordHtmlToBlocks(res.value || '');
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

function wrapTextToLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const rawPara of paragraphs) {
    const trimmed = rawPara.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
          current = word;
        } else {
          // Break extra-long unbroken tokens safely so URLs do not overflow the page width.
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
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
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await doc.embedFont(StandardFonts.HelveticaOblique);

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

  const sanitize = (str: string) => {
    const res = normalizeWinAnsiText(str);
    substitutedChars += res.replacedCount;
    return res.text;
  };

  if (blocks.length === 0) {
    ensureSpace(24);
    page.drawText('No extractable text or images were found in this Word document.', {
      x: marginPt,
      y: cursorY - baseSize,
      size: baseSize,
      font: fontItalic,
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
      const clean = sanitize(block.text);
      const lines = wrapTextToLines(clean, fontBold, size, contentWidth);
      cursorY -= block.level === 1 ? 8 : 6;
      for (const line of lines) {
        ensureSpace(lineHeight);
        page.drawText(line, {
          x: marginPt,
          y: cursorY - size,
          size,
          font: fontBold,
          color: inkDark,
        });
        cursorY -= lineHeight;
      }
      cursorY -= 6;
      continue;
    }

    if (block.type === 'paragraph' || block.type === 'list-item') {
      const lineHeight = baseSize * 1.45;
      const isList = block.type === 'list-item';
      const indentX = isList ? 18 : block.blockquote ? 16 : 0;
      const rawJoined = block.runs.map((r) => r.text).join('');
      const clean = sanitize(rawJoined);
      const mostlyBold = block.runs.length > 0 && block.runs.every((r) => r.bold);
      const mostlyItalic =
        !mostlyBold && block.runs.length > 0 && block.runs.every((r) => r.italic);
      const activeFont = mostlyBold ? fontBold : mostlyItalic || (block.type === 'paragraph' && block.blockquote) ? fontItalic : fontRegular;
      const availWidth = Math.max(80, contentWidth - indentX);
      const lines = wrapTextToLines(clean, activeFont, baseSize, availWidth);

      for (let li = 0; li < lines.length; li++) {
        ensureSpace(lineHeight);
        if (isList && li === 0) {
          const marker = sanitize(block.marker);
          const leadingSpaces = marker.search(/\S/);
          const markerX = marginPt + Math.max(0, leadingSpaces) * 4;
          page.drawText(marker.trim(), {
            x: markerX,
            y: cursorY - baseSize,
            size: baseSize,
            font: fontBold,
            color: inkDark,
          });
        }
        if (block.type === 'paragraph' && block.blockquote) {
          page.drawLine({
            start: { x: marginPt + 4, y: cursorY },
            end: { x: marginPt + 4, y: cursorY - lineHeight + 2 },
            thickness: 2,
            color: borderGray,
          });
        }
        if (lines[li]) {
          page.drawText(lines[li], {
            x: marginPt + indentX,
            y: cursorY - baseSize,
            size: baseSize,
            font: activeFont,
            color: block.type === 'paragraph' && block.blockquote ? inkMuted : inkDark,
          });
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

      for (let rIdx = 0; rIdx < block.rows.length; rIdx++) {
        const row = block.rows[rIdx];
        const isHeader = rIdx === 0;
        const cellFont = isHeader ? fontBold : fontRegular;
        const wrappedCells = Array.from({ length: colCount }, (_, cIdx) => {
          const rawCell = row[cIdx] ?? '';
          return wrapTextToLines(
            sanitize(rawCell),
            cellFont,
            cellFontSize,
            Math.max(24, colWidth - cellPad * 2)
          );
        });
        const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
        const rowHeight = maxLines * cellLineHeight + cellPad * 2;
        ensureSpace(rowHeight + 2);

        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          const x = marginPt + cIdx * colWidth;
          const yBottom = cursorY - rowHeight;
          page.drawRectangle({
            x,
            y: yBottom,
            width: colWidth,
            height: rowHeight,
            color: isHeader ? headerBg : undefined,
            borderColor: borderGray,
            borderWidth: 0.6,
          });
          const lines = wrappedCells[cIdx];
          for (let li = 0; li < lines.length; li++) {
            if (!lines[li]) continue;
            page.drawText(lines[li], {
              x: x + cellPad,
              y: cursorY - cellPad - cellFontSize - li * cellLineHeight,
              size: cellFontSize,
              font: cellFont,
              color: inkDark,
            });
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
      page.drawImage(embedded, {
        x: marginPt,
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
