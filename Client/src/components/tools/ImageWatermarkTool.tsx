import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Download, Move, Plus, RotateCw, Stamp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  formatExtForMime,
  loadImageElement,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageBatch } from '@/lib/useImageBatch';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { BatchImagePanel } from './BatchImagePanel';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';

type WatermarkPos = 'top-left' | 'top-right' | 'center' | 'bottom-left' | 'bottom-right' | 'custom';

const PRESET_COORDS: Record<Exclude<WatermarkPos, 'custom'>, { x: number; y: number; label: string }> = {
  'top-left': { x: 0.16, y: 0.12, label: 'Top Left' },
  'top-right': { x: 0.84, y: 0.12, label: 'Top Right' },
  center: { x: 0.5, y: 0.5, label: 'Center' },
  'bottom-left': { x: 0.16, y: 0.88, label: 'Bottom Left' },
  'bottom-right': { x: 0.84, y: 0.88, label: 'Bottom Right' },
};

const POSITIONS = Object.entries(PRESET_COORDS) as [
  Exclude<WatermarkPos, 'custom'>,
  { x: number; y: number; label: string },
][];

const clampCoord = (v: number) => Math.max(0.04, Math.min(0.96, v));

const normalizeAngle = (deg: number) => {
  let a = Math.round(deg);
  while (a > 180) a -= 360;
  while (a < -180) a += 360;
  return a;
};

