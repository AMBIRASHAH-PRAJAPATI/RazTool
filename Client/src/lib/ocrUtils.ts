import { loadPdfJs, MAX_PDF_BYTES } from './pdfJsLoader.ts';
import {
  formatPageListCompact,
  resolvePdfPageScope,
  type PdfPageScopeState,
} from './pdfPageRanges.ts';

export const MAX_OCR_FILE_BYTES = MAX_PDF_BYTES; // 50 MB
export const MAX_OCR_PDF_PAGES = 20;

export type OcrFileKind = 'pdf' | 'image';
export type DetectedSignature = 'pdf' | 'png' | 'jpeg' | 'webp' | 'gif' | 'bmp' | 'unknown';

export interface OcrLanguageOption {
  code: string;
  label: string;
}

export const OCR_LANGUAGES: OcrLanguageOption[] = [
  { code: 'eng', label: 'English' },
  { code: 'hin', label: 'Hindi (हिन्दी)' },
  { code: 'spa', label: 'Spanish (Español)' },
  { code: 'fra', label: 'French (Français)' },
  { code: 'deu', label: 'German (Deutsch)' },
  { code: 'por', label: 'Portuguese (Português)' },
  { code: 'ara', label: 'Arabic (العربية)' },
  { code: 'chi_sim', label: 'Chinese Simplified (简体中文)' },
  { code: 'jpn', label: 'Japanese (日本語)' },
];

/** Inspects magic-byte file signatures instead of trusting file extensions alone. */
export function detectMagicSignature(bytes: Uint8Array): DetectedSignature {
  if (bytes.length >= 5) {
    // %PDF-
    if (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    ) {
      return 'pdf';
    }
  }
  if (bytes.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'png';
    }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (bytes.length >= 12) {
    // RIFF....WEBP
    const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
    const isWebp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (isRiff && isWebp) return 'webp';
  }
  if (bytes.length >= 6) {
    // GIF87a / GIF89a
    if (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    ) {
      return 'gif';
    }
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'bmp';
  }
  return 'unknown';
}

export function validateOcrFileMeta(file: File): { kind: OcrFileKind } | { error: string } {
  if (!file || file.size === 0) {
    return { error: 'Selected file is empty.' };
  }
  if (file.size > MAX_OCR_FILE_BYTES) {
    return { error: 'File exceeds the 50 MB browser limit. Choose a smaller image or PDF.' };
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.type === 'application/pdf' || ext === 'pdf') {
    return { kind: 'pdf' };
  }
  const imageExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
  if (file.type.startsWith('image/') || imageExts.includes(ext)) {
    if (ext === 'svg' || file.type === 'image/svg+xml') {
      return { error: 'SVG files store vector graphics cleanly. Convert SVG to PNG first if you need OCR.' };
    }
    return { kind: 'image' };
  }
  return { error: 'Unsupported file type. Choose a PNG, JPG, WebP, BMP, GIF, or PDF file.' };
}

export async function validateOcrFileWithSignature(
  file: File
): Promise<{ kind: OcrFileKind; signature: DetectedSignature } | { error: string }> {
  const meta = validateOcrFileMeta(file);
  if ('error' in meta) return meta;

  const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const sig = detectMagicSignature(headerBytes);
  if (sig === 'unknown') {
    return {
      error: `"${file.name}" does not have a valid PNG, JPEG, WebP, GIF, BMP, or PDF signature.`,
    };
  }
  if (meta.kind === 'pdf' && sig !== 'pdf') {
    return {
      error: `"${file.name}" ends with .pdf but its file signature does not match a PDF document.`,
    };
  }
  if (meta.kind === 'image' && sig === 'pdf') {
    return { kind: 'pdf', signature: sig };
  }
  return { kind: meta.kind, signature: sig };
}

export function resolveOcrPdfPages(
  scope: PdfPageScopeState,
  totalPages: number
): { pages: number[]; summary: string; error?: string } {
  const res = resolvePdfPageScope(scope, totalPages);
  if (res.error) {
    return { pages: [], summary: '0 pages', error: res.error };
  }
  if (res.pages.length > MAX_OCR_PDF_PAGES) {
    return {
      pages: [],
      summary: `${res.pages.length} pages`,
      error: `Select at most ${MAX_OCR_PDF_PAGES} pages per OCR run using Custom or Page range (selected ${res.pages.length}).`,
    };
  }
  return {
    pages: res.pages,
    summary: formatPageListCompact(res.pages),
  };
}

export interface OcrPageResult {
  pageNum: number;
  text: string;
  confidence: number;
}

export interface OcrRunResult {
  pages: OcrPageResult[];
  averageConfidence: number;
}

function formatLoggerStatus(status: string): string {
  if (status.includes('loading tesseract core')) return 'Loading OCR core engine';
  if (status.includes('initializing tesseract')) return 'Initializing OCR worker';
  if (status.includes('loading language traineddata')) return 'Downloading OCR language data';
  if (status.includes('initializing api')) return 'Preparing text recognizer';
  if (status.includes('recognizing text')) return 'Recognizing text';
  return 'Working';
}

