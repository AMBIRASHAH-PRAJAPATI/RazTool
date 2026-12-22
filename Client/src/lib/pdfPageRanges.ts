/**
 * Parses 1-indexed PDF page range expressions (e.g., "1-3, 5, 7-9") into sorted unique page numbers.
 */
export function parsePageRanges(
  raw: string,
  maxPages: number
): { pages: number[]; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { pages: [], error: 'Enter at least one page number or range (e.g. 1-3, 5).' };
  }

  const chosen = new Set<number>();
  const parts = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) {
    return { pages: [], error: 'Enter at least one valid page number.' };
  }

  for (const part of parts) {
    if (part.includes('-')) {
      const bounds = part.split('-').map((s) => s.trim());
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) {
        return { pages: [], error: `Invalid range "${part}". Use format like 2-5.` };
      }
      const start = parseInt(bounds[0], 10);
      const end = parseInt(bounds[1], 10);
      if (start < 1 || end > maxPages || start > end) {
        return {
          pages: [],
          error: `Range "${part}" is out of bounds (valid pages: 1–${maxPages}).`,
        };
      }
      for (let p = start; p <= end; p++) chosen.add(p);
    } else {
      if (!/^\d+$/.test(part)) {
        return { pages: [], error: `Invalid page number "${part}".` };
      }
      const page = parseInt(part, 10);
      if (page < 1 || page > maxPages) {
        return {
          pages: [],
          error: `Page ${page} is out of bounds (valid pages: 1–${maxPages}).`,
        };
      }
      chosen.add(page);
    }
  }

  return { pages: Array.from(chosen).sort((a, b) => a - b) };
}

export function formatPageListCompact(pages: number[]): string {
  if (pages.length === 0) return '';
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const segments: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      segments.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  segments.push(start === prev ? `${start}` : `${start}-${prev}`);
  return segments.join(', ');
}

export function swapArrayItems<T>(list: T[], indexA: number, indexB: number): T[] {
  if (
    indexA < 0 ||
    indexB < 0 ||
    indexA >= list.length ||
    indexB >= list.length ||
    indexA === indexB
  ) {
    return list;
  }
  const copy = [...list];
  const temp = copy[indexA];
  copy[indexA] = copy[indexB];
  copy[indexB] = temp;
  return copy;
}

export function moveArrayItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list;
  }
  const copy = [...list];
  const [item] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, item);
  return copy;
}

export type PdfPageScopeMode = 'all' | 'selected' | 'custom';

export interface PdfPageScopeState {
  mode: PdfPageScopeMode;
  selectedPages: number[];
  customText: string;
}

export function createInitialPdfPageScope(pageCount: number): PdfPageScopeState {
  const safeCount = Math.max(1, pageCount);
  return {
    mode: 'all',
    selectedPages: [],
    customText: `1-${safeCount}`,
  };
}

/** Resolve all/custom-pills/page-range PDF page scopes with strict bounds validation. */
export function resolvePdfPageScope(
  scope: PdfPageScopeState,
  pageCount: number
): { pages: number[]; error?: string } {
  const safeCount = Math.max(1, pageCount);
  if (scope.mode === 'all') {
    return { pages: Array.from({ length: safeCount }, (_, i) => i + 1) };
  }
  if (scope.mode === 'selected') {
    const valid = [...new Set(scope.selectedPages)]
      .filter((p) => Number.isInteger(p) && p >= 1 && p <= safeCount)
      .sort((a, b) => a - b);
    if (valid.length === 0) {
      return { pages: [], error: 'Tap at least one page number below to select it.' };
    }
    return { pages: valid };
  }
  return parsePageRanges(scope.customText, safeCount);
}
