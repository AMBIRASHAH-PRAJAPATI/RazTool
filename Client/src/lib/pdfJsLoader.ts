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
