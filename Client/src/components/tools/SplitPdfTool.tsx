import { useEffect, useRef, useState } from 'react';
import { Check, Download, PackageCheck, RotateCw, Scissors } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadBlob, stripExtension } from '@/lib/imageUtils';
import { MAX_PDF_PAGES, loadPdfJs, validatePdfFile } from '@/lib/pdfJsLoader';
import { formatPageListCompact, parsePageRanges } from '@/lib/pdfPageRanges';
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  ProcessingStatusBar,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

interface PageCard {
  pageNum: number;
  selected: boolean;
  rotateDeg: 0 | 90 | 180 | 270;
  thumbUrl: string;
}

interface SplitFileOutput {
  name: string;
  blob: Blob;
}

const SplitPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PageCard[]>([]);
  const [rangeDraft, setRangeDraft] = useState('');
  const [rangeNote, setRangeNote] = useState('');
  const [exportMode, setExportMode] = useState<'single' | 'split'>('single');

  const [inspecting, setInspecting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const [singleBlob, setSingleBlob] = useState<Blob | null>(null);
  const [splitFiles, setSplitFiles] = useState<SplitFileOutput[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);
  const [completedKey, setCompletedKey] = useState('');

  const loadSeqRef = useRef(0);
  const cancelledRef = useRef(false);
  const pagesRef = useRef<PageCard[]>([]);
  pagesRef.current = pages;

  const revokeThumbUrls = (list: PageCard[]) => {
    list.forEach((p) => {
      if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
    });
  };

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      revokeThumbUrls(pagesRef.current);
    };
  }, []);

  const selectedPages = pages.filter((p) => p.selected);
  const pageSignature = pages
    .map((p) => `${p.pageNum}:${p.selected ? 1 : 0}:${p.rotateDeg}`)
    .join('|');
  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${exportMode}:${pageSignature}`
    : '';

  const hasResult = Boolean(singleBlob || zipBlob);
  const isStale = Boolean(hasResult && completedKey && settingsKey && completedKey !== settingsKey);

  const clearOutputs = () => {
    setSingleBlob(null);
    setSplitFiles([]);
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
    setRangeNote('');
    setInspecting(true);
    let loadingTask: { promise: Promise<any>; destroy: () => Promise<void> } | null = null;
    const loadedCards: PageCard[] = [];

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

      for (let i = 1; i <= doc.numPages; i++) {
        if (loadSeqRef.current !== mySeq) {
          revokeThumbUrls(loadedCards);
          return;
        }
        const page = await doc.getPage(i);
        const rawVp = page.getViewport({ scale: 1 });
        const scale = Math.min(1, 240 / Math.max(rawVp.width, rawVp.height));
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        let thumbUrl = '';
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.72));
          if (blob) thumbUrl = URL.createObjectURL(blob);
        }
        page.cleanup();
        loadedCards.push({ pageNum: i, selected: true, rotateDeg: 0, thumbUrl });
      }

      if (loadSeqRef.current !== mySeq) {
        revokeThumbUrls(loadedCards);
        return;
      }

      clearOutputs();
      setPages((prev) => {
        revokeThumbUrls(prev);
        return loadedCards;
      });
      setSourceFile(file);
      setRangeDraft(formatPageListCompact(loadedCards.map((p) => p.pageNum)));
    } catch (e) {
      revokeThumbUrls(loadedCards);
      if (loadSeqRef.current === mySeq) {
        setError(
          e instanceof Error
            ? `"${file.name}": Could not open PDF (${e.message}). Encrypted PDFs are not supported.`
            : `"${file.name}": Failed to load PDF.`
        );
      }
    } finally {
      await loadingTask?.destroy();
      if (loadSeqRef.current === mySeq) setInspecting(false);
    }
  };

  const togglePage = (pageNum: number) => {
    setRangeNote('');
    setPages((prev) => {
      const next = prev.map((p) => (p.pageNum === pageNum ? { ...p, selected: !p.selected } : p));
      setRangeDraft(formatPageListCompact(next.filter((p) => p.selected).map((p) => p.pageNum)));
      return next;
    });
  };

  const rotatePage = (pageNum: number) => {
    setPages((prev) =>
      prev.map((p) =>
        p.pageNum === pageNum
          ? { ...p, rotateDeg: ((p.rotateDeg + 90) % 360) as PageCard['rotateDeg'] }
          : p
      )
    );
  };

  const rotateAll = () => {
    setPages((prev) =>
      prev.map((p) => ({
        ...p,
        rotateDeg: ((p.rotateDeg + 90) % 360) as PageCard['rotateDeg'],
      }))
    );
  };

  const selectAllPages = (selected: boolean) => {
    setRangeNote('');
    setPages((prev) => {
      const next = prev.map((p) => ({ ...p, selected }));
      setRangeDraft(selected ? formatPageListCompact(next.map((p) => p.pageNum)) : '');
      return next;
    });
  };

  const commitRangeDraft = (raw: string) => {
    if (pages.length === 0) return;
    const parsed = parsePageRanges(raw, pages.length);
    if (parsed.error) {
      setRangeNote(parsed.error);
      return;
    }
    setRangeNote('');
    const chosen = new Set(parsed.pages);
    setPages((prev) => prev.map((p) => ({ ...p, selected: chosen.has(p.pageNum) })));
    setRangeDraft(formatPageListCompact(parsed.pages));
  };

  const handleExport = async () => {
    if (!sourceFile) return;
    if (selectedPages.length === 0) {
      setError('Select at least 1 page to export.');
      return;
    }

    cancelledRef.current = false;
    setProcessing(true);
    setError('');
    setProgress(0);
    clearOutputs();

    try {
      const { PDFDocument, degrees } = await import('pdf-lib');
      const srcBytes = await sourceFile.arrayBuffer();
      const srcDoc = await PDFDocument.load(srcBytes);
      const base = stripExtension(sourceFile.name);

      if (exportMode === 'single') {
        setStatusText(`Extracting ${selectedPages.length} pages losslessly...`);
        const outDoc = await PDFDocument.create();
        const indices = selectedPages.map((p) => p.pageNum - 1);
        const copied = await outDoc.copyPages(srcDoc, indices);

        copied.forEach((copiedPage, idx) => {
          const card = selectedPages[idx];
          if (card.rotateDeg !== 0) {
            const existingAngle = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((existingAngle + card.rotateDeg) % 360));
          }
          outDoc.addPage(copiedPage);
        });

        setProgress(85);
        const saved = await outDoc.save();
        if (cancelledRef.current) return;
        setSingleBlob(new Blob([new Uint8Array(saved)], { type: 'application/pdf' }));
        setProgress(100);
        setCompletedKey(settingsKey);
      } else {
        const outFiles: SplitFileOutput[] = [];
        for (let i = 0; i < selectedPages.length; i++) {
          if (cancelledRef.current) return;
          const card = selectedPages[i];
          setStatusText(`Splitting page ${card.pageNum} (${i + 1}/${selectedPages.length})...`);

          const singleDoc = await PDFDocument.create();
          const [copiedPage] = await singleDoc.copyPages(srcDoc, [card.pageNum - 1]);
          if (card.rotateDeg !== 0) {
            const existingAngle = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((existingAngle + card.rotateDeg) % 360));
          }
          singleDoc.addPage(copiedPage);

          const saved = await singleDoc.save();
          outFiles.push({
            name: `${base}_page-${String(card.pageNum).padStart(2, '0')}.pdf`,
            blob: new Blob([new Uint8Array(saved)], { type: 'application/pdf' }),
          });
          setProgress(Math.round(((i + 1) / selectedPages.length) * 100));
        }

        if (cancelledRef.current) return;
        setStatusText('Packaging split PDFs into ZIP...');
        const archive = await buildZipBlob(outFiles);
        if (cancelledRef.current) return;
        setSplitFiles(outFiles);
        setZipBlob(archive);
        setCompletedKey(settingsKey);
      }
    } catch (e) {
      if (!cancelledRef.current) {
        setError(e instanceof Error ? e.message : 'PDF split/rotate failed.');
      }
    } finally {
      if (!cancelledRef.current) setProcessing(false);
    }
  };

  const handleReset = () => {
    cancelledRef.current = true;
    setProcessing(false);
    setError('');
    setRangeNote('');
    clearOutputs();
    setPages((prev) => {
      revokeThumbUrls(prev);
      return [];
    });
    setSourceFile(null);
    setRangeDraft('');
  };

  const handleResetSettings = () => {
    setExportMode('single');
    setRangeNote('');
    setPages((prev) => {
      const next = prev.map((p) => ({ ...p, selected: true, rotateDeg: 0 as const }));
      setRangeDraft(formatPageListCompact(next.map((p) => p.pageNum)));
      return next;
    });
  };

  const baseName = sourceFile ? stripExtension(sourceFile.name) : 'document';

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept="application/pdf,.pdf"
          title={inspecting ? 'Rendering PDF page thumbnails...' : 'Drop a PDF file to extract pages, split, or rotate'}
          formatsLabel="PDF"
          maxSizeLabel={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
          disabled={inspecting || processing}
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && pages.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="application/pdf,.pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Selection & Rotate Toolbar */}
          <div className="p-4 rounded-md bg-background border border-border space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
              <div className="space-y-1">
                <label htmlFor="pdf-page-ranges" className="text-xs font-mono text-muted-foreground block">
                  Selected pages (e.g. 1-3, 5, 7)
                </label>
                <input
                  id="pdf-page-ranges"
                  type="text"
                  disabled={processing}
                  value={rangeDraft}
                  onChange={(e) => setRangeDraft(e.target.value)}
                  onBlur={(e) => commitRangeDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRangeDraft(e.currentTarget.value);
                    }
                  }}
                  placeholder={`1-${pages.length}`}
                  className="w-full h-10 px-3 text-xs font-mono bg-card border border-border rounded-md"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={processing}
                  onClick={() => selectAllPages(true)}
                  className="min-h-[40px]"
                >
                  Select all
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={processing}
                  onClick={() => selectAllPages(false)}
                  className="min-h-[40px]"
                >
                  Clear
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={processing}
                  onClick={rotateAll}
                  className="min-h-[40px]"
                >
                  <RotateCw className="w-3.5 h-3.5 mr-1" />
                  Rotate all 90°
                </Button>
              </div>
            </div>
            {rangeNote && (
              <p className="text-xs font-mono text-amber-800 dark:text-amber-300">{rangeNote}</p>
            )}
          </div>

          {/* Page Thumbnail Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[420px] overflow-y-auto p-1">
            {pages.map((p) => (
              <div
                key={p.pageNum}
                className={`rounded-md border p-2.5 flex flex-col gap-2 transition-colors ${
                  p.selected
                    ? 'border-foreground bg-background'
                    : 'border-border bg-secondary/30 opacity-60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => togglePage(p.pageNum)}
                  aria-pressed={p.selected}
                  aria-label={`Page ${p.pageNum} ${p.selected ? 'selected' : 'unselected'}`}
                  className="relative w-full h-36 rounded border border-border bg-white overflow-hidden flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {p.thumbUrl ? (
                    <img
                      src={p.thumbUrl}
                      alt={`Page ${p.pageNum}`}
                      style={{ transform: `rotate(${p.rotateDeg}deg)` }}
                      className="max-h-full max-w-full object-contain transition-transform"
                    />
                  ) : (
                    <span className="text-xs font-mono text-muted-foreground">Page {p.pageNum}</span>
                  )}
                  <span
                    className={`absolute top-1.5 left-1.5 w-5 h-5 rounded flex items-center justify-center border ${
                      p.selected
                        ? 'bg-primary text-primary-foreground border-foreground/20'
                        : 'bg-background/90 text-muted-foreground border-border'
                    }`}
                  >
                    {p.selected && <Check className="w-3.5 h-3.5" />}
                  </span>
                  {p.rotateDeg !== 0 && (
                    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono">
                      {p.rotateDeg}°
                    </span>
                  )}
                </button>

                <div className="flex items-center justify-between gap-1 text-xs font-mono">
                  <span className="font-semibold text-foreground">Page {p.pageNum}</span>
                  <button
                    type="button"
                    aria-label={`Rotate page ${p.pageNum} clockwise`}
                    disabled={processing}
                    onClick={() => rotatePage(p.pageNum)}
                    className="w-8 h-8 inline-flex items-center justify-center rounded border border-border hover:bg-secondary cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Export Mode + Estimate */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                {
                  id: 'single' as const,
                  label: 'Single PDF (Extract / Save Rotated)',
                  hint: 'Combine selected pages into one PDF',
                },
                {
                  id: 'split' as const,
                  label: 'Separate PDFs (1 per page · ZIP)',
                  hint: 'Split each selected page into its own PDF',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={exportMode === opt.id}
                  disabled={processing}
                  onClick={() => setExportMode(opt.id)}
                  className={`min-h-[48px] px-3 py-2 text-left rounded border transition-colors ${
                    exportMode === opt.id
                      ? 'bg-primary text-primary-foreground border-foreground/20'
                      : 'bg-background text-foreground border-border hover:border-foreground/40'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold">{opt.label}</div>
                  <div
                    className={`text-[11px] ${
                      exportMode === opt.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                    }`}
                  >
                    {opt.hint}
                  </div>
                </button>
              ))}
            </div>

            <EstimatePanel
              items={[
                { label: 'Selected pages', value: `${selectedPages.length} of ${pages.length}` },
                {
                  label: 'Rotated pages',
                  value: `${selectedPages.filter((p) => p.rotateDeg !== 0).length}`,
                },
                {
                  label: 'Output',
                  value: exportMode === 'single' ? 'Single PDF' : `${selectedPages.length} PDFs + ZIP`,
                },
                { label: 'Mode', value: 'Lossless vector copy' },
              ]}
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={processing || inspecting || selectedPages.length === 0}
              onClick={handleExport}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Scissors className="w-4 h-4 mr-1.5" />
              {processing
                ? 'Processing PDF...'
                : exportMode === 'single'
                  ? `Export ${selectedPages.length} ${selectedPages.length === 1 ? 'Page' : 'Pages'} PDF`
                  : `Split ${selectedPages.length} ${selectedPages.length === 1 ? 'Page' : 'Pages'} (ZIP)`}
            </Button>
          </div>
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

      {isStale && <StaleResultNotice message="Page selection or rotation changed — export again to update." />}

      {singleBlob && !isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`PDF · ${selectedPages.length} ${selectedPages.length === 1 ? 'page' : 'pages'}`}
            sizeBytes={singleBlob.size}
            onReset={handleReset}
          />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(singleBlob, `${baseName}_edited.pdf`)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download PDF
            </Button>
          </div>
        </div>
      )}

      {zipBlob && splitFiles.length > 0 && !isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
            <span className="text-sm font-semibold text-foreground font-mono">
              {splitFiles.length} split PDFs ready
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={() => downloadBlob(zipBlob, `${baseName}_split_pdfs.zip`)}
                className="min-h-[42px] bg-foreground text-background hover:opacity-90"
              >
                <PackageCheck className="w-4 h-4 mr-1.5" />
                Download All ZIP ({formatBytes(zipBlob.size)})
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleReset} className="min-h-[42px]">
                Process another PDF
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-[240px] overflow-y-auto">
            {splitFiles.map((f) => (
              <div
                key={f.name}
                className="px-3 py-2 rounded border border-border bg-background flex items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate" title={f.name}>
                    {f.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{formatBytes(f.blob.size)}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => downloadBlob(f.blob, f.name)}
                  className="min-h-[34px] shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default SplitPdfTool;
