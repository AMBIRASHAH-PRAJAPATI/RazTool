import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Columns2,
  Download,
  Grid2x2,
  GripVertical,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/select';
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
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  ImageFileHeader,
  MediaDropzone,
  ToolErrorBanner,
  ToolResultHeader,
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
  const [combinedBlob, setCombinedBlob] = useState<Blob | null>(null);
  const [combinedUrl, setCombinedUrl] = useState('');
  const [combinedMeta, setCombinedMeta] = useState<{ ext: string; w: number; h: number }>({
    ext: 'jpg',
    w: 0,
    h: 0,
  });
  const [isZipping, setIsZipping] = useState(false);
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const combineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [combineEstDims, setCombineEstDims] = useState<{ w: number; h: number } | null>(null);

  // Split state
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPreviewUrl, setSplitPreviewUrl] = useState('');
  const [splitDims, setSplitDims] = useState({ w: 0, h: 0 });
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [tiles, setTiles] = useState<SplitTile[]>([]);

  // Track object URLs across tab switches & undo snapshots so nothing is revoked prematurely.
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

  const commitItems = (updater: (prev: LoadedCombineItem[]) => LoadedCombineItem[]) => {
    clearCombineResult();
    setBoard((prev) => commitReorderStep(prev, updater));
  };

  const { dragIdx, dragOverIdx, getItemDragProps } = useDragReorder(isProcessing, (from, to) => {
    setError('');
    commitItems((prev) => moveArrayItem(prev, from, to));
  });

  const handleAddCombineFiles = async (incoming: FileList | null) => {
    if (!incoming || incoming.length === 0) return;
    setError('');
    const fileArr = Array.from(incoming);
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
        setOutputMime(allJpg ? 'image/jpeg' : 'image/png');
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

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:inline-flex gap-1 rounded-md border border-border bg-card p-1">
        <button
          type="button"
          aria-pressed={tab === 'combine'}
          onClick={() => {
            setTab('combine');
            setError('');
          }}
          className={`min-h-[40px] px-3.5 py-1.5 text-xs font-mono rounded-sm inline-flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'combine'
              ? 'bg-primary text-primary-foreground font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Columns2 className="w-3.5 h-3.5" />
          Combine Images
        </button>
        <button
          type="button"
          aria-pressed={tab === 'split'}
          onClick={() => {
            setTab('split');
            setError('');
          }}
          className={`min-h-[40px] px-3.5 py-1.5 text-xs font-mono rounded-sm inline-flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'split'
              ? 'bg-primary text-primary-foreground font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Grid2x2 className="w-3.5 h-3.5" />
          Split Image Grid
        </button>
      </div>

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {tab === 'combine' ? (
        <div className="space-y-5">
          {items.length === 0 ? (
            <MediaDropzone
              kind="image"
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
              title="Add 2 or more images to combine side-by-side or vertically"
              formatsLabel="PNG, JPG, WebP, GIF"
              maxSizeLabel="Recommended max: 50 MB each"
              onFileSelected={(file) => {
                const dt = new DataTransfer();
                dt.items.add(file);
                void handleAddCombineFiles(dt.files);
              }}
              onFilesSelected={(fileList) => {
                const dt = new DataTransfer();
                fileList.forEach((f) => dt.items.add(f));
                void handleAddCombineFiles(dt.files);
              }}
            />
          ) : (
            <div className="border border-border rounded-lg bg-card p-4 sm:p-5 space-y-4">
              {/* Header Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-foreground font-mono">
                    Image order ({items.length} {items.length === 1 ? 'image' : 'images'})
                  </span>
                  <HelpTooltip
                    label="Ordering and rotating images"
                    text="Drag items to reorder, rotate individual images 90 degrees, or reverse the sequence before stitching."
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isProcessing}
                    onClick={() => addInputRef.current?.click()}
                    className="min-h-[44px] mr-1"
                  >
                    Add Images
                  </Button>
                  <ActionTooltip label="Undo last change">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Undo last change"
                      disabled={isProcessing || history.length === 0}
                      onClick={handleUndo}
                      className="min-h-[44px] min-w-[44px]"
                    >
                      <Undo2 className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Reverse image order">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label="Reverse image order"
                      disabled={isProcessing || items.length < 2}
                      onClick={handleReverseOrder}
                      className="min-h-[44px] min-w-[44px]"
                    >
                      <ArrowUpDown className="w-4 h-4" />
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
                      className="min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </Button>
                  </ActionTooltip>
                </div>
                <input
                  ref={addInputRef}
                  type="file"
                  multiple
                  tabIndex={-1}
                  aria-hidden="true"
                  accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
                  onChange={(e) => {
                    void handleAddCombineFiles(e.target.files);
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </div>

              {/* Draggable Image Cards with Rotate & Corner Remove */}
              <ul className="space-y-3 pt-1 pr-2">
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
                      className={`relative rounded-md border px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-background transition-all ${
                        isDragTarget ? 'border-primary ring-2 ring-primary/40' : 'border-border'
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
                        className="absolute top-0 right-0 translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground border-2 border-card shadow flex items-center justify-center cursor-pointer hover:brightness-95 disabled:opacity-40 z-10 after:absolute after:-inset-2.5 after:content-['']"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>

                      <div className="min-w-0 flex-1 flex items-center gap-2.5">
                        <GripVertical
                          className="w-4 h-4 text-muted-foreground cursor-grab shrink-0"
                          aria-hidden="true"
                        />
                        <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-secondary border border-border shrink-0">
                          {idx + 1}
                        </span>
                        <div className="w-11 h-11 rounded border border-border bg-white overflow-hidden flex items-center justify-center shrink-0">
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
                          <p className="text-[11px] font-mono text-muted-foreground">
                            {formatBytes(it.file.size)} · {displayW}×{displayH}
                            {it.rotateDeg !== 0 ? ` · ${it.rotateDeg}°` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 ml-auto">
                        <ActionTooltip label="Rotate 90°">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={`Rotate ${it.file.name} 90 degrees`}
                            disabled={isProcessing}
                            onClick={() => rotateItem(idx)}
                            className="min-h-[44px] min-w-[44px]"
                          >
                            <RotateCw className="w-4 h-4" />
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
                            className="min-h-[44px] min-w-[44px]"
                          >
                            <ArrowUp className="w-4 h-4" />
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
                            className="min-h-[44px] min-w-[44px]"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </Button>
                        </ActionTooltip>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Live Canvas Preview */}
              <div className="space-y-1.5 pt-2 border-t border-border/70">
                <span className="text-[11px] font-mono text-muted-foreground block">
                  Live canvas preview ({direction})
                </span>
                <div className="rounded-md bg-secondary/40 p-3 flex justify-center">
                  <canvas
                    ref={combineCanvasRef}
                    aria-label="Combined arrangement live preview"
                    className="max-h-[240px] max-w-full w-auto h-auto rounded border border-border/60"
                  />
                </div>
              </div>

              {/* Combine Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-2 border-t border-border/70">
                <div className="inline-flex rounded-md border border-border bg-background p-0.5 w-fit">
                  {(['horizontal', 'vertical'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={direction === d}
                      onClick={() => {
                        clearCombineResult();
                        setDirection(d);
                      }}
                      className={`min-h-[40px] px-3 text-xs font-mono rounded-sm capitalize ${
                        direction === d
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="text-muted-foreground shrink-0">
                    Gap: {gapPct}%{computedGapPx > 0 ? ` (${computedGapPx}px)` : ''}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={gapPct}
                    aria-label="Gap percentage between images"
                    onChange={(e) => {
                      clearCombineResult();
                      setGapPct(parseFloat(e.target.value));
                    }}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <input
                    type="color"
                    aria-label="Background fill color"
                    value={bgColor}
                    onChange={(e) => {
                      clearCombineResult();
                      setBgColor(e.target.value);
                    }}
                    className="h-11 w-11 border border-border rounded cursor-pointer"
                  />
                  <AppSelect
                    ariaLabel="Output format"
                    value={outputMime}
                    mono
                    className="w-[96px]"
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
                  <Button
                    type="button"
                    disabled={isProcessing || items.length < 2}
                    onClick={handleCombine}
                    className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
                  >
                    {isProcessing ? 'Combining...' : 'Combine Images'}
                  </Button>
                </div>
              </div>

              {/* Unboxed Inline Summary */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-2.5 border-t border-border/70 text-xs font-mono text-muted-foreground">
                <span>
                  <strong className="text-foreground">{items.length}</strong>{' '}
                  {items.length === 1 ? 'image' : 'images'}
                </span>
                <span>Layout: {direction === 'horizontal' ? 'Side-by-side' : 'Stacked'}</span>
                <span>
                  Est. output:{' '}
                  <strong className="text-foreground">
                    {combineEstDims ? `${combineEstDims.w}×${combineEstDims.h}` : '—'}
                  </strong>
                </span>
                <span>Format: {formatExtForMime(outputMime).toUpperCase()}</span>
              </div>
            </div>
          )}

          {items.length > 0 && combinedBlob && combinedUrl && (
            <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
              <ToolResultHeader
                formatLabel={`${combinedMeta.ext.toUpperCase()} · ${combinedMeta.w}×${combinedMeta.h}`}
                sizeBytes={combinedBlob.size}
                onReset={clearCombineAll}
              />
              <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                <img
                  src={combinedUrl}
                  alt="Combined output"
                  className="max-h-[280px] w-auto rounded border border-border"
                />
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => downloadBlob(combinedBlob, `combined_${items.length}.${combinedMeta.ext}`)}
                  className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
                >
                  <Download className="w-4 h-4 mr-1.5" />
                  Download {combinedMeta.ext.toUpperCase()}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {!splitFile ? (
            <MediaDropzone
              kind="image"
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
              title="Drop an image to split into a rows × columns grid"
              formatsLabel="PNG, JPG, WebP, GIF"
              maxSizeLabel="Recommended max: 50 MB"
              onFileSelected={handleSplitFileSelected}
            />
          ) : (
            <div className="border border-border rounded-lg bg-card p-5 space-y-4">
              <ImageFileHeader
                fileName={splitFile.name}
                metaText={`${formatBytes(splitFile.size)} · ${splitDims.w}×${splitDims.h}`}
                onReset={() => {
                  if (splitPreviewUrlRef.current) {
                    URL.revokeObjectURL(splitPreviewUrlRef.current);
                    splitPreviewUrlRef.current = '';
                  }
                  clearSplitTiles();
                  setSplitPreviewUrl('');
                  setSplitFile(null);
                }}
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
                onFileSelected={handleSplitFileSelected}
              />

              {/* Live Grid-Cut Lines Overlay on Split Preview */}
              {splitPreviewUrl && (
                <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                  <div className="relative inline-block max-w-full overflow-hidden rounded border border-border">
                    <img
                      src={splitPreviewUrl}
                      alt="Split grid preview"
                      className="max-h-[300px] max-w-full w-auto block"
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
                          <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-black/65 text-white">
                            {idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Unboxed Split Summary */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-4 sm:gap-x-5 gap-y-1.5 py-2.5 border-y border-border-subtle text-xs font-mono text-muted-foreground tabular-nums">
                <span>
                  Source: <strong className="text-foreground">{splitDims.w}×{splitDims.h}</strong>
                </span>
                <span>
                  Grid: <strong className="text-foreground">{rows} × {cols}</strong>
                </span>
                <span>
                  Tile size:{' '}
                  <strong className="text-foreground">
                    {Math.max(1, Math.floor(splitDims.w / cols))}×{Math.max(1, Math.floor(splitDims.h / rows))}
                  </strong>
                </span>
                <span>{totalTiles} PNG{totalTiles > 1 ? 's + ZIP' : ''}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1">
                  <label htmlFor="split-rows" className="text-xs font-mono text-muted-foreground block">
                    Rows (1–6)
                  </label>
                  <input
                    id="split-rows"
                    type="number"
                    min={1}
                    max={6}
                    value={rows}
                    onChange={(e) => {
                      clearSplitTiles();
                      setRows(Math.max(1, Math.min(6, parseInt(e.target.value, 10) || 1)));
                    }}
                    className="w-full h-11 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="split-cols" className="text-xs font-mono text-muted-foreground block">
                    Columns (1–6)
                  </label>
                  <input
                    id="split-cols"
                    type="number"
                    min={1}
                    max={6}
                    value={cols}
                    onChange={(e) => {
                      clearSplitTiles();
                      setCols(Math.max(1, Math.min(6, parseInt(e.target.value, 10) || 1)));
                    }}
                    className="w-full h-11 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                  />
                </div>
                <Button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleSplit}
                  className="col-span-2 sm:col-span-1 min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
                >
                  {isProcessing
                    ? 'Splitting...'
                    : `Split into ${totalTiles} ${totalTiles === 1 ? 'Tile' : 'Tiles'}`}
                </Button>
              </div>

              {tiles.length > 0 && splitFile && (
                <div className="space-y-3 pt-3 border-t border-border">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono text-muted-foreground">
                      {tiles.length} {tiles.length === 1 ? 'tile' : 'tiles'} ready
                    </span>
                    <Button
                      type="button"
                      disabled={isZipping}
                      onClick={handleDownloadAllZip}
                      className="min-h-[44px] bg-foreground text-background hover:opacity-90 text-xs"
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      {isZipping ? 'Packing ZIP...' : `Download all (${tiles.length} PNGs as ZIP)`}
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {tiles.map((t) => (
                      <div key={t.index} className="space-y-2 text-center">
                        <img
                          src={t.url}
                          alt={`Tile ${t.index}`}
                          className="w-full h-24 object-contain rounded border border-border bg-background"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="w-full min-h-[44px] text-xs"
                          onClick={() =>
                            downloadBlob(t.blob, `${stripExtension(splitFile.name)}_tile_${t.index}.png`)
                          }
                        >
                          <Download className="w-3 h-3 mr-1" />
                          Tile {t.index}
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ImageCombineSplitTool;
