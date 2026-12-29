import type { Change } from 'diff';
import { MAX_PDF_BYTES, loadPdfJs, validatePdfFile } from './pdfJsLoader.ts';
import { joinPdfTextItems } from './pdfLibHelpers.ts';

export const MAX_COMPARE_BYTES = MAX_PDF_BYTES;
export const MAX_COMPARE_PAGES = 200;

export { validatePdfFile };

export interface PdfExtractedPage {
  pageNum: number;
  text: string;
}

export type CompareMode = 'per-page' | 'whole-doc';
export type CompareGranularity = 'line' | 'word';

export interface PdfCompareOptions {
  mode: CompareMode;
  granularity: CompareGranularity;
  ignoreCase: boolean;
  ignoreWhitespace: boolean;
  onlyChangedPages: boolean;
}

export type DiffSectionStatus = 'unchanged' | 'modified' | 'added' | 'removed';

export interface PdfDiffSection {
  id: string;
  label: string;
  pageNum: number | null;
  status: DiffSectionStatus;
  hasPageA: boolean;
  hasPageB: boolean;
  textA: string;
  textB: string;
  changes: Change[];
  addedCount: number;
  removedCount: number;
}

export interface PdfCompareSummary {
  mode: CompareMode;
  granularity: CompareGranularity;
  pagesACount: number;
  pagesBCount: number;
  comparedUnits: number;
  changedUnits: number;
  unchangedUnits: number;
  totalAdded: number;
  totalRemoved: number;
  identical: boolean;
  sections: PdfDiffSection[];
}

export function normalizeCompareText(
  raw: string,
  ignoreWhitespace: boolean
): string {
  const lf = raw.replace(/\r\n?/g, '\n');
  if (!ignoreWhitespace) return lf;
  return lf
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

function countNonEmptyWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function countLinesInValue(value: string): number {
  if (!value) return 0;
  const trimmedEnd = value.endsWith('\n') ? value.slice(0, -1) : value;
  if (!trimmedEnd) return 0;
  return trimmedEnd.split('\n').length;
}

export async function extractPdfTextPages(
  file: File,
  onProgress?: (pct: number) => void,
  shouldCancel?: () => boolean
): Promise<PdfExtractedPage[]> {
  let loadingTask: {
    promise: Promise<{
      numPages: number;
      getPage: (n: number) => Promise<{
        getTextContent: () => Promise<{ items: unknown[] }>;
        cleanup?: () => void;
      }>;
    }>;
    destroy: () => Promise<void>;
  } | null = null;
  const pages: PdfExtractedPage[] = [];

  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (shouldCancel?.()) return [];

    const pdfjs = await loadPdfJs();
    loadingTask = pdfjs.getDocument({ data });
    const doc = await loadingTask.promise;

    if (shouldCancel?.()) return [];
    if (doc.numPages > MAX_COMPARE_PAGES) {
      throw new Error(
        `PDF has ${doc.numPages} pages (max ${MAX_COMPARE_PAGES} supported for browser text comparison).`
      );
    }

    for (let i = 1; i <= doc.numPages; i++) {
      if (shouldCancel?.()) return [];
      const page = await doc.getPage(i);
      try {
        const content = await page.getTextContent();
        const items = Array.isArray(content?.items) ? content.items : [];
        const text = joinPdfTextItems(
          items as Array<{ str?: string; transform?: number[]; hasEOL?: boolean }>
        );
        pages.push({ pageNum: i, text });
      } finally {
        page.cleanup?.();
      }
      onProgress?.(Math.round((i / doc.numPages) * 100));
    }

    return pages;
  } finally {
    await loadingTask?.destroy();
  }
}

