import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Columns2, Download, Grid2x2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  canvasToBlob,
  downloadBlob,
  formatExtForMime,
  loadImageElement,
  stripExtension,
  validateImageFile,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { buildZipBlob } from '@/lib/zipBuilder';
import {
  EstimatePanel,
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
  file: File;
  img: HTMLImageElement;
  url: string;
}

function renderCombinedCanvas(
  imgs: HTMLImageElement[],
  direction: 'horizontal' | 'vertical',
  gapPct: number,
  bgColor: string,
  maxPreviewEdge?: number
): { canvas: HTMLCanvasElement; gapPx: number; fullW: number; fullH: number } {
  const baseCross =
    direction === 'horizontal'
      ? Math.max(...imgs.map((i) => i.naturalHeight))
      : Math.max(...imgs.map((i) => i.naturalWidth));
  const gapPx = Math.round((baseCross * gapPct) / 100);
  const totalGap = gapPx * Math.max(0, imgs.length - 1);

  const fullW =
    direction === 'horizontal'
      ? imgs.reduce((sum, i) => sum + i.naturalWidth, 0) + totalGap
      : Math.max(...imgs.map((i) => i.naturalWidth));
  const fullH =
    direction === 'vertical'
      ? imgs.reduce((sum, i) => sum + i.naturalHeight, 0) + totalGap
      : Math.max(...imgs.map((i) => i.naturalHeight));

  const scale =
    maxPreviewEdge && Math.max(fullW, fullH) > maxPreviewEdge
      ? maxPreviewEdge / Math.max(fullW, fullH)
      : 1;

  const canvasW = Math.max(1, Math.round(fullW * scale));
  const canvasH = Math.max(1, Math.round(fullH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvasW, canvasH);

  let cursor = 0;
  for (const img of imgs) {
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    if (direction === 'horizontal') {
      const y = (canvasH - h) / 2;
      ctx.drawImage(img, cursor, y, w, h);
      cursor += w + gapPx * scale;
    } else {
      const x = (canvasW - w) / 2;
      ctx.drawImage(img, x, cursor, w, h);
      cursor += h + gapPx * scale;
    }
  }

  return { canvas, gapPx, fullW, fullH };
}

const ImageCombineSplitTool = () => {
  const [tab, setTab] = useState<'combine' | 'split'>('combine');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Combine state
  const [items, setItems] = useState<LoadedCombineItem[]>([]);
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
  const itemsRef = useRef<LoadedCombineItem[]>([]);
  itemsRef.current = items;

  // Split state
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPreviewUrl, setSplitPreviewUrl] = useState('');
  const [splitDims, setSplitDims] = useState({ w: 0, h: 0 });
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [tiles, setTiles] = useState<SplitTile[]>([]);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((it) => URL.revokeObjectURL(it.url));
      if (combinedUrl) URL.revokeObjectURL(combinedUrl);
      if (splitPreviewUrl) URL.revokeObjectURL(splitPreviewUrl);
      tiles.forEach((t) => URL.revokeObjectURL(t.url));
    };
  }, [combinedUrl, splitPreviewUrl, tiles]);

  const clearCombineResult = () => {
    if (combinedUrl) URL.revokeObjectURL(combinedUrl);
    setCombinedUrl('');
    setCombinedBlob(null);
  };

  const clearCombineAll = () => {
    clearCombineResult();
    items.forEach((it) => URL.revokeObjectURL(it.url));
    setItems([]);
  };

  const clearSplitTiles = () => {
    tiles.forEach((t) => URL.revokeObjectURL(t.url));
    setTiles([]);
  };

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
        loadedNext.push({ file: f, img, url });
      }
      clearCombineResult();
      if (items.length === 0) {
        const allJpg = fileArr.every((f) => f.type === 'image/jpeg' || /\.jpe?g$/i.test(f.name));
        setOutputMime(allJpg ? 'image/jpeg' : 'image/png');
      }
      setItems((prev) => [...prev, ...loadedNext]);
    } catch (e) {
      loadedNext.forEach((it) => URL.revokeObjectURL(it.url));
      setError(e instanceof Error ? e.message : 'Failed to load one of the images.');
    }
  };

  const moveItem = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    [next[idx], next[target]] = [next[target], next[idx]];
    clearCombineResult();
    setItems(next);
  };

  const removeItem = (idx: number) => {
    clearCombineResult();
    const removed = items[idx];
    if (removed) URL.revokeObjectURL(removed.url);
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  useEffect(() => {
    const canvas = combineCanvasRef.current;
    if (!canvas || items.length === 0 || tab !== 'combine') {
      setCombineEstDims(null);
      return;
    }
    try {
      const rendered = renderCombinedCanvas(
        items.map((it) => it.img),
        direction,
        gapPct,
        bgColor,
        720
      );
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
      const rendered = renderCombinedCanvas(
        items.map((it) => it.img),
        direction,
        gapPct,
        bgColor
      );
      const blob = await canvasToBlob(rendered.canvas, outputMime, 0.92);
      setCombinedBlob(blob);
      setCombinedMeta({
        ext: formatExtForMime(outputMime),
        w: rendered.fullW,
        h: rendered.fullH,
      });
      setCombinedUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Combine failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSplitFileSelected = async (file: File) => {
    if (splitPreviewUrl) URL.revokeObjectURL(splitPreviewUrl);
    clearSplitTiles();
    setError('');
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    try {
      const { img, url } = await loadImageElement(file);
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
          nextTiles.push({ index: index++, blob, url: URL.createObjectURL(blob) });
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
            tab === 'combine' ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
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
            tab === 'split' ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Grid2x2 className="w-3.5 h-3.5" />
          Split Image Grid
        </button>
      </div>

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {tab === 'combine' ? (
        <div className="space-y-5">
          <div className="border border-border rounded-lg bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground">Select 2 or more images to stitch together</p>
                <p className="text-xs text-muted-foreground">PNG, JPG, WebP, GIF · Processed locally</p>
              </div>
              <Button
                type="button"
                onClick={() => addInputRef.current?.click()}
                className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                Add Images
              </Button>
              <input
                ref={addInputRef}
                type="file"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
                onChange={(e) => {
                  handleAddCombineFiles(e.target.files);
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </div>

            {items.length > 0 && (
              <>
                <div className="divide-y divide-border border border-border rounded-md bg-background">
                  {items.map((it, i) => (
                    <div key={`${it.file.name}-${i}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono">
                      <div className="min-w-0 flex items-center gap-2.5">
                        <img
                          src={it.url}
                          alt=""
                          className="w-10 h-10 object-cover rounded border border-border shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="truncate block text-foreground">
                            {i + 1}. {it.file.name}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {formatBytes(it.file.size)} · {it.img.naturalWidth}×{it.img.naturalHeight}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" aria-label={`Move ${it.file.name} up`} onClick={() => moveItem(i, -1)} disabled={i === 0} className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30">
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button type="button" aria-label={`Move ${it.file.name} down`} onClick={() => moveItem(i, 1)} disabled={i === items.length - 1} className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30">
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${it.file.name}`}
                          onClick={() => removeItem(i)}
                          className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary text-destructive"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono text-muted-foreground block">
                    Live canvas preview ({direction})
                  </span>
                  <div className="rounded-md border border-border bg-secondary/40 p-3 flex justify-center">
                    <canvas
                      ref={combineCanvasRef}
                      aria-label="Combined arrangement live preview"
                      className="max-h-[220px] max-w-full w-auto h-auto rounded border border-border/60"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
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
                      direction === d ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="text-muted-foreground shrink-0">
                  Gap: {gapPct}%
                  {items.length > 0 && gapPct > 0
                    ? ` (${Math.round(
                        ((direction === 'horizontal'
                          ? Math.max(...items.map((i) => i.img.naturalHeight))
                          : Math.max(...items.map((i) => i.img.naturalWidth))) *
                          gapPct) /
                          100
                      )}px)`
                    : ''}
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
                  className="h-10 w-10 border border-border rounded cursor-pointer"
                />
                <select
                  value={outputMime}
                  onChange={(e) => {
                    clearCombineResult();
                    setOutputMime(e.target.value as ImageOutputMime);
                  }}
                  className="h-10 px-2.5 text-xs font-mono bg-background border border-border rounded-md cursor-pointer"
                >
                  <option value="image/jpeg">JPG</option>
                  <option value="image/png">PNG</option>
                  <option value="image/webp">WEBP</option>
                </select>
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

            {items.length > 0 && (
              <EstimatePanel
                items={[
                  { label: 'Images', value: `${items.length}` },
                  { label: 'Layout', value: direction === 'horizontal' ? 'Side-by-side' : 'Stacked' },
                  { label: 'Est. output', value: combineEstDims ? `${combineEstDims.w}×${combineEstDims.h}` : '—' },
                  { label: 'Format', value: formatExtForMime(outputMime).toUpperCase() },
                ]}
              />
            )}
          </div>

          {combinedBlob && combinedUrl && (
            <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
              <ToolResultHeader
                formatLabel={`${combinedMeta.ext.toUpperCase()} · ${combinedMeta.w}×${combinedMeta.h}`}
                sizeBytes={combinedBlob.size}
                onReset={clearCombineAll}
              />
              <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                <img src={combinedUrl} alt="Combined output" className="max-h-[280px] w-auto rounded border border-border" />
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
                  if (splitPreviewUrl) URL.revokeObjectURL(splitPreviewUrl);
                  clearSplitTiles();
                  setSplitPreviewUrl('');
                  setSplitFile(null);
                }}
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
                onFileSelected={handleSplitFileSelected}
              />

              {splitPreviewUrl && (
                <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                  <div className="relative inline-block max-w-full overflow-hidden rounded border border-border">
                    <img src={splitPreviewUrl} alt="Split grid preview" className="max-h-[280px] max-w-full w-auto block" />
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
                          className="border border-primary/90 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.35)] flex items-center justify-center"
                        >
                          <span className="text-[10px] font-mono font-semibold px-1 rounded bg-black/55 text-white">
                            {idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <EstimatePanel
                items={[
                  { label: 'Source', value: `${splitDims.w}×${splitDims.h}` },
                  { label: 'Grid', value: `${rows} × ${cols}` },
                  {
                    label: 'Tile size',
                    value: `${Math.max(1, Math.floor(splitDims.w / cols))}×${Math.max(1, Math.floor(splitDims.h / rows))}`,
                  },
                  { label: 'Output', value: `${totalTiles} PNG${totalTiles > 1 ? 's + ZIP' : ''}` },
                ]}
              />

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1">
                  <label className="text-xs font-mono text-muted-foreground block">Rows (1–6)</label>
                  <input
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
                  <label className="text-xs font-mono text-muted-foreground block">Columns (1–6)</label>
                  <input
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
                  {isProcessing ? 'Splitting...' : `Split into ${totalTiles} ${totalTiles === 1 ? 'Tile' : 'Tiles'}`}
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
                      className="min-h-[40px] bg-foreground text-background hover:opacity-90 text-xs"
                    >
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      {isZipping ? 'Packing ZIP...' : `Download all (${tiles.length} PNGs as ZIP)`}
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {tiles.map((t) => (
                      <div key={t.index} className="border border-border rounded-md p-2 bg-background space-y-2 text-center">
                        <img src={t.url} alt={`Tile ${t.index}`} className="w-full h-24 object-contain rounded" />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="w-full text-xs"
                          onClick={() => downloadBlob(t.blob, `${stripExtension(splitFile.name)}_tile_${t.index}.png`)}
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
