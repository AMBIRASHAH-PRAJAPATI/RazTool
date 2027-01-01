import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Columns2,
  Download,
  FilePlus2,
  Grid2x2,
  GripVertical,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { ColorPicker } from '@/components/ui/color-picker';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { NumberField } from '@/components/ui/number-field';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { SegmentedControl } from '@/components/ui/segmented';
import { SliderField } from '@/components/ui/slider';
import { toast } from '@/components/ui/toast';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { computeCombinedImageLayout } from '@/lib/imageEnhance';
import {
  canvasToBlob,
  downloadBlob,
  formatExtForMime,
  loadImageElement,
  stripExtension,
  validateImageFile,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import {
  commitReorderStep,
  moveArrayItem,
  undoReorderStep,
  type ReorderHistoryState,
} from '@/lib/pdfPageRanges';
import { useDragReorder } from '@/lib/useDragReorder';
import { useIsMobile } from '@/lib/useIsMobile';
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

interface SplitTile {
  index: number;
  blob: Blob;
  url: string;
}

interface LoadedCombineItem {
  id: string;
  file: File;
  img: HTMLImageElement;
  url: string;
  rotateDeg: 0 | 90 | 180 | 270;
}

function makeCombineId(prefix = 'comb'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function renderCombinedCanvas(
  items: LoadedCombineItem[],
  direction: 'horizontal' | 'vertical',
  gapPct: number,
  bgColor: string,
  maxPreviewEdge?: number
): { canvas: HTMLCanvasElement; gapPx: number; fullW: number; fullH: number } {
  const layout = computeCombinedImageLayout(
    items.map((it) => ({
      width: it.img.naturalWidth,
      height: it.img.naturalHeight,
      rotateDeg: it.rotateDeg,
    })),
    direction,
    gapPct
  );

  const scale =
    maxPreviewEdge && Math.max(layout.fullW, layout.fullH) > maxPreviewEdge
      ? maxPreviewEdge / Math.max(layout.fullW, layout.fullH)
      : 1;

  const canvasW = Math.max(1, Math.round(layout.fullW * scale));
  const canvasH = Math.max(1, Math.round(layout.fullH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvasW, canvasH);

  items.forEach((it, idx) => {
    const placed = layout.placements[idx];
    if (!placed) return;
    const rawW = it.img.naturalWidth * scale;
    const rawH = it.img.naturalHeight * scale;
    const cx = (placed.x + placed.width / 2) * scale;
    const cy = (placed.y + placed.height / 2) * scale;

    ctx.save();
    ctx.translate(cx, cy);
    if (it.rotateDeg !== 0) {
      ctx.rotate((it.rotateDeg * Math.PI) / 180);
    }
    ctx.drawImage(it.img, -rawW / 2, -rawH / 2, rawW, rawH);
    ctx.restore();
  });

  return { canvas, gapPx: layout.gapPx, fullW: layout.fullW, fullH: layout.fullH };
}

const ImageCombineSplitTool = () => {
  const isMobile = useIsMobile();
  const [tab, setTab] = useState<'combine' | 'split'>('combine');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Combine state with bounded Undo history
  const [board, setBoard] = useState<ReorderHistoryState<LoadedCombineItem>>({
    items: [],
    past: [],
  });
  const items = board.items;
  const history = board.past;

  const [direction, setDirection] = useState<'horizontal' | 'vertical'>('horizontal');
  const [gapPct, setGapPct] = useState(0);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/jpeg');
  const [baseMime, setBaseMime] = useState<ImageOutputMime>('image/jpeg');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [combinedBlob, setCombinedBlob] = useState<Blob | null>(null);
  const [combinedUrl, setCombinedUrl] = useState('');
  const [combinedMeta, setCombinedMeta] = useState<{ ext: string; w: number; h: number }>({
    ext: 'jpg',
    w: 0,
    h: 0,
  });
  const [isZipping, setIsZipping] = useState(false);
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const replaceSplitInputRef = useRef<HTMLInputElement | null>(null);
  const combineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [combineEstDims, setCombineEstDims] = useState<{ w: number; h: number } | null>(null);

  // Split state
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPreviewUrl, setSplitPreviewUrl] = useState('');
  const [splitDims, setSplitDims] = useState({ w: 0, h: 0 });
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [tiles, setTiles] = useState<SplitTile[]>([]);

  const combineUrlsRef = useRef<string[]>([]);
  const combinedResultUrlRef = useRef('');
  const splitPreviewUrlRef = useRef('');
  const splitTileUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      combineUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      if (combinedResultUrlRef.current) URL.revokeObjectURL(combinedResultUrlRef.current);
      if (splitPreviewUrlRef.current) URL.revokeObjectURL(splitPreviewUrlRef.current);
      splitTileUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const clearCombineResult = () => {
    if (combinedResultUrlRef.current) {
      URL.revokeObjectURL(combinedResultUrlRef.current);
      combinedResultUrlRef.current = '';
    }
    setCombinedUrl('');
    setCombinedBlob(null);
  };

  const clearCombineAll = () => {
    clearCombineResult();
    combineUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    combineUrlsRef.current = [];
    setBoard({ items: [], past: [] });
  };

  const clearSplitTiles = () => {
    splitTileUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    splitTileUrlsRef.current = [];
    setTiles([]);
  };

  const handleResetSplit = () => {
    if (splitPreviewUrlRef.current) {
      URL.revokeObjectURL(splitPreviewUrlRef.current);
      splitPreviewUrlRef.current = '';
    }
    clearSplitTiles();
    setSplitPreviewUrl('');
    setSplitFile(null);
  };

  const commitItems = (updater: (prev: LoadedCombineItem[]) => LoadedCombineItem[]) => {
    clearCombineResult();
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(isProcessing, (from, to) => {
    setError('');
    commitItems((prev) => moveArrayItem(prev, from, to));
  });

  const handleAddCombineFiles = async (fileArr: File[]) => {
    if (fileArr.length === 0) return;
    setError('');
    for (const f of fileArr) {
      const err = validateImageFile(f);
      if (err) {
        setError(err);
        return;
      }
    }

    const loadedNext: LoadedCombineItem[] = [];
    try {
      for (const f of fileArr) {
        const { img, url } = await loadImageElement(f);
        loadedNext.push({ id: makeCombineId(), file: f, img, url, rotateDeg: 0 });
      }
      combineUrlsRef.current.push(...loadedNext.map((it) => it.url));
      if (items.length === 0) {
        const allJpg = fileArr.every((f) => f.type === 'image/jpeg' || /\.jpe?g$/i.test(f.name));
        const nextMime: ImageOutputMime = allJpg ? 'image/jpeg' : 'image/png';
        setOutputMime(nextMime);
        setBaseMime(nextMime);
      }
      commitItems((prev) => [...prev, ...loadedNext]);
    } catch (e) {
      loadedNext.forEach((it) => URL.revokeObjectURL(it.url));
      setError(e instanceof Error ? e.message : 'Failed to load one of the images.');
    }
  };

  const moveItem = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    commitItems((prev) => moveArrayItem(prev, idx, target));
  };

  const rotateItem = (idx: number) => {
    commitItems((prev) =>
      prev.map((it, i) =>
        i === idx
          ? { ...it, rotateDeg: ((it.rotateDeg + 90) % 360) as LoadedCombineItem['rotateDeg'] }
          : it
      )
    );
  };

  const removeItem = (idx: number) => {
    commitItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUndo = () => {
    if (history.length === 0 || isProcessing) return;
    clearCombineResult();
    setBoard((prev) => undoReorderStep(prev));
  };

  const handleReverseOrder = () => {
    if (items.length < 2 || isProcessing) return;
    commitItems((prev) => [...prev].reverse());
  };

  useEffect(() => {
    const canvas = combineCanvasRef.current;
    if (!canvas || items.length === 0 || tab !== 'combine') {
      setCombineEstDims(null);
      return;
    }
    try {
      const rendered = renderCombinedCanvas(items, direction, gapPct, bgColor, 720);
      setCombineEstDims({ w: rendered.fullW, h: rendered.fullH });
      canvas.width = rendered.canvas.width;
      canvas.height = rendered.canvas.height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(rendered.canvas, 0, 0);
    } catch {
      // Ignore transient canvas errors during state updates.
    }
  }, [items, direction, gapPct, bgColor, tab]);

  const handleCombine = async () => {
    if (items.length < 2) {
      setError('Add at least 2 images to combine.');
      return;
    }
    setError('');
    setIsProcessing(true);
    clearCombineResult();
    try {
      const rendered = renderCombinedCanvas(items, direction, gapPct, bgColor);
      const blob = await canvasToBlob(rendered.canvas, outputMime, 0.92);
      const nextUrl = URL.createObjectURL(blob);
      combinedResultUrlRef.current = nextUrl;
      setCombinedBlob(blob);
      setCombinedMeta({
        ext: formatExtForMime(outputMime),
        w: rendered.fullW,
        h: rendered.fullH,
      });
      setCombinedUrl(nextUrl);
      toast.success('Combined image ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Combine failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSplitFileSelected = async (file: File) => {
    clearSplitTiles();
    setError('');
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    try {
      const { img, url } = await loadImageElement(file);
      if (splitPreviewUrlRef.current) URL.revokeObjectURL(splitPreviewUrlRef.current);
      splitPreviewUrlRef.current = url;
      setSplitFile(file);
      setSplitPreviewUrl(url);
      setSplitDims({ w: img.naturalWidth, h: img.naturalHeight });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load image.');
    }
  };

  const handleSplit = async () => {
    if (!splitFile) return;
    setError('');
    setIsProcessing(true);
    clearSplitTiles();
    let tempUrl = '';
    try {
      const { img, url } = await loadImageElement(splitFile);
      tempUrl = url;
      const tileW = Math.max(1, Math.floor(img.naturalWidth / cols));
      const tileH = Math.max(1, Math.floor(img.naturalHeight / rows));
      const nextTiles: SplitTile[] = [];
      let index = 1;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const canvas = document.createElement('canvas');
          canvas.width = tileW;
          canvas.height = tileH;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable.');
          ctx.drawImage(img, c * tileW, r * tileH, tileW, tileH, 0, 0, tileW, tileH);
          const blob = await canvasToBlob(canvas, 'image/png');
          const tileUrl = URL.createObjectURL(blob);
          splitTileUrlsRef.current.push(tileUrl);
          nextTiles.push({ index: index++, blob, url: tileUrl });
        }
      }
      setTiles(nextTiles);
      toast.success(`Split into ${nextTiles.length} tiles`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Split failed.');
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      setIsProcessing(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (!splitFile || tiles.length === 0) return;
    setIsZipping(true);
    setError('');
    try {
      const base = stripExtension(splitFile.name);
      const zipBlob = await buildZipBlob(
        tiles.map((t) => ({ name: `${base}_tile_${t.index}.png`, blob: t.blob }))
      );
      downloadBlob(zipBlob, `${base}_tiles_${rows}x${cols}.zip`);
      toast.success('ZIP download started');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not build ZIP archive.');
    } finally {
      setIsZipping(false);
    }
  };

  const totalTiles = rows * cols;
  const computedGapPx =
    items.length > 0 && gapPct > 0
      ? computeCombinedImageLayout(
          items.map((it) => ({
            width: it.img.naturalWidth,
            height: it.img.naturalHeight,
            rotateDeg: it.rotateDeg,
          })),
          direction,
          gapPct
        ).gapPx
      : 0;

  const combineModifiedCount =
    (gapPct > 0 ? 1 : 0) +
    (bgColor.toLowerCase() !== '#ffffff' ? 1 : 0) +
    (outputMime !== baseMime ? 1 : 0);

  const combineCustomizeFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <SliderField
          label="Gap between images"
          value={gapPct}
          min={0}
          max={10}
          step={0.5}
          formatValue={(val) => `${val}%${computedGapPx > 0 ? ` (${computedGapPx}px)` : ''}`}
          onValueChange={(val) => {
            clearCombineResult();
            setGapPct(val);
          }}
        />
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-foreground block">Background fill</span>
          <ColorPicker
            value={bgColor}
            ariaLabel="Background fill color"
            onValueChange={(hex) => {
              clearCombineResult();
              setBgColor(hex);
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={outputMime}
          ariaLabel="Output format"
          size="sm"
          onValueChange={(val) => {
            clearCombineResult();
            setOutputMime(val as ImageOutputMime);
          }}
          options={[
            { value: 'image/jpeg', label: 'JPG' },
            { value: 'image/png', label: 'PNG' },
            { value: 'image/webp', label: 'WEBP' },
          ]}
        />
        {combineModifiedCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              clearCombineResult();
              setGapPct(0);
              setBgColor('#ffffff');
              setOutputMime('image/jpeg');
            }}
          >
            Reset defaults
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={addInputRef}
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
        onChange={(e) => {
          const picked = e.target.files ? Array.from(e.target.files) : [];
          void handleAddCombineFiles(picked);
          e.target.value = '';
        }}
        className="sr-only"
      />
      <input
        ref={replaceSplitInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleSplitFileSelected(f);
          e.target.value = '';
        }}
      />

      <SegmentedControl
        value={tab}
        ariaLabel="Mode"
        onValueChange={(v) => {
          setTab(v as 'combine' | 'split');
          setError('');
        }}
        options={[
          {
            value: 'combine',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Columns2 className="size-3.5" />
                Combine
              </span>
            ),
          },
          {
            value: 'split',
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Grid2x2 className="size-3.5" />
                Split Grid
              </span>
            ),
          },
        ]}
      />

      {tab === 'combine' ? (
        items.length === 0 ? (
          <div className="space-y-3">
            <FileDropzone
              kind="image"
              multiple
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
              title="Add 2 or more images to stitch together"
              formatsHint="PNG, JPG, WebP, GIF"
              limitHint="Max 50 MB each"
              onFiles={(files) => void handleAddCombineFiles(files)}
            />
            {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
          </div>
        ) : (
          <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
            <div
              inert={isProcessing || undefined}
              aria-hidden={isProcessing || undefined}
              className="divide-y divide-border-subtle"
            >
              {/* Combine Header Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial">
                  <div className="min-w-0">
                    <p className="font-mono text-xs sm:text-sm font-semibold text-foreground tabular-nums">
                      {items.length} {items.length === 1 ? 'image' : 'images'}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums truncate">
                      {combineEstDims ? `${combineEstDims.w}×${combineEstDims.h}` : '—'} · {direction === 'horizontal' ? 'Side-by-side' : 'Stacked'} · {formatExtForMime(outputMime).toUpperCase()}
                    </p>
                  </div>
                  <HelpTooltip
                    label="Ordering and rotating images"
                    text="Drag items to reorder, rotate individual images 90 degrees, or reverse the sequence before stitching."
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 w-full sm:w-auto sm:justify-end">
                  <div className="flex items-center gap-0.5 sm:gap-1">
                    <ActionTooltip label="Add images">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Add images"
                        disabled={isProcessing}
                        onClick={() => addInputRef.current?.click()}
                      >
                        <FilePlus2 className="size-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Undo last change">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Undo last change"
                        disabled={isProcessing || history.length === 0}
                        onClick={handleUndo}
                      >
                        <Undo2 className="size-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Reverse image order">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Reverse image order"
                        disabled={isProcessing || items.length < 2}
                        onClick={handleReverseOrder}
                      >
                        <ArrowUpDown className="size-4" />
                      </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Clear all images">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Clear all images"
                        disabled={isProcessing}
                        onClick={clearCombineAll}
                        className="text-muted-foreground hover:text-destructive-ink"
                      >
                        <RotateCcw className="size-4" />
                      </Button>
                    </ActionTooltip>
                  </div>

                  <CustomizeToggle
                    open={customizeOpen}
                    onToggle={() => setCustomizeOpen((v) => !v)}
                    controlsId="img-combine-customize"
                    modifiedCount={combineModifiedCount}
                  />

                  {combinedBlob && combinedUrl ? (
                    <Button
                      type="button"
                      onClick={() => {
                        downloadBlob(combinedBlob, `combined_${items.length}.${combinedMeta.ext}`);
                        toast.success('Download started');
                      }}
                      className="w-full sm:w-auto sm:min-w-[144px]"
                    >
                      <CheckCircle2 className="size-4" />
                      Download {combinedMeta.ext.toUpperCase()}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      loading={isProcessing}
                      disabled={isProcessing || items.length < 2}
                      onClick={handleCombine}
                      className="w-full sm:w-auto sm:min-w-[144px]"
                    >
                      {!isProcessing && <Columns2 className="size-4" />}
                      Combine
                    </Button>
                  )}
                </div>
              </div>

              {!isMobile && (
                <CollapsiblePanel open={customizeOpen} id="img-combine-customize">
                  <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                    {combineCustomizeFields}
                  </div>
                </CollapsiblePanel>
              )}
              {isMobile && (
                <AppDrawer
                  open={customizeOpen}
                  onOpenChange={setCustomizeOpen}
                  title="Customize combine"
                  description="Gap, background fill color, and output format."
                >
                  {combineCustomizeFields}
                </AppDrawer>
              )}

              <div className="p-4 sm:p-5 space-y-4">
                <SegmentedControl
                  value={direction}
                  ariaLabel="Combine direction"
                  size="sm"
                  onValueChange={(d) => {
                    clearCombineResult();
                    setDirection(d as 'horizontal' | 'vertical');
                  }}
                  options={[
                    { value: 'horizontal', label: 'Horizontal' },
                    { value: 'vertical', label: 'Vertical' },
                  ]}
                />

                {/* Hairline-divided reorder list (no nested boxes, clean mobile row stack) */}
                <ul className="divide-y divide-border-subtle border-y border-border-subtle">
                  {items.map((it, idx) => {
                    const isDragSource = dragIdx === idx;
                    const isDragTarget = dragOverIdx === idx && dragIdx !== idx;
                    const swapped = it.rotateDeg === 90 || it.rotateDeg === 270;
                    const displayW = swapped ? it.img.naturalHeight : it.img.naturalWidth;
                    const displayH = swapped ? it.img.naturalWidth : it.img.naturalHeight;

                    return (
                      <li
                        key={it.id}
                        {...getItemDragProps(idx)}
                        className={`relative py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                          isDragTarget ? 'bg-primary-soft/50' : ''
                        } ${isDragSource ? 'opacity-50' : ''}`}
                      >
                        <button
                          type="button"
                          disabled={isProcessing}
                          aria-label={`Remove ${it.file.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeItem(idx);
                          }}
                          className="absolute top-2.5 right-0 sm:top-1/2 sm:-translate-y-1/2 size-7 rounded-full text-muted-foreground hover:text-destructive-ink hover:bg-destructive/10 flex items-center justify-center transition-colors disabled:opacity-40"
                        >
                          <X className="size-4" />
                        </button>

                        <div className="min-w-0 flex-1 flex items-center gap-2.5 pr-9 sm:pr-0">
                          <GripVertical
                            className="size-4 text-muted-foreground cursor-grab shrink-0"
                            aria-hidden="true"
                          />
                          <span className="font-mono text-[11px] font-medium text-muted-foreground tabular-nums w-5 text-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="size-11 rounded border border-border-subtle bg-surface-sunken overflow-hidden flex items-center justify-center shrink-0">
                            <img
                              src={it.url}
                              alt=""
                              draggable={false}
                              style={{ transform: `rotate(${it.rotateDeg}deg)` }}
                              className="w-full h-full object-contain pointer-events-none transition-transform"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-mono font-medium text-foreground truncate" title={it.file.name}>
                              {it.file.name}
                            </p>
                            <p className="text-[11px] font-mono text-muted-foreground tabular-nums">
                              {formatBytes(it.file.size)} · {displayW}×{displayH}
                              {it.rotateDeg !== 0 ? ` · ${it.rotateDeg}°` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-1 border-t border-border-subtle pt-1.5 sm:border-t-0 sm:pt-0 sm:mr-9 shrink-0">
                          <ActionTooltip label="Rotate 90°">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Rotate ${it.file.name} 90 degrees`}
                              disabled={isProcessing}
                              onClick={() => rotateItem(idx)}
                            >
                              <RotateCw className="size-4" />
                            </Button>
                          </ActionTooltip>
                          <ActionTooltip label="Move up">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Move ${it.file.name} up`}
                              disabled={isProcessing || idx === 0}
                              onClick={() => moveItem(idx, -1)}
                            >
                              <ArrowUp className="size-4" />
                            </Button>
                          </ActionTooltip>
                          <ActionTooltip label="Move down">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Move ${it.file.name} down`}
                              disabled={isProcessing || idx === items.length - 1}
                              onClick={() => moveItem(idx, 1)}
                            >
                              <ArrowDown className="size-4" />
                            </Button>
                          </ActionTooltip>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="rounded-lg bg-surface-sunken p-4 flex justify-center">
                  <canvas
                    ref={combineCanvasRef}
                    aria-label="Combined arrangement live preview"
                    className="max-h-[260px] max-w-full w-auto h-auto rounded border border-border-subtle shadow-sm"
                  />
                </div>

                {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
              </div>
            </div>

            {combinedBlob && combinedUrl && (
              <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                      <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M5 13l4 4L19 7"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="rb-check-path"
                        />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">Ready to download</p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums truncate">
                        combined_{items.length}.{combinedMeta.ext} · {formatBytes(combinedBlob.size)} · {combinedMeta.w}×{combinedMeta.h}
                      </p>
                    </div>
                  </div>
                  <ActionTooltip label={`Download ${combinedMeta.ext.toUpperCase()}`}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label={`Download ${combinedMeta.ext.toUpperCase()}`}
                      onClick={() => {
                        downloadBlob(combinedBlob, `combined_${items.length}.${combinedMeta.ext}`);
                        toast.success('Download started');
                      }}
                      className="shrink-0"
                    >
                      <Download className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                  <img
                    src={combinedUrl}
                    alt="Combined output"
                    className="max-h-[260px] w-auto rounded border border-border-subtle object-contain"
                  />
                </div>
              </div>
            )}

            <ProcessingStageOverlay
              open={isProcessing}
              title="Combining images…"
              progress={null}
              stage="process"
              detail="Stitching images onto a single canvas locally"
            />
          </div>
        )
      ) : !splitFile ? (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
            title="Drop an image to split into a grid"
            formatsHint="PNG, JPG, WebP, GIF"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleSplitFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      ) : (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={isProcessing || undefined}
            aria-hidden={isProcessing || undefined}
            className="divide-y divide-border-subtle"
          >
            {/* Split Header Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={splitFile.name}>
                  {splitFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(splitFile.size)} · {splitDims.w}×{splitDims.h} · {rows}×{cols} ({totalTiles} tiles)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                <div className="flex items-center gap-1">
                  <ActionTooltip label="Replace image">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Replace image"
                      disabled={isProcessing}
                      onClick={() => replaceSplitInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={isProcessing}
                      onClick={handleResetSplit}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                {tiles.length > 0 ? (
                  <Button
                    type="button"
                    loading={isZipping}
                    disabled={isZipping}
                    onClick={handleDownloadAllZip}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isZipping && <CheckCircle2 className="size-4" />}
                    Download ZIP
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={isProcessing}
                    disabled={isProcessing}
                    onClick={handleSplit}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <Grid2x2 className="size-4" />}
                    Split ({totalTiles} tiles)
                  </Button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-end gap-4">
                <div className="space-y-1">
                  <label htmlFor="split-rows" className="text-xs font-semibold text-foreground block">
                    Rows
                  </label>
                  <NumberField
                    id="split-rows"
                    ariaLabel="Number of rows (1 to 6)"
                    value={rows}
                    min={1}
                    max={6}
                    step={1}
                    onValueChange={(val) => {
                      clearSplitTiles();
                      setRows(Math.max(1, Math.min(6, val)));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="split-cols" className="text-xs font-semibold text-foreground block">
                    Columns
                  </label>
                  <NumberField
                    id="split-cols"
                    ariaLabel="Number of columns (1 to 6)"
                    value={cols}
                    min={1}
                    max={6}
                    step={1}
                    onValueChange={(val) => {
                      clearSplitTiles();
                      setCols(Math.max(1, Math.min(6, val)));
                    }}
                  />
                </div>
                <p className="col-span-2 sm:pb-2.5 font-mono text-xs text-muted-foreground tabular-nums">
                  Tile size:{' '}
                  <strong className="text-foreground">
                    {Math.max(1, Math.floor(splitDims.w / cols))}×{Math.max(1, Math.floor(splitDims.h / rows))}
                  </strong>{' '}
                  px · {totalTiles} PNG{totalTiles > 1 ? 's' : ''}
                </p>
              </div>

              {splitPreviewUrl && (
                <div className="flex justify-center bg-surface-sunken rounded-lg p-4">
                  <div className="relative inline-block max-w-full overflow-hidden rounded border border-border-subtle">
                    <img
                      src={splitPreviewUrl}
                      alt="Split grid preview"
                      className="max-h-[320px] max-w-full w-auto block"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 grid pointer-events-none"
                      style={{
                        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                      }}
                    >
                      {Array.from({ length: totalTiles }).map((_, idx) => (
                        <div
                          key={idx}
                          className="border border-dashed border-white/95 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.45)] flex items-center justify-center"
                        >
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-black/65 text-white tabular-nums">
                            {idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {tiles.length > 0 && (
            <div className="px-4 py-4 sm:px-5 space-y-3 bg-card animate-rb-fade-in">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="inline-flex size-8 items-center justify-center rounded-full bg-success-soft text-success-ink shrink-0">
                    <svg className="size-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="rb-check-path"
                      />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ready to download</p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums">
                      {tiles.length} PNG {tiles.length === 1 ? 'tile' : 'tiles'}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download all (${tiles.length} PNGs as ZIP)`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Download all tiles as ZIP"
                    disabled={isZipping}
                    onClick={handleDownloadAllZip}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {tiles.map((t) => (
                  <div key={t.index} className="space-y-1.5">
                    <div className="relative rounded-lg bg-surface-sunken p-2 flex items-center justify-center">
                      <img
                        src={t.url}
                        alt={`Tile ${t.index}`}
                        className="w-full h-24 object-contain rounded"
                      />
                      <ActionTooltip label={`Download tile ${t.index}`}>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          aria-label={`Download tile ${t.index}`}
                          onClick={() => {
                            downloadBlob(t.blob, `${stripExtension(splitFile.name)}_tile_${t.index}.png`);
                            toast.success(`Tile ${t.index} download started`);
                          }}
                          className="absolute top-1.5 right-1.5 size-8 bg-card/95"
                        >
                          <Download className="size-3.5" />
                        </Button>
                      </ActionTooltip>
                    </div>
                    <p className="text-center font-mono text-[11px] text-muted-foreground tabular-nums">
                      Tile {t.index}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Splitting image…"
            progress={null}
            stage="process"
            detail={`Cutting into ${rows}×${cols} grid locally`}
          />
        </div>
      )}
    </div>
  );
};

export default ImageCombineSplitTool;