export async function computeTextChanges(
  rawA: string,
  rawB: string,
  options: Pick<PdfCompareOptions, 'granularity' | 'ignoreCase' | 'ignoreWhitespace'>
): Promise<Change[]> {
  const prepA = normalizeCompareText(rawA, options.ignoreWhitespace);
  const prepB = normalizeCompareText(rawB, options.ignoreWhitespace);

  if (prepA === '' && prepB === '') return [];

  const { diffLines, diffWordsWithSpace, diffArrays } = await import('diff');

  if (options.granularity === 'word') {
    return diffWordsWithSpace(prepA, prepB, {
      ignoreCase: options.ignoreCase,
    });
  }

  if (!options.ignoreCase) {
    return diffLines(prepA, prepB, {
      ignoreWhitespace: options.ignoreWhitespace,
      ignoreNewlineAtEof: true,
    });
  }

  const linesA = prepA === '' ? [] : prepA.split('\n');
  const linesB = prepB === '' ? [] : prepB.split('\n');
  const arrayChanges = diffArrays(linesA, linesB, {
    comparator: (a, b) => {
      const left = options.ignoreWhitespace ? a.replace(/[ \t]+/g, ' ').trim() : a;
      const right = options.ignoreWhitespace ? b.replace(/[ \t]+/g, ' ').trim() : b;
      return left.toLowerCase() === right.toLowerCase();
    },
  });

  return arrayChanges.map((chunk) => ({
    value: chunk.value.length > 0 ? `${chunk.value.join('\n')}\n` : '',
    added: chunk.added,
    removed: chunk.removed,
    count: chunk.count,
  }));
}

function summarizeUnitChanges(
  changes: Change[],
  granularity: CompareGranularity,
  hasPageA: boolean,
  hasPageB: boolean
): {
  status: DiffSectionStatus;
  addedCount: number;
  removedCount: number;
} {
  let addedCount = 0;
  let removedCount = 0;

  for (const part of changes) {
    if (part.added) {
      addedCount +=
        granularity === 'word'
          ? countNonEmptyWords(part.value)
          : part.count ?? countLinesInValue(part.value);
    } else if (part.removed) {
      removedCount +=
        granularity === 'word'
          ? countNonEmptyWords(part.value)
          : part.count ?? countLinesInValue(part.value);
    }
  }

  const hasDiff = addedCount > 0 || removedCount > 0 || changes.some((c) => c.added || c.removed);
  if (!hasDiff) {
    return { status: 'unchanged', addedCount: 0, removedCount: 0 };
  }
  if (!hasPageA && hasPageB) {
    return { status: 'added', addedCount, removedCount };
  }
  if (hasPageA && !hasPageB) {
    return { status: 'removed', addedCount, removedCount };
  }
  return { status: 'modified', addedCount, removedCount };
}

export async function comparePdfPages(
  pagesA: PdfExtractedPage[],
  pagesB: PdfExtractedPage[],
  options: PdfCompareOptions
): Promise<PdfCompareSummary> {
  const sections: PdfDiffSection[] = [];

  if (options.mode === 'whole-doc') {
    const combinedA = pagesA.map((p) => p.text).filter((t) => t.trim().length > 0).join('\n\n');
    const combinedB = pagesB.map((p) => p.text).filter((t) => t.trim().length > 0).join('\n\n');
    const changes = await computeTextChanges(combinedA, combinedB, options);
    const { status, addedCount, removedCount } = summarizeUnitChanges(
      changes,
      options.granularity,
      pagesA.length > 0,
      pagesB.length > 0
    );

    sections.push({
      id: 'whole-doc',
      label: 'Full Document',
      pageNum: null,
      status,
      hasPageA: pagesA.length > 0,
      hasPageB: pagesB.length > 0,
      textA: normalizeCompareText(combinedA, options.ignoreWhitespace),
      textB: normalizeCompareText(combinedB, options.ignoreWhitespace),
      changes,
      addedCount,
      removedCount,
    });
  } else {
    const maxPages = Math.max(pagesA.length, pagesB.length);
    for (let i = 0; i < maxPages; i++) {
      const pageA = pagesA[i];
      const pageB = pagesB[i];
      const pageNum = i + 1;
      const rawA = pageA?.text ?? '';
      const rawB = pageB?.text ?? '';
      const changes = await computeTextChanges(rawA, rawB, options);
      const { status, addedCount, removedCount } = summarizeUnitChanges(
        changes,
        options.granularity,
        Boolean(pageA),
        Boolean(pageB)
      );

      sections.push({
        id: `page-${pageNum}`,
        label: `Page ${pageNum}`,
        pageNum,
        status,
        hasPageA: Boolean(pageA),
        hasPageB: Boolean(pageB),
        textA: normalizeCompareText(rawA, options.ignoreWhitespace),
        textB: normalizeCompareText(rawB, options.ignoreWhitespace),
        changes,
        addedCount,
        removedCount,
      });
    }
  }

  let changedUnits = 0;
  let unchangedUnits = 0;
  let totalAdded = 0;
  let totalRemoved = 0;

  for (const s of sections) {
    if (s.status === 'unchanged') {
      unchangedUnits += 1;
    } else {
      changedUnits += 1;
    }
    totalAdded += s.addedCount;
    totalRemoved += s.removedCount;
  }

  const visibleSections = options.onlyChangedPages
    ? sections.filter((s) => s.status !== 'unchanged')
    : sections;

  return {
    mode: options.mode,
    granularity: options.granularity,
    pagesACount: pagesA.length,
    pagesBCount: pagesB.length,
    comparedUnits: sections.length,
    changedUnits,
    unchangedUnits,
    totalAdded,
    totalRemoved,
    identical: changedUnits === 0 && pagesA.length === pagesB.length,
    sections: visibleSections,
  };
}