export async function runOcrOnSource(params: {
  file: File;
  kind: OcrFileKind;
  language: string;
  pageNumbers: number[];
  shouldCancel: () => boolean;
  onStatus: (status: string, progressPct: number | null) => void;
  onRegisterAbort?: (abortFn: () => Promise<void>) => void;
}): Promise<OcrRunResult> {
  const { file, kind, language, pageNumbers, shouldCancel, onStatus, onRegisterAbort } = params;
  const { createWorker } = await import('tesseract.js');

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  let loadingTask: { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<unknown> }>; destroy: () => Promise<void> } | null = null;

  const terminateResources = async () => {
    const activeWorker = worker;
    worker = null;
    if (activeWorker) {
      await activeWorker.terminate().catch(() => {});
    }
    const activeTask = loadingTask;
    loadingTask = null;
    if (activeTask) {
      await activeTask.destroy().catch(() => {});
    }
  };

  onRegisterAbort?.(terminateResources);

  let activeStepLabel = 'Recognizing text';
  let activePageIdx = 0;
  let totalStepPages = kind === 'image' ? 1 : Math.max(1, pageNumbers.length);

  try {
    onStatus('Loading OCR language data (cached after first use)...', 5);
    worker = await createWorker(language, undefined, {
      logger: (msg) => {
        if (shouldCancel()) return;
        const label = formatLoggerStatus(msg.status || '');
        const rawPct = typeof msg.progress === 'number' ? msg.progress : 0;
        if (msg.status === 'recognizing text') {
          const overall = Math.min(
            99,
            Math.round(((activePageIdx + rawPct) / totalStepPages) * 90 + 10)
          );
          onStatus(`${activeStepLabel} (${Math.round(rawPct * 100)}%)...`, overall);
        } else {
          onStatus(`${label}...`, Math.max(5, Math.min(15, Math.round(rawPct * 15))));
        }
      },
    });

    if (shouldCancel()) {
      throw new Error('OCR_CANCELLED');
    }

    if (kind === 'image') {
      activeStepLabel = 'Recognizing image text';
      const url = URL.createObjectURL(file);
      try {
        const res = await worker.recognize(url);
        if (shouldCancel()) throw new Error('OCR_CANCELLED');
        const pageResult: OcrPageResult = {
          pageNum: 1,
          text: res.data.text.trim(),
          confidence: Math.round(res.data.confidence || 0),
        };
        return {
          pages: [pageResult],
          averageConfidence: pageResult.confidence,
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    // Scanned PDF path via lazy PDF.js page rendering
    const pdfjs = await loadPdfJs();
    if (shouldCancel()) throw new Error('OCR_CANCELLED');

    const bytes = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({ data: bytes });
    loadingTask = task as unknown as typeof loadingTask;

    let doc: Awaited<typeof task.promise>;
    try {
      doc = await task.promise;
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('password')) {
        throw new Error('This PDF is password-protected. Unlock it with Unlock PDF before running OCR.');
      }
      throw new Error('Could not open this PDF for OCR. Check that the file is not corrupted.');
    }

    const targetPages = [...new Set(pageNumbers)]
      .filter((p) => Number.isInteger(p) && p >= 1 && p <= doc.numPages)
      .sort((a, b) => a - b);
    if (targetPages.length === 0) {
      throw new Error(`Select valid pages between 1 and ${doc.numPages}.`);
    }
    if (targetPages.length > MAX_OCR_PDF_PAGES) {
      throw new Error(`Select at most ${MAX_OCR_PDF_PAGES} pages per OCR run.`);
    }

    totalStepPages = targetPages.length;
    const pages: OcrPageResult[] = [];

    for (let idx = 0; idx < targetPages.length; idx++) {
      const p = targetPages[idx];
      if (shouldCancel()) throw new Error('OCR_CANCELLED');
      activePageIdx = idx;
      activeStepLabel = `Scanning page ${p} (${idx + 1} of ${targetPages.length})`;
      onStatus(
        `Rendering page ${p} (${idx + 1} of ${targetPages.length})...`,
        Math.round((activePageIdx / totalStepPages) * 90 + 10)
      );

      const page = await doc.getPage(p);
      const rawVp = page.getViewport({ scale: 1 });
      const scale = Math.min(2, 2200 / Math.max(rawVp.width, rawVp.height));
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));

      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Could not allocate canvas memory for PDF page rendering.');
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        if (shouldCancel()) throw new Error('OCR_CANCELLED');

        const res = await worker.recognize(canvas);
        if (shouldCancel()) throw new Error('OCR_CANCELLED');

        pages.push({
          pageNum: p,
          text: res.data.text.trim(),
          confidence: Math.round(res.data.confidence || 0),
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }

    const averageConfidence =
      pages.length > 0
        ? Math.round(pages.reduce((acc, item) => acc + item.confidence, 0) / pages.length)
        : 0;

    return { pages, averageConfidence };
  } finally {
    await terminateResources();
  }
}
