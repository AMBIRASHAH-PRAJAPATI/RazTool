import { useEffect, useRef, useState } from 'react';
import { Download, FileImage, PackageCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  canvasToBlob,
  downloadBlob,
  formatExtForMime,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { MAX_PDF_PAGES, loadPdfJs, validatePdfFile } from '@/lib/pdfJsLoader';
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface RenderedPage {
  pageNum: number;
  width: number;
  height: number;
  blob: Blob;
  url: string;
  filename: string;
}

const SCALE_OPTIONS: { label: string; scale: number; hint: string }[] = [
  { label: '1× (72 DPI)', scale: 1, hint: 'Fastest & compact' },
  { label: '1.5× (108 DPI)', scale: 1.5, hint: 'Balanced clarity' },
  { label: '2× (144 DPI)', scale: 2, hint: 'Crisp HD text' },
];

const PdfToImageTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [inspecting, setInspecting] = useState(false);

  const [scale, setScale] = useState(1.5);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [quality, setQuality] = useState(0.9);

  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [completedKey, setCompletedKey] = useState('');

  const cancelledRef = useRef(false);
  const loadSeqRef = useRef(0);
  const pagesRef = useRef<RenderedPage[]>([]);
  pagesRef.current = pages;

  const revokePages = (list: RenderedPage[]) => {
    list.forEach((p) => URL.revokeObjectURL(p.url));
  };

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      revokePages(pagesRef.current);
    };
  }, []);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${scale}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`
    : '';
  const isStale = Boolean(pages.length > 0 && completedKey && settingsKey && completedKey !== settingsKey);

  const clearOutputs = () => {
    setPages((prev) => {
      revokePages(prev);
      return [];
    });
    setZipBlob(null);
    setCompletedKey('');
  };

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      setError(`"${file.name}": ${err}`);
      return;
    }

    const mySeq = ++loadSeqRef.current;
    setError('');
    setInspecting(true);
    let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;

    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;
      if (loadSeqRef.current !== mySeq) return;
      if (doc.numPages > MAX_PDF_PAGES) {
        setError(`"${file.name}": PDF has ${doc.numPages} pages (max ${MAX_PDF_PAGES} supported).`);
        return;
      }
      clearOutputs();
      setSourceFile(file);
      setPageCount(doc.numPages);
    } catch (e) {
      if (loadSeqRef.current === mySeq) {
        setError(
          e instanceof Error
            ? `"${file.name}": Could not read PDF (${e.message}).`
            : `"${file.name}": Failed to load PDF.`
        );
      }
    } finally {
      await loadingTask?.destroy();
      if (loadSeqRef.current === mySeq) setInspecting(false);
    }
  };

  const handleConvert = async () => {
    if (!sourceFile) return;
    cancelledRef.current = false;
    setProcessing(true);
    setError('');
    setProgress(0);
    clearOutputs();

    const base = stripExtension(sourceFile.name);
    const ext = formatExtForMime(outputMime);
    let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;
    const outList: RenderedPage[] = [];

    try {
      const data = new Uint8Array(await sourceFile.arrayBuffer());
      const pdfjs = await loadPdfJs();
      loadingTask = pdfjs.getDocument({ data });
      const doc = await loadingTask.promise;
      const total = doc.numPages;

      for (let i = 1; i <= total; i++) {
        if (cancelledRef.current) {
          revokePages(outList);
          return;
        }
        setStatusText(`Rendering page ${i} of ${total}...`);
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable.');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        page.cleanup();

        const blob = await canvasToBlob(canvas, outputMime, quality);
        if (cancelledRef.current) {
          revokePages(outList);
          return;
        }
        outList.push({
          pageNum: i,
          width: canvas.width,
          height: canvas.height,
          blob,
          url: URL.createObjectURL(blob),
          filename: `${base}_page-${String(i).padStart(2, '0')}.${ext}`,
        });
        setProgress(Math.round((i / total) * 100));
      }

      setStatusText('Packaging ZIP archive...');
      const archive = await buildZipBlob(outList.map((p) => ({ name: p.filename, blob: p.blob })));
      if (cancelledRef.current) {
        revokePages(outList);
        return;
      }
      setPages(outList);
      setZipBlob(archive);
      setCompletedKey(settingsKey);
    } catch (e) {
      revokePages(outList);
      if (!cancelledRef.current) {
        setError(e instanceof Error ? e.message : 'PDF to Image conversion failed.');
      }
    } finally {
      await loadingTask?.destroy();
      if (!cancelledRef.current) setProcessing(false);
    }
  };

  const handleReset = () => {
    cancelledRef.current = true;
    setProcessing(false);
    setError('');
    clearOutputs();
    setSourceFile(null);
    setPageCount(0);
  };

  const ext = formatExtForMime(outputMime);

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept="application/pdf,.pdf"
          title={inspecting ? 'Reading PDF pages locally...' : 'Drop a PDF file to render every page as PNG, JPG, or WebP'}
          formatsLabel="PDF"
          maxSizeLabel={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
          disabled={inspecting || processing}
          onFileSelected={handleFileSelected}
        />
      )}

      {!sourceFile && error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            onResetSettings={() => {
              setScale(1.5);
              setOutputMime('image/png');
              setQuality(0.9);
            }}
            accept="application/pdf,.pdf"
            onFileSelected={handleFileSelected}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-md bg-background border border-border space-y-2">
              <span className="text-xs font-mono text-muted-foreground block">Render resolution</span>
              <div className="grid grid-cols-3 gap-2">
                {SCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.scale}
                    type="button"
                    aria-pressed={scale === opt.scale}
                    disabled={processing}
                    onClick={() => setScale(opt.scale)}
                    className={`min-h-[48px] px-2.5 py-1.5 text-left rounded border transition-colors ${
                      scale === opt.scale
                        ? 'bg-primary text-primary-foreground border-foreground/20'
                        : 'bg-card text-foreground border-border hover:border-foreground/40'
                    }`}
                  >
                    <div className="text-xs font-mono font-semibold">{opt.label}</div>
                    <div className={`text-[10px] ${scale === opt.scale ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                      {opt.hint}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-md bg-background border border-border space-y-3">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output image format</span>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-card p-1">
                  {([
                    { id: 'image/png', label: 'PNG' },
                    { id: 'image/jpeg', label: 'JPG' },
                    { id: 'image/webp', label: 'WEBP' },
                  ] as const).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      aria-pressed={outputMime === fmt.id}
                      disabled={processing}
                      onClick={() => setOutputMime(fmt.id)}
                      className={`min-h-[38px] text-xs font-mono rounded-sm transition-colors ${
                        outputMime === fmt.id
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {outputMime !== 'image/png' && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Quality</span>
                    <span className="font-semibold text-foreground">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1}
                    step={0.05}
                    disabled={processing}
                    value={quality}
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Pages', value: `${pageCount}` },
              { label: 'Format', value: ext.toUpperCase() },
              { label: 'Resolution', value: `${scale}× (${Math.round(72 * scale)} DPI)` },
              { label: 'Export', value: pageCount > 1 ? 'Individual + ZIP' : `Single ${ext.toUpperCase()}` },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={processing || inspecting}
              onClick={handleConvert}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <FileImage className="w-4 h-4 mr-1.5" />
              {processing ? 'Rendering pages...' : `Convert ${pageCount} ${pageCount === 1 ? 'Page' : 'Pages'} to ${ext.toUpperCase()}`}
            </Button>
          </div>
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {processing && (
        <ProcessingStatusBar
          status={statusText}
          progress={progress}
          onCancel={() => {
            cancelledRef.current = true;
            setProcessing(false);
          }}
        />
      )}

      {isStale && <StaleResultNotice message="Settings changed — render pages again to update downloads." />}

      {pages.length > 0 && !isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
            <span className="text-sm font-semibold text-foreground font-mono">
              {pages.length} {pages.length === 1 ? 'page' : 'pages'} ready ({ext.toUpperCase()})
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {zipBlob && pages.length > 1 && (
                <Button
                  type="button"
                  onClick={() => downloadBlob(zipBlob, `${stripExtension(sourceFile.name)}_pages_${ext}.zip`)}
                  className="min-h-[42px] bg-foreground text-background hover:opacity-90"
                >
                  <PackageCheck className="w-4 h-4 mr-1.5" />
                  Download All ZIP ({formatBytes(zipBlob.size)})
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={handleReset} className="min-h-[42px]">
                Process another PDF
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {pages.map((p) => (
              <div key={p.pageNum} className="border border-border rounded-md bg-background p-3 flex flex-col gap-2">
                <img
                  src={p.url}
                  alt={`Page ${p.pageNum}`}
                  className="w-full h-40 object-contain rounded border border-border bg-white"
                />
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground truncate">Page {p.pageNum}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {p.width}×{p.height} · {formatBytes(p.blob.size)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => downloadBlob(p.blob, p.filename)}
                    className="min-h-[36px] shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default PdfToImageTool;