function formatLineChangeBlock(prefix: '+' | '-' | ' ', text: string): string[] {
  const clean = text.endsWith('\n') ? text.slice(0, -1) : text;
  if (!clean && prefix === ' ') return [];
  return clean.split('\n').map((line) => `${prefix} ${line}`);
}

export function buildPdfDiffReport(
  summary: PdfCompareSummary,
  format: 'md' | 'txt',
  fileAName: string,
  fileBName: string
): string {
  const unitLabel = summary.granularity === 'word' ? 'words' : 'lines';
  const scopeLabel = summary.mode === 'whole-doc' ? 'Whole document' : 'Page by page';
  const headerLines =
    format === 'md'
      ? [
          '# PDF Text Comparison Report',
          '',
          `- **Original (A):** ${fileAName} (${summary.pagesACount} pages)`,
          `- **Revised (B):** ${fileBName} (${summary.pagesBCount} pages)`,
          `- **Mode:** ${scopeLabel} (${summary.granularity} diff)`,
          `- **Changed sections:** ${summary.changedUnits} of ${summary.comparedUnits}`,
          `- **Summary:** +${summary.totalAdded} added ${unitLabel}, -${summary.totalRemoved} removed ${unitLabel}`,
          '',
        ]
      : [
          'PDF TEXT COMPARISON REPORT',
          `Original (A): ${fileAName} (${summary.pagesACount} pages)`,
          `Revised (B):  ${fileBName} (${summary.pagesBCount} pages)`,
          `Mode:         ${scopeLabel} (${summary.granularity} diff)`,
          `Changed:      ${summary.changedUnits} of ${summary.comparedUnits}`,
          `Summary:      +${summary.totalAdded} added ${unitLabel}, -${summary.totalRemoved} removed ${unitLabel}`,
          '',
        ];

  if (summary.identical) {
    headerLines.push('Result: Extracted text matches across both PDFs.');
    return headerLines.join('\n').trim();
  }

  if (summary.sections.length === 0) {
    headerLines.push('Result: Differences exist outside the filtered unchanged pages.');
    return headerLines.join('\n').trim();
  }

  const body: string[] = [...headerLines];

  for (const section of summary.sections) {
    const statusText =
      section.status === 'unchanged'
        ? 'No changes'
        : section.status === 'added'
          ? 'Added in Revised PDF'
          : section.status === 'removed'
            ? 'Removed from Original PDF'
            : `+${section.addedCount} / -${section.removedCount} ${unitLabel}`;

    if (format === 'md') {
      body.push(`## ${section.label} (${statusText})`, '');
    } else {
      body.push(`=== ${section.label} (${statusText}) ===`);
    }

    if (section.status === 'unchanged') {
      body.push('No text differences found.', '');
      continue;
    }

    if (format === 'md') body.push('```diff');

    if (summary.granularity === 'word') {
      const rendered = section.changes
        .map((part) => {
          if (part.added) return `[+${part.value}+]`;
          if (part.removed) return `[-${part.value}-]`;
          return part.value;
        })
        .join('');
      body.push(rendered);
    } else {
      for (const part of section.changes) {
        const prefix: '+' | '-' | ' ' = part.added ? '+' : part.removed ? '-' : ' ';
        const formatted = formatLineChangeBlock(prefix, part.value);
        body.push(...formatted);
      }
    }

    if (format === 'md') body.push('```');
    body.push('');
  }

  return body.join('\n').trim();
}
