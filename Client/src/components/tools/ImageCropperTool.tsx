import { useEffect, useState } from 'react';
import { Crop, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';
import CropCanvasOverlay from './CropCanvas';

type AspectPreset =
  | 'free'
  | '1:1'
  | 'passport-in-eu'
  | 'passport-us'
  | '16:9'
  | '9:16'
  | '4:5';

const PRESET_META: Record<
  AspectPreset,
  { label: string; ratio: number | null; printPx?: { w: number; h: number; note: string } }
> = {
  free: { label: 'Free', ratio: null },
  '1:1': { label: '1:1', ratio: 1 },
  'passport-in-eu': {
    label: 'Passport 35×45 mm',
    ratio: 35 / 45,
    printPx: { w: 413, h: 531, note: 'India / EU / UK (35×45 mm @ 300 DPI)' },
  },
  'passport-us': {
    label: 'Passport 2×2 in',
    ratio: 1,
    printPx: { w: 600, h: 600, note: 'US / Visa Square (2×2 in @ 300 DPI)' },
  },
  '16:9': { label: '16:9', ratio: 16 / 9 },
  '9:16': { label: '9:16', ratio: 9 / 16 },
  '4:5': { label: '4:5', ratio: 4 / 5 },
};

const ImageCropperTool = () => {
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
  const [preset, setPreset] = useState<AspectPreset>('free');
  const [resizeToPrintPx, setResizeToPrintPx] = useState(true);
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 100, h: 100 });
  const [drafts, setDrafts] = useState({ x: '0', y: '0', w: '100', h: '100' });
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [clampNote, setClampNote] = useState('');

  const passportTarget = PRESET_META[preset].printPx;
  const targetOutW = passportTarget && resizeToPrintPx ? passportTarget.w : Math.max(1, crop.w);
  const targetOutH = passportTarget && resizeToPrintPx ? passportTarget.h : Math.max(1, crop.h);

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${crop.x}:${crop.y}:${crop.w}:${crop.h}:${outputMime}:${passportTarget ? resizeToPrintPx : 'native'}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  useEffect(() => {
    setDrafts({
      x: String(crop.x),
      y: String(crop.y),
      w: String(crop.w),
      h: String(crop.h),
    });
  }, [crop.x, crop.y, crop.w, crop.h]);

  const applyPreset = (nextPreset: AspectPreset, imgW: number, imgH: number) => {
    setPreset(nextPreset);
    const ratio = PRESET_META[nextPreset].ratio;
    if (!ratio) {
      setCrop({
        x: Math.round(imgW * 0.1),
        y: Math.round(imgH * 0.1),
        w: Math.max(1, Math.round(imgW * 0.8)),
        h: Math.max(1, Math.round(imgH * 0.8)),
      });
      return;
    }
    let w = imgW;
    let h = Math.round(w / ratio);
    if (h > imgH) {
      h = imgH;
      w = Math.round(h * ratio);
    }
    setCrop({
      x: Math.max(0, Math.round((imgW - w) / 2)),
      y: Math.max(0, Math.round((imgH - h) / 2)),
      w: Math.max(1, w),
      h: Math.max(1, h),
    });
  };

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded, width, height }) => {
      applyPreset('free', width, height);
      if (loaded.type === 'image/jpeg') setOutputMime('image/jpeg');
      else if (loaded.type === 'image/webp') setOutputMime('image/webp');
      else setOutputMime('image/png');
    });

  const commitCropField = (field: 'x' | 'y' | 'w' | 'h', rawText: string) => {
    const min = field === 'w' || field === 'h' ? 1 : 0;
    const raw = parseInt(rawText.trim(), 10);
    if (!Number.isFinite(raw)) {
      setDrafts({
        x: String(crop.x),
        y: String(crop.y),
        w: String(crop.w),
        h: String(crop.h),
      });
      setClampNote(`Enter a whole pixel value (${min} or higher).`);
      return;
    }
    setPreset('free');
    setCrop((prev) => {
      const next = { ...prev, [field]: Math.max(min, raw) };
      const boundedX = Math.min(next.x, Math.max(0, dims.w - 1));
      const boundedY = Math.min(next.y, Math.max(0, dims.h - 1));
      const boundedW = Math.min(next.w, Math.max(1, dims.w - boundedX));
      const boundedH = Math.min(next.h, Math.max(1, dims.h - boundedY));
      const bounded = { x: boundedX, y: boundedY, w: boundedW, h: boundedH };
      if (bounded[field] !== raw) {
        setClampNote(`Adjusted ${field.toUpperCase()} from ${raw}px to ${bounded[field]}px to stay within ${dims.w}×${dims.h} image bounds.`);
      } else {
        setClampNote('');
      }
      return bounded;
    });
  };

  const handleCrop = () =>
    exportImage(
      outputMime,
      0.92,
      (img, { createCanvas }) => {
        const { canvas, ctx } = createCanvas(targetOutW, targetOutH);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, targetOutW, targetOutH);
        return canvas;
      },
      'Crop failed.',
      settingsKey
    );

  const handleReset = () => reset(() => setClampNote(''));

  const handleResetSettings = () => {
    applyPreset('free', dims.w, dims.h);
    setClampNote('');
  };

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
          title="Drop an image to crop locally"
          formatsLabel="PNG, JPG, WebP, SVG, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && dims.w > 0 && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-5">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
            onFileSelected={handleFileSelected}
          />

          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <div className="relative inline-block max-w-full overflow-hidden rounded border border-border">
              <img src={previewUrl} alt="Crop preview" className="max-h-[320px] max-w-full w-auto block" />
              <CropCanvasOverlay
                mediaWidth={dims.w}
                mediaHeight={dims.h}
                crop={crop}
                minSize={20}
                disabled={isProcessing}
                onChange={(next) => {
                  setPreset('free');
                  setClampNote('');
                  setCrop(next);
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(Object.keys(PRESET_META) as AspectPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={preset === p}
                onClick={() => applyPreset(p, dims.w, dims.h)}
                className={`min-h-[40px] px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                  preset === p
                    ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                }`}
              >
                {PRESET_META[p].label}
              </button>
            ))}
          </div>

          {passportTarget && (
            <div className="p-3 rounded-md bg-background border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
              <span className="text-muted-foreground">{passportTarget.note}</span>
              <label className="inline-flex items-center gap-2 cursor-pointer text-foreground font-semibold shrink-0">
                <input
                  type="checkbox"
                  checked={resizeToPrintPx}
                  onChange={(e) => setResizeToPrintPx(e.target.checked)}
                  className="w-4 h-4 accent-lime-600"
                />
                <span>Resize to 300 DPI ({passportTarget.w}×{passportTarget.h} px)</span>
              </label>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {([
              { key: 'x', label: 'X (px)' },
              { key: 'y', label: 'Y (px)' },
              { key: 'w', label: 'Width (px)' },
              { key: 'h', label: 'Height (px)' },
            ] as const).map((f) => (
              <div key={f.key} className="space-y-1">
                <label className="text-xs font-mono text-muted-foreground block">{f.label}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={f.key === 'w' || f.key === 'h' ? 1 : 0}
                  value={drafts[f.key]}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [f.key]: e.target.value }))}
                  onBlur={(e) => commitCropField(f.key, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitCropField(f.key, e.currentTarget.value);
                    }
                  }}
                  className="w-full h-11 px-2.5 text-sm font-mono bg-background border border-border rounded-md"
                />
              </div>
            ))}
          </div>

          {clampNote && (
            <p className="text-xs font-mono text-amber-800 dark:text-amber-300">{clampNote}</p>
          )}

          <EstimatePanel
            items={[
              { label: 'Output size', value: `${targetOutW}×${targetOutH}` },
              { label: 'Source', value: `${dims.w}×${dims.h}` },
              { label: 'Aspect', value: PRESET_META[preset].label },
              { label: 'Format', value: outputMime.split('/')[1]?.toUpperCase() || 'PNG' },
            ]}
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="grid grid-cols-3 sm:inline-flex gap-1 rounded-md border border-border bg-background p-1">
              {([
                { id: 'image/png', label: 'PNG' },
                { id: 'image/jpeg', label: 'JPG' },
                { id: 'image/webp', label: 'WEBP' },
              ] as const).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={outputMime === fmt.id}
                  onClick={() => setOutputMime(fmt.id)}
                  className={`min-h-[40px] px-3 text-xs font-mono rounded-sm transition-colors ${
                    outputMime === fmt.id
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleCrop}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Crop className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Cropping...' : 'Crop Image'}
            </Button>
          </div>
        </div>
      )}

      {isResultStale && <StaleResultNotice />}

      {resultBlob && resultUrl && resultSnapshot && sourceFile && (
        <div className="p-5 rounded-lg border border-foreground/20 bg-card space-y-4">
          <ToolResultHeader
            formatLabel={`${resultSnapshot.ext.toUpperCase()} · ${resultSnapshot.width}×${resultSnapshot.height}`}
            sizeBytes={resultSnapshot.size}
            onReset={handleReset}
          />
          <div className="flex justify-center bg-secondary/40 rounded-md p-3">
            <img src={resultUrl} alt="Cropped preview" className="max-h-[280px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_cropped.${resultSnapshot.ext}`)}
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

export default ImageCropperTool;
