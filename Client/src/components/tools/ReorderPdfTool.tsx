import { useEffect, useRef, useState } from 'react';
import { triggerDownload } from '@/lib/utils';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Copy,
  Download,
  FlipHorizontal2,
  GripVertical,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stripExtension } from '@/lib/imageUtils';
import { MAX_PDF_PAGES, renderPdfThumbnails, validatePdfFile } from '@/lib/pdfJsLoader';
import { moveArrayItem, swapArrayItems } from '@/lib/pdfPageRanges';
import { useToolJob } from '@/lib/useToolJob';
import { PdfOutputPreview } from './PdfPreviewBar';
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

interface ReorderCard {
  id: string;
  origPageNum: number;
  rotateDeg: 0 | 90 | 180 | 270;
  thumbUrl: string;
}

const ReorderPdfTool = () => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [cards, setCards] = useState<ReorderCard[]>([]);
  const [originalCount, setOriginalCount] = useState(0);
  const [thumbUrlsToRevoke, setThumbUrlsToRevoke] = useState<string[]>([]);

  const [swapPickIdx, setSwapPickIdx] = useState<number | null>(null);
  const [swapStatus, setSwapStatus] = useState('');
  const [swapPosA, setSwapPosA] = useState('1');
  const [swapPosB, setSwapPosB] = useState('2');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const [inspecting, setInspecting] = useState(false);
  const loadSeqRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  urlsRef.current = thumbUrlsToRevoke;

  const job = useToolJob<{ pageCount: number }>();

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const orderKey = cards.map((c) => `${c.origPageNum}:${c.rotateDeg}`).join(',');
  const settingsKey = sourceFile ? `${sourceFile.name}:${sourceFile.size}:${orderKey}` : '';

  useEffect(() => {
    job.syncSettingsKey(settingsKey);
  }, [job.syncSettingsKey, settingsKey]);

  const handleFileSelected = async (file: File) => {
    const err = validatePdfFile(file);
    if (err) {
      job.setError(`"${file.name}": ${err}`);
      return;
    }

    const mySeq = ++loadSeqRef.current;
    job.setError('');
    setSwapStatus('');
    setSwapPickIdx(null);
    setInspecting(true);

    try {
      const thumbs = await renderPdfThumbnails(
        file,
        240,
        () => loadSeqRef.current !== mySeq
      );
      if (loadSeqRef.current !== mySeq) return;

      const nextCards: ReorderCard[] = thumbs.map((t) => ({
        id: `p_${t.pageNum}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        origPageNum: t.pageNum,
        rotateDeg: 0,
        thumbUrl: t.thumbUrl,
      }));
      const nextUrls = thumbs.map((t) => t.thumbUrl).filter(Boolean);

      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      job.clearResult();
      setThumbUrlsToRevoke(nextUrls);
      setSourceFile(file);
      setOriginalCount(nextCards.length);
      setCards(nextCards);
      setSwapPosA('1');
      setSwapPosB(nextCards.length > 1 ? '2' : '1');
    } catch (e) {
      if (loadSeqRef.current === mySeq) {
        job.setError(
          e instanceof Error
            ? `"${file.name}": Could not open PDF (${e.message}). Encrypted PDFs are not supported.`
            : `"${file.name}": Failed to load PDF.`
        );
      }
    } finally {
      if (loadSeqRef.current === mySeq) setInspecting(false);
    }
  };

  const handleSwapClick = (idx: number) => {
    if (swapPickIdx === null) {
      setSwapPickIdx(idx);
      setSwapStatus(`Selected position ${idx + 1} (Page ${cards[idx].origPageNum}) — click another page to swap`);
      return;
    }
    if (swapPickIdx === idx) {
      setSwapPickIdx(null);
      setSwapStatus('');
      return;
    }
    const pageA = cards[swapPickIdx];
    const pageB = cards[idx];
    setCards((prev) => swapArrayItems(prev, swapPickIdx, idx));
    setSwapPickIdx(null);
    setSwapStatus(
      `Swapped pos ${swapPickIdx + 1} (Page ${pageA.origPageNum}) ↔ pos ${idx + 1} (Page ${pageB.origPageNum})`
    );
  };

  const handleSwapPositions = () => {
    const a = parseInt(swapPosA, 10);
    const b = parseInt(swapPosB, 10);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < 1 || a > cards.length || b > cards.length) {
      setSwapStatus(`Enter valid positions between 1 and ${cards.length}.`);
      return;
    }
    if (a === b) {
      setSwapStatus('Choose two different positions to swap.');
      return;
    }
    setCards((prev) => swapArrayItems(prev, a - 1, b - 1));
    setSwapPickIdx(null);
    setSwapStatus(`Swapped position ${a} ↔ position ${b}`);
  };

  const handleMove = (from: number, delta: -1 | 1) => {
    const to = from + delta;
    if (to < 0 || to >= cards.length) return;
    setCards((prev) => moveArrayItem(prev, from, to));
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleRotate = (idx: number) => {
    setCards((prev) =>
      prev.map((c, i) =>
        i === idx
          ? { ...c, rotateDeg: ((c.rotateDeg + 90) % 360) as ReorderCard['rotateDeg'] }
          : c
      )
    );
  };

  const handleDuplicate = (idx: number) => {
    setCards((prev) => {
      const copy = [...prev];
      const item = copy[idx];
      copy.splice(idx + 1, 0, {
        ...item,
        id: `dup_${item.origPageNum}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
      });
      return copy;
    });
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleRemove = (idx: number) => {
    if (cards.length <= 1) {
      setSwapStatus('Keep at least 1 page in the PDF.');
      return;
    }
    setCards((prev) => prev.filter((_, i) => i !== idx));
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleReverseAll = () => {
    setCards((prev) => [...prev].reverse());
    setSwapPickIdx(null);
    setSwapStatus('Reversed all page positions.');
  };

  const handleResetSettings = () => {
    if (originalCount === 0) return;
    const origMap = new Map<number, string>();
    cards.forEach((c) => {
      if (!origMap.has(c.origPageNum)) origMap.set(c.origPageNum, c.thumbUrl);
    });
    const rebuilt: ReorderCard[] = [];
    for (let p = 1; p <= originalCount; p++) {
      rebuilt.push({
        id: `reset_${p}_${Date.now()}`,
        origPageNum: p,
        rotateDeg: 0,
        thumbUrl: origMap.get(p) ?? '',
      });
    }
    setCards(rebuilt);
    setSwapPickIdx(null);
    setSwapStatus('Restored original page order.');
  };

  const handleReset = () => {
    job.clearResult();
    job.setError('');
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    setThumbUrlsToRevoke([]);
    setCards([]);
    setSourceFile(null);
    setOriginalCount(0);
    setSwapPickIdx(null);
    setSwapStatus('');
  };

  const handleExport = async () => {
    if (!sourceFile || cards.length === 0) return;
    const base = stripExtension(sourceFile.name);

    await job.runJob({
      settingsKey,
      ext: 'pdf',
      formatLabel: `PDF · ${cards.length} ${cards.length === 1 ? 'page' : 'pages'}`,
      filename: `${base}_reordered.pdf`,
      verifyKind: 'pdf',
      meta: { pageCount: cards.length },
      execute: async ({ setStatus, setProgress }) => {
        setStatus('Copying PDF pages in new order...');
        const { PDFDocument, degrees } = await import('pdf-lib');
        const srcDoc = await PDFDocument.load(await sourceFile.arrayBuffer());
        const outDoc = await PDFDocument.create();

        for (let i = 0; i < cards.length; i++) {
          const item = cards[i];
          const [copiedPage] = await outDoc.copyPages(srcDoc, [item.origPageNum - 1]);
          if (item.rotateDeg !== 0) {
            const cur = copiedPage.getRotation().angle;
            copiedPage.setRotation(degrees((cur + item.rotateDeg) % 360));
          }
          outDoc.addPage(copiedPage);
          setProgress(Math.round(((i + 1) / cards.length) * 90));
        }

        setStatus('Saving reordered PDF...');
        const saved = await outDoc.save();
        setProgress(100);
        return new Blob([new Uint8Array(saved)], { type: 'application/pdf' });
      },
    });
  };

  const handleDownload = () => {
    if (!job.snapshot || job.isStale) return;
    triggerDownload(job.snapshot.url, job.snapshot.filename);
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="pdf"
          accept="application/pdf,.pdf"
          title={inspecting ? 'Rendering PDF pages locally...' : 'Drop a PDF file to swap, drag, reverse, or delete pages'}
          formatsLabel="PDF"
          maxSizeLabel={`Max 50 MB · up to ${MAX_PDF_PAGES} pages`}
          disabled={inspecting || job.processing}
          onFileSelected={handleFileSelected}
        />
      )}

      {!sourceFile && job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}

      {sourceFile && cards.length > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${cards.length} ${cards.length === 1 ? 'page' : 'pages'}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="application/pdf,.pdf"
            onFileSelected={handleFileSelected}
          />

          {/* Quick Swap & Reverse Toolbar */}
          <div className="p-4 rounded-md bg-background border border-border space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <label htmlFor="swap-pos-a" className="text-[11px] font-mono text-muted-foreground block">
                    Position A
                  </label>
                  <input
                    id="swap-pos-a"
                    type="number"
                    min={1}
                    max={cards.length}
                    value={swapPosA}
                    disabled={job.processing}
                    onChange={(e) => setSwapPosA(e.target.value)}
                    className="w-20 h-10 px-2.5 text-xs font-mono bg-card border border-border rounded-md"
                  />
                </div>
                <span className="h-10 inline-flex items-center text-muted-foreground">
                  <ArrowLeftRight className="w-4 h-4" />
                </span>
                <div className="space-y-1">
                  <label htmlFor="swap-pos-b" className="text-[11px] font-mono text-muted-foreground block">
                    Position B
                  </label>
                  <input
                    id="swap-pos-b"
                    type="number"
                    min={1}
                    max={cards.length}
                    value={swapPosB}
                    disabled={job.processing}
                    onChange={(e) => setSwapPosB(e.target.value)}
                    className="w-20 h-10 px-2.5 text-xs font-mono bg-card border border-border rounded-md"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={job.processing || cards.length < 2}
                  onClick={handleSwapPositions}
                  className="h-10"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 mr-1.5" />
                  Swap Pages
                </Button>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={job.processing || cards.length < 2}
                onClick={handleReverseAll}
                className="h-10"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5 mr-1.5" />
                Reverse Order
              </Button>
            </div>

            <p className="text-[11px] font-mono text-muted-foreground">
              {swapStatus || 'Drag cards to reorder, or click Swap on any two pages to swap their positions.'}
            </p>
          </div>

          {/* Draggable / Swappable Thumbnail Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[440px] overflow-y-auto p-1">
            {cards.map((card, idx) => {
              const isSwapSource = swapPickIdx === idx;
              return (
                <div
                  key={card.id}
                  draggable={!job.processing}
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null && dragIdx !== idx) {
                      setCards((prev) => moveArrayItem(prev, dragIdx, idx));
                      setSwapPickIdx(null);
                      setSwapStatus(`Moved pos ${dragIdx + 1} → pos ${idx + 1}`);
                    }
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={`rounded-md border p-2.5 flex flex-col gap-2 bg-background transition-all ${
                    isSwapSource
                      ? 'border-primary ring-2 ring-primary/40'
                      : dragIdx === idx
                        ? 'opacity-50 border-foreground'
                        : 'border-border'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-mono">
                    <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                      <GripVertical className="w-3.5 h-3.5 text-muted-foreground cursor-grab" />
                      <span>Pos {idx + 1}</span>
                    </span>
                    <span className="text-muted-foreground">
                      {card.origPageNum !== idx + 1 ? `(Orig p.${card.origPageNum})` : `Page ${card.origPageNum}`}
                    </span>
                  </div>

                  <div className="relative w-full h-36 rounded border border-border bg-white overflow-hidden flex items-center justify-center">
                    {card.thumbUrl ? (
                      <img
                        src={card.thumbUrl}
                        alt={`Position ${idx + 1} (Original page ${card.origPageNum})`}
                        draggable={false}
                        style={{ transform: `rotate(${card.rotateDeg}deg)` }}
                        className="max-h-full max-w-full object-contain pointer-events-none transition-transform"
                      />
                    ) : (
                      <span className="text-xs font-mono text-muted-foreground">Page {card.origPageNum}</span>
                    )}
                    {card.rotateDeg !== 0 && (
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-mono">
                        {card.rotateDeg}°
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-5 gap-1">
                    <button
                      type="button"
                      title="Move earlier"
                      aria-label={`Move position ${idx + 1} earlier`}
                      disabled={job.processing || idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      className="h-8 inline-flex items-center justify-center rounded border border-border hover:bg-secondary disabled:opacity-30"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Swap with another page"
                      aria-pressed={isSwapSource}
                      aria-label={`Swap position ${idx + 1}`}
                      disabled={job.processing || cards.length < 2}
                      onClick={() => handleSwapClick(idx)}
                      className={`h-8 inline-flex items-center justify-center rounded border transition-colors ${
                        isSwapSource
                          ? 'bg-primary text-primary-foreground border-foreground/20'
                          : 'border-border hover:bg-secondary'
                      }`}
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Rotate 90°"
                      aria-label={`Rotate position ${idx + 1} clockwise`}
                      disabled={job.processing}
                      onClick={() => handleRotate(idx)}
                      className="h-8 inline-flex items-center justify-center rounded border border-border hover:bg-secondary"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Duplicate page"
                      aria-label={`Duplicate position ${idx + 1}`}
                      disabled={job.processing}
                      onClick={() => handleDuplicate(idx)}
                      className="h-8 inline-flex items-center justify-center rounded border border-border hover:bg-secondary"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Remove page"
                      aria-label={`Remove position ${idx + 1}`}
                      disabled={job.processing || cards.length <= 1}
                      onClick={() => handleRemove(idx)}
                      className="h-8 inline-flex items-center justify-center rounded border border-border hover:bg-destructive/10 text-destructive disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Move later"
                      aria-label={`Move position ${idx + 1} later`}
                      disabled={job.processing || idx === cards.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      className="col-span-5 h-7 inline-flex items-center justify-center gap-1 rounded border border-border text-[10px] font-mono text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-30"
                    >
                      <span>Move forward</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <EstimatePanel
            items={[
              { label: 'Output pages', value: `${cards.length}` },
              { label: 'Original pages', value: `${originalCount}` },
              {
                label: 'Rotated',
                value: `${cards.filter((c) => c.rotateDeg !== 0).length}`,
              },
              { label: 'Mode', value: 'Lossless vector copy' },
            ]}
          />

          <div className="flex justify-end">
            <Button
              type="button"
              disabled={job.processing || inspecting}
              onClick={handleExport}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <ArrowLeftRight className="w-4 h-4 mr-1.5" />
              {job.processing ? 'Saving PDF...' : `Save Reordered PDF (${cards.length}p)`}
            </Button>
          </div>
          {job.error && <ToolErrorBanner message={job.error} onRetry={() => job.setError('')} />}
        </div>
      )}

      {job.processing && (
        <ProcessingStatusBar
          status={job.statusText}
          progress={job.progress}
          onCancel={() => job.cancel()}
        />
      )}

      {job.snapshot && job.isStale && (
        <StaleResultNotice message="Page order changed — save again to generate an updated PDF." />
      )}

      {job.snapshot && !job.isStale && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={job.snapshot.formatLabel}
            sizeBytes={job.snapshot.size}
            onReset={handleReset}
          />
          <PdfOutputPreview blob={job.snapshot.blob} label="Reordered PDF preview" />
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleDownload}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download Reordered PDF
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReorderPdfTool;
