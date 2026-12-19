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

const ImageCombineSplitTool = () => {
  const [tab, setTab] = useState<'combine' | 'split'>('combine');
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Combine state
  const [files, setFiles] = useState<File[]>([]);
  const [direction, setDirection] = useState<'horizontal' | 'vertical'>('horizontal');
  const [gap, setGap] = useState(0);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [combinedBlob, setCombinedBlob] = useState<Blob | null>(null);
  const [combinedUrl, setCombinedUrl] = useState('');
  const [combinedExt, setCombinedExt] = useState('png');
  const [combinePreviews, setCombinePreviews] = useState<string[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setCombinePreviews(urls);
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [files]);

  // Split state
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPreviewUrl, setSplitPreviewUrl] = useState('');
  const [splitDims, setSplitDims] = useState({ w: 0, h: 0 });
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(2);
  const [tiles, setTiles] = useState<SplitTile[]>([]);

  useEffect(() => {
    return () => {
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

  const clearSplitTiles = () => {
    tiles.forEach((t) => URL.revokeObjectURL(t.url));
    setTiles([]);
  };

  const handleAddCombineFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setError('');
    const valid: File[] = [];
    for (const f of Array.from(incoming)) {
      const err = validateImageFile(f);
      if (err) {
        setError(err);
        return;
      }
      valid.push(f);
    }
    clearCombineResult();
    setFiles((prev) => [...prev, ...valid]);
  };

  const moveFile = (idx: number, delta: -1 | 1) => {
    const next = [...files];
    const target = idx + delta;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    clearCombineResult();
    setFiles(next);
  };

  const handleCombine = async () => {
    if (files.length < 2) {
      setError('Add at least 2 images to combine.');
      return;
    }
    setError('');
    setIsProcessing(true);
    clearCombineResult();
    const loaded: { img: HTMLImageElement; url: string }[] = [];
    try {
      for (const f of files) {
        loaded.push(await loadImageElement(f));
      }
      const totalGap = gap * (loaded.length - 1);
      const canvasW =
        direction === 'horizontal'
          ? loaded.reduce((sum, l) => sum + l.img.naturalWidth, 0) + totalGap
          : Math.max(...loaded.map((l) => l.img.naturalWidth));
      const canvasH =
        direction === 'vertical'
          ? loaded.reduce((sum, l) => sum + l.img.naturalHeight, 0) + totalGap
          : Math.max(...loaded.map((l) => l.img.naturalHeight));

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvasW, canvasH);

      let cursor = 0;
      for (const { img } of loaded) {
        if (direction === 'horizontal') {
          ctx.drawImage(img, cursor, 0);
          cursor += img.naturalWidth + gap;
        } else {
          ctx.drawImage(img, 0, cursor);
          cursor += img.naturalHeight + gap;
        }
      }

      const blob = await canvasToBlob(canvas, outputMime, 0.92);
      setCombinedBlob(blob);
      setCombinedExt(formatExtForMime(outputMime));
      setCombinedUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Combine failed.');
    } finally {
      loaded.forEach((l) => URL.revokeObjectURL(l.url));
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
      <div className="inline-flex rounded-md border border-border bg-card p-0.5">
        <button
          type="button"
          onClick={() => {
            setTab('combine');
            setError('');
          }}
          className={`px-3.5 py-1.5 text-xs font-mono rounded-sm inline-flex items-center gap-1.5 transition-colors ${
            tab === 'combine' ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Columns2 className="w-3.5 h-3.5" />
          Combine Images
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('split');
            setError('');
          }}
          className={`px-3.5 py-1.5 text-xs font-mono rounded-sm inline-flex items-center gap-1.5 transition-colors ${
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

            {files.length > 0 && (
              <>
                <div className="divide-y divide-border border border-border rounded-md bg-background">
                  {files.map((f, i) => (
                    <div key={`${f.name}-${i}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono">
                      <div className="min-w-0 flex items-center gap-2.5">
                        {combinePreviews[i] && (
                          <img
                            src={combinePreviews[i]}
                            alt=""
                            className="w-10 h-10 object-cover rounded border border-border shrink-0"
                          />
                        )}
                        <span className="truncate text-foreground">
                          {i + 1}. {f.name} ({formatBytes(f.size)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" aria-label={`Move ${f.name} up`} onClick={() => moveFile(i, -1)} disabled={i === 0} className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30">
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button type="button" aria-label={`Move ${f.name} down`} onClick={() => moveFile(i, 1)} disabled={i === files.length - 1} className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary disabled:opacity-30">
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${f.name}`}
                          onClick={() => {
                            clearCombineResult();
                            setFiles((prev) => prev.filter((_, idx) => idx !== i));
                          }}
                          className="w-10 h-10 inline-flex items-center justify-center rounded hover:bg-secondary text-destructive"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {combinePreviews.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-mono text-muted-foreground block">
                      Arrangement preview ({direction})
                    </span>
                    <div className="overflow-x-auto rounded-md border border-border bg-secondary/40 p-3 flex justify-center">
                      <div
                        className={`inline-flex ${direction === 'vertical' ? 'flex-col' : 'flex-row'} items-start rounded border border-border/60 p-1`}
                        style={{ gap: `${Math.min(20, Math.round(gap * 0.5))}px`, backgroundColor: bgColor }}
                      >
                        {combinePreviews.map((url, idx) => (
                          <img
                            key={idx}
                            src={url}
                            alt={`Preview item ${idx + 1}`}
                            className={`${
                              direction === 'vertical' ? 'max-w-[200px] max-h-[84px]' : 'max-h-[96px] max-w-[140px]'
                            } w-auto h-auto block object-contain`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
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
                <span className="text-muted-foreground shrink-0">Gap: {gap}px</span>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={gap}
                  onChange={(e) => {
                    clearCombineResult();
                    setGap(parseInt(e.target.value, 10));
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
                  <option value="image/png">PNG</option>
                  <option value="image/jpeg">JPG</option>
                  <option value="image/webp">WEBP</option>
                </select>
                <Button
                  type="button"
                  disabled={isProcessing || files.length < 2}
                  onClick={handleCombine}
                  className="min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
                >
                  {isProcessing ? 'Combining...' : 'Combine Images'}
                </Button>
              </div>
            </div>
          </div>

          {combinedBlob && combinedUrl && (
            <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
              <ToolResultHeader
                formatLabel={combinedExt.toUpperCase()}
                sizeBytes={combinedBlob.size}
                onReset={() => {
                  clearCombineResult();
                  setFiles([]);
                }}
              />
              <div className="flex justify-center bg-secondary/40 rounded-md p-3">
                <img src={combinedUrl} alt="Combined output" className="max-h-[280px] w-auto rounded border border-border" />
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => downloadBlob(combinedBlob, `combined_${files.length}.${combinedExt}`)}
                  className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
                >
                  <Download className="w-4 h-4 mr-1.5" />
                  Download {combinedExt.toUpperCase()}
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