const ImageWatermarkTool = () => {
  const {
    sourceFile,
    previewUrl,
    dims,
    error,
    setError,
    isProcessing,
    resultBlob,
    resultUrl,
    resultSnapshot,
    isResultStale,
    syncSettingsKey,
    selectFile,
    exportImage,
    reset,
  } = useImageWorkspace();

  const batch = useImageBatch();
  const promoteInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [text, setText] = useState('Sample Watermark');
  const [textColor, setTextColor] = useState('#ffffff');
  const [fontSize, setFontSize] = useState(36);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState('');
  const [logoScale, setLogoScale] = useState(20);
  const [opacity, setOpacity] = useState(0.65);
  const [position, setPosition] = useState<WatermarkPos>('bottom-right');
  const [posX, setPosX] = useState(PRESET_COORDS['bottom-right'].x);
  const [posY, setPosY] = useState(PRESET_COORDS['bottom-right'].y);
  const [rotation, setRotation] = useState(0);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [previewWidth, setPreviewWidth] = useState(0);
  const [batchFirstDims, setBatchFirstDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isRotating, setIsRotating] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const isBatch = batch.items.length > 0;
  const activePreviewUrl = isBatch ? batch.items[0]?.thumbUrl ?? '' : previewUrl;
  const activeDims = isBatch ? batchFirstDims : dims;

  useEffect(() => {
    if (!logoFile) {
      setLogoPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateWidth = () => setPreviewWidth(el.getBoundingClientRect().width);
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activePreviewUrl]);

  const watermarkKey = `${mode}:${text}:${textColor}:${fontSize}:${logoFile?.name ?? ''}:${logoScale}:${opacity}:${posX.toFixed(3)}:${posY.toFixed(3)}:${rotation}:${outputMime}`;
  const settingsKey = isBatch
    ? `batch:${batch.items.map((i) => `${i.id}:${i.file.size}`).join('|')}:${watermarkKey}`
    : sourceFile
      ? `${sourceFile.name}:${sourceFile.size}:${watermarkKey}`
      : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
    batch.syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey, batch.syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : 'image/png');
    });

  const handleFilesSelected = (files: File[]) => {
    reset();
    batch.addFiles(files);
  };

  const promoteToBatch = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    if (sourceFile) {
      reset();
      batch.addFiles([sourceFile, ...picked]);
    } else {
      batch.addFiles(picked);
    }
  };

  const handlePresetClick = (preset: Exclude<WatermarkPos, 'custom'>) => {
    setPosition(preset);
    setPosX(PRESET_COORDS[preset].x);
    setPosY(PRESET_COORDS[preset].y);
  };

  const updatePosFromPointer = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextX = clampCoord((clientX - rect.left) / rect.width);
    const nextY = clampCoord((clientY - rect.top) / rect.height);
    setPosX(nextX);
    setPosY(nextY);
    setPosition('custom');
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updatePosFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updatePosFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const updateRotationFromPointer = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = rect.left + posX * rect.width;
    const cy = rect.top + posY * rect.height;
    const angle = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
    setRotation(normalizeAngle(angle));
  };

  const handleRotatePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsRotating(true);
    updateRotationFromPointer(e.clientX, e.clientY);
  };

  const handleRotatePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!isRotating) return;
    e.stopPropagation();
    updateRotationFromPointer(e.clientX, e.clientY);
  };

  const handleRotatePointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsRotating(false);
  };

  const handleOverlayKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      const delta = (e.key === '[' ? -1 : 1) * (e.shiftKey ? 5 : 1);
      setRotation((prev) => normalizeAngle(prev + delta));
      return;
    }
    const step = e.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    setPosX((prev) => clampCoord(prev + dx));
    setPosY((prev) => clampCoord(prev + dy));
    setPosition('custom');
  };

  const watermarkDraw = async (
    img: HTMLImageElement,
    { createCanvas }: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }
  ) => {
    const { canvas, ctx } = createCanvas(img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, 0, 0);
    ctx.save();
    ctx.globalAlpha = opacity;

    const centerX = posX * canvas.width;
    const centerY = posY * canvas.height;
    ctx.translate(centerX, centerY);
    ctx.rotate((rotation * Math.PI) / 180);

    if (mode === 'text') {
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 4;
      ctx.fillText(text, 0, 0);
    } else if (logoFile) {
      let logoUrl = '';
      try {
        const loadedLogo = await loadImageElement(logoFile);
        logoUrl = loadedLogo.url;
        const logoImg = loadedLogo.img;
        const targetW = Math.max(16, Math.round((canvas.width * logoScale) / 100));
        const targetH = Math.max(16, Math.round((targetW * logoImg.naturalHeight) / logoImg.naturalWidth));
        ctx.drawImage(logoImg, -targetW / 2, -targetH / 2, targetW, targetH);
      } finally {
        if (logoUrl) URL.revokeObjectURL(logoUrl);
      }
    }

    ctx.restore();
    return canvas;
  };

  const handleApply = () => {
    if (mode === 'text' && !text.trim()) {
      const msg = 'Enter watermark text first.';
      if (isBatch) batch.setError(msg);
      else setError(msg);
      return;
    }
    if (mode === 'image' && !logoFile) {
      const msg = 'Choose a watermark logo image first.';
      if (isBatch) batch.setError(msg);
      else setError(msg);
      return;
    }
    if (isBatch) {
      const ext = formatExtForMime(outputMime);
      return batch.runBatch({
        settingsKey,
        outputMime,
        quality: 0.92,
        zipName: `raztool_watermarked_${batch.items.length}.zip`,
        filenameFor: (file) => `${stripExtension(file.name)}_watermarked.${ext}`,
        draw: watermarkDraw,
      });
    }
    return exportImage(outputMime, 0.92, watermarkDraw, 'Watermark failed.', settingsKey);
  };

  const handleResetSettings = () => {
    setMode('text');
    setText('Sample Watermark');
    setTextColor('#ffffff');
    setFontSize(36);
    setLogoFile(null);
    setLogoScale(20);
    setOpacity(0.65);
    setPosition('bottom-right');
    setPosX(PRESET_COORDS['bottom-right'].x);
    setPosY(PRESET_COORDS['bottom-right'].y);
    setRotation(0);
    setError('');
    batch.setError('');
  };

  const handleReset = () => {
    batch.clearAll();
    setBatchFirstDims({ w: 0, h: 0 });
    reset(() => {
      setLogoFile(null);
      setRotation(0);
    });
  };

  const hasVisibleWatermark = (mode === 'text' && Boolean(text.trim())) || (mode === 'image' && Boolean(logoPreviewUrl));

  const previewFontSize =
    activeDims.w > 0 && previewWidth > 0
      ? Math.max(8, (fontSize * previewWidth) / activeDims.w)
      : Math.max(12, Math.round(fontSize * 0.45));

  const activeError = isBatch ? batch.error : error;
  const busy = isBatch ? batch.processing : isProcessing;

  return (
    <div className="space-y-5">
      {!sourceFile && !isBatch && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop 1 or multiple images to add a text or logo watermark (supports batch ZIP)"
          formatsLabel="PNG, JPG, WebP, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB per image (up to 30 images in batch)"
          onFileSelected={handleFileSelected}
          onFilesSelected={handleFilesSelected}
        />
      )}

      {activeError && (
        <ToolErrorBanner
          message={activeError}
          onRetry={() => (isBatch ? batch.setError('') : setError(''))}
        />
      )}

      {(isBatch || (sourceFile && previewUrl)) && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          {isBatch ? (
            <BatchImagePanel
              items={batch.items}
              results={batch.results}
              zipBlob={batch.zipBlob}
              zipFilename={batch.zipFilename}
              processing={batch.processing}
              progress={batch.progress}
              isStale={batch.isStale}
              accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
              onAddFiles={batch.addFiles}
              onRemoveItem={batch.removeItem}
              onReorderItem={batch.reorderItem}
              onClearAll={handleReset}
            />
          ) : (
            sourceFile && (
              <ImageFileHeader
                fileName={sourceFile.name}
                metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
                onReset={handleReset}
                onResetSettings={handleResetSettings}
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
                onFileSelected={handleFileSelected}
              />
            )
          )}

          {activePreviewUrl && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Move className="w-3.5 h-3.5" />
                {isBatch ? 'Placement preview (shown on first batch image) · drag to move/rotate' : 'Drag watermark to move · drag top handle to rotate'}
              </span>
              <span>
                X {Math.round(posX * 100)}% · Y {Math.round(posY * 100)}% · {rotation}°
              </span>
            </div>
            <div className="flex justify-center bg-secondary/40 rounded-md px-4 py-10 overflow-hidden">
              <div
                ref={stageRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onKeyDown={handleOverlayKeyDown}
                tabIndex={0}
                role="application"
                aria-label="Watermark placement preview. Use arrow keys to move and [ or ] keys to rotate; hold Shift for larger steps."
                className={`relative inline-block rounded border border-border select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isDragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                <img
                  src={activePreviewUrl}
                  alt="Watermark live preview"
                  draggable={false}
                  onLoad={(e) => {
                    if (isBatch && e.currentTarget.naturalWidth > 0) {
                      setBatchFirstDims({
                        w: e.currentTarget.naturalWidth,
                        h: e.currentTarget.naturalHeight,
                      });
                    }
                  }}
                  className="max-h-[360px] w-auto block rounded pointer-events-none"
                />
                {hasVisibleWatermark && (
                  <div
                    style={{
                      left: `${posX * 100}%`,
                      top: `${posY * 100}%`,
                      transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                      width: mode === 'image' ? `${logoScale}%` : undefined,
                    }}
                    className={`group absolute rounded-sm transition-[box-shadow] ${
                      isDragging || isRotating
                        ? 'ring-1 ring-primary ring-offset-2 ring-offset-transparent'
                        : 'ring-1 ring-dashed ring-white/55 hover:ring-primary/90'
                    }`}
                  >
                    <button
                      type="button"
                      onPointerDown={handleRotatePointerDown}
                      onPointerMove={handleRotatePointerMove}
                      onPointerUp={handleRotatePointerUp}
                      onPointerCancel={handleRotatePointerUp}
                      title="Drag to rotate watermark"
                      aria-label="Drag to rotate watermark"
                      className="absolute -top-9 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-background/95 border border-primary text-foreground shadow-sm flex items-center justify-center cursor-grab active:cursor-grabbing touch-none hover:bg-primary hover:text-primary-foreground transition-colors"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <span
                      aria-hidden="true"
                      className="absolute -top-2 left-1/2 -translate-x-1/2 w-px h-2 bg-primary/80 pointer-events-none"
                    />
                    {mode === 'text' ? (
                      <span
                        style={{
                          color: textColor,
                          opacity,
                          fontSize: `${previewFontSize}px`,
                          lineHeight: 1,
                          textShadow: '0 1px 4px rgba(0,0,0,0.45)',
                        }}
                        className="block px-1 py-0.5 font-bold font-sans pointer-events-none whitespace-nowrap"
                      >
                        {text}
                      </span>
                    ) : (
                      <img
                        src={logoPreviewUrl}
                        alt="Logo overlay preview"
                        draggable={false}
                        style={{ opacity }}
                        className="block w-full h-auto pointer-events-none"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          )}

          <div className="inline-flex rounded-md border border-border bg-background p-0.5">
            {(['text', 'image'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => {
                  setMode(m);
                  if (error) setError('');
                }}
                className={`min-h-[36px] px-3.5 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                  mode === m ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {m === 'text' ? 'Text Watermark' : 'Logo Image'}
              </button>
            ))}
          </div>

          {mode === 'text' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Watermark text</label>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (error) setError('');
                  }}
                  className="w-full h-10 px-3 text-sm bg-background border border-border rounded-md"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Size ({fontSize}px) &amp; Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={10}
                    max={200}
                    value={fontSize}
                    onChange={(e) => setFontSize(Math.max(10, Math.min(200, parseInt(e.target.value, 10) || 24)))}
                    className="w-full h-10 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                  />
                  <input
                    type="color"
                    value={textColor}
                    aria-label="Watermark text color"
                    onChange={(e) => setTextColor(e.target.value)}
                    className="h-10 w-12 p-1 bg-background border border-border rounded-md cursor-pointer"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">Logo image (PNG recommended)</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    setLogoFile(e.target.files?.[0] ?? null);
                    if (error) setError('');
                  }}
                  className="text-xs font-mono file:mr-3 file:px-3 file:py-1.5 file:rounded file:border file:border-border file:bg-background file:text-foreground cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Logo width</span>
                  <span>{logoScale}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  value={logoScale}
                  onChange={(e) => setLogoScale(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <span className="text-xs font-mono text-muted-foreground block">
                Position {position === 'custom' ? '(Custom drag)' : ''}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {POSITIONS.map(([id, preset]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={position === id}
                    onClick={() => handlePresetClick(id)}
                    className={`min-h-[36px] px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                      position === id
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-muted-foreground">Opacity</span>
                  <span className="font-semibold text-foreground">{Math.round(opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => setOpacity(parseFloat(e.target.value))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-muted-foreground">Rotation</span>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{rotation}°</span>
                    {rotation !== 0 && (
                      <button
                        type="button"
                        onClick={() => setRotation(0)}
                        className="px-2 py-0.5 text-[11px] rounded border border-border bg-background text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={rotation}
                  aria-label="Watermark rotation angle in degrees"
                  onChange={(e) => setRotation(parseInt(e.target.value, 10))}
                  className="w-full accent-lime-600 cursor-pointer"
                />
              </div>
            </div>
          </div>

          <EstimatePanel
            items={[
              { label: 'Type', value: mode === 'text' ? 'Text stamp' : 'Logo image' },
              { label: 'Opacity / Rot.', value: `${Math.round(opacity * 100)}% · ${rotation}°` },
              {
                label: 'Format',
                value: outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG',
              },
              {
                label: isBatch ? 'Batch count' : 'Dimensions',
                value: isBatch ? `${batch.items.length} images` : dims.w > 0 ? `${dims.w}×${dims.h}` : '—',
              },
            ]}
          />

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={outputMime === fmt.id}
                  disabled={busy}
                  onClick={() => setOutputMime(fmt.id)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-mono rounded-sm transition-colors ${
                    outputMime === fmt.id ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto justify-end">
              {!isBatch && (
                <>
                  <input
                    ref={promoteInputRef}
                    type="file"
                    multiple
                    accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="sr-only"
                    onChange={(e) => {
                      promoteToBatch(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => promoteInputRef.current?.click()}
                    className="min-h-[40px]"
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Add more for Batch ZIP
                  </Button>
                </>
              )}

              <Button
                type="button"
                disabled={busy}
                onClick={handleApply}
                className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
              >
                <Stamp className="w-4 h-4 mr-1.5" />
                {busy
                  ? 'Applying...'
                  : isBatch
                    ? `Watermark ${batch.items.length} Images (ZIP)`
                    : 'Apply Watermark'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && <StaleResultNotice />}

      {!isBatch && resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Watermarked preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_watermarked.${resultSnapshot.ext}`)}
              className="w-full sm:w-auto min-h-[44px] bg-foreground text-background hover:opacity-90"
            >
              <Download className="w-4 h-4 mr-1.5" />
              Download {resultSnapshot.ext.toUpperCase()}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ImageWatermarkTool;
