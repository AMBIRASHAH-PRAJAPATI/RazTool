import { useEffect, useState } from 'react';
import { AlertTriangle, Crop, Download, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import {
  CROP_PRESET_LIST,
  CROP_PRESET_MAP,
  parseOptionalFormMaxKb,
  type CropPresetId,
} from '@/lib/formCropPresets';
import {
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
  ImageFileHeader,
  MediaDropzone,
  PrecisionControlsMenu,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  formatBytes,
} from './ToolWorkspaceShell';
import CropCanvasOverlay from './CropCanvas';

interface CropSnapshot {
  preset: CropPresetId;
  resizeToPrintPx: boolean;
  maxKbDraft: string;
  crop: { x: number; y: number; w: number; h: number };
  outputMime: ImageOutputMime;
}

const ASPECT_PRESETS = CROP_PRESET_LIST.filter((p) => p.group === 'aspect');
const FORM_PRESETS = CROP_PRESET_LIST.filter((p) => p.group === 'form');
const KB_LIMIT_QUICK = [20, 30, 50, 100] as const;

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
  const [preset, setPreset] = useState<CropPresetId>('free');
  const [resizeToPrintPx, setResizeToPrintPx] = useState(true);
  const [maxKbDraft, setMaxKbDraft] = useState('');
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 100, h: 100 });
  const [drafts, setDrafts] = useState({ x: '0', y: '0', w: '100', h: '100' });
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [clampNote, setClampNote] = useState('');

  const history = useSnapshotHistory<CropSnapshot>(
    () => ({ preset, resizeToPrintPx, maxKbDraft, crop, outputMime }),
    (snap) => {
      setPreset(snap.preset);
      setResizeToPrintPx(snap.resizeToPrintPx);
      setMaxKbDraft(snap.maxKbDraft);
      setCrop(snap.crop);
      setOutputMime(snap.outputMime);
      setClampNote('');
    }
  );

  const activeMeta = CROP_PRESET_MAP[preset];
  const presetTarget = activeMeta.targetPx;
  const targetOutW = presetTarget && resizeToPrintPx ? presetTarget.w : Math.max(1, crop.w);
  const targetOutH = presetTarget && resizeToPrintPx ? presetTarget.h : Math.max(1, crop.h);
  const parsedMaxKb = parseOptionalFormMaxKb(maxKbDraft);
  const activeTargetBytes =
    parsedMaxKb.value && outputMime !== 'image/png' ? parsedMaxKb.value * 1024 : undefined;

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${crop.x}:${crop.y}:${crop.w}:${crop.h}:${outputMime}:${presetTarget ? resizeToPrintPx : 'native'}:${parsedMaxKb.value ?? 'nolimit'}`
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

  const applyPreset = (
    nextPreset: CropPresetId,
    imgW: number,
    imgH: number,
    recordHistory = true
  ) => {
    if (recordHistory) history.pushSnapshot();
    setPreset(nextPreset);
    const meta = CROP_PRESET_MAP[nextPreset];
    if (meta.group === 'form') {
      setResizeToPrintPx(true);
      if (meta.defaultMaxKb) {
        setMaxKbDraft(String(meta.defaultMaxKb));
        if (outputMime === 'image/png') setOutputMime('image/jpeg');
      }
    }
    const ratio = meta.ratio;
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
      history.clearHistory();
      setMaxKbDraft('');
      applyPreset('free', width, height, false);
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
    history.pushSnapshot();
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

  const handleCrop = () => {
    if (parsedMaxKb.error) return;
    return exportImage(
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
      settingsKey,
      activeTargetBytes
    );
  };

  const handleReset = () =>
    reset(() => {
      history.clearHistory();
      setClampNote('');
      setMaxKbDraft('');
    });

  const handleResetSettings = () => {
    history.pushSnapshot();
    setMaxKbDraft('');
    applyPreset('free', dims.w, dims.h, false);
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

      {!sourceFile && error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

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

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
              <div className="flex items-center gap-2">
                <ActionTooltip label="Undo">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label="Undo"
                    disabled={!history.canUndo || isProcessing}
                    onClick={history.undo}
                    className="min-h-[44px] min-w-[44px]"
                  >
                    <Undo2 className="w-4 h-4" />
                  </Button>
                </ActionTooltip>
                <span>
                  Selection: <strong className="text-foreground">{crop.w}×{crop.h} px</strong> at ({crop.x}, {crop.y})
                </span>
              </div>
              <PrecisionControlsMenu
                label="Controls"
                title="Crop Region (px)"
                disabled={isProcessing}
              >
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    { key: 'x', label: 'X (px)' },
                    { key: 'y', label: 'Y (px)' },
                    { key: 'w', label: 'Width (px)' },
                    { key: 'h', label: 'Height (px)' },
                  ] as const).map((f) => (
                    <div key={f.key} className="space-y-1">
                      <label className="text-[11px] font-mono text-muted-foreground block">{f.label}</label>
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
                        className="w-full h-11 px-2.5 text-xs font-mono bg-background border border-border rounded-md"
                      />
                    </div>
                  ))}
                </div>
                {clampNote && (
                  <p className="text-[11px] font-mono text-amber-800 dark:text-amber-300">{clampNote}</p>
                )}
              </PrecisionControlsMenu>
            </div>

            <div className="flex justify-center bg-secondary/40 rounded-md p-3">
              <div
                onPointerDownCapture={history.beginGesture}
                onPointerUpCapture={history.endGesture}
                onPointerCancelCapture={history.endGesture}
                className="relative inline-block max-w-full overflow-hidden rounded border border-border"
              >
                <img src={previewUrl} alt="Crop preview" className="max-h-[320px] max-w-full w-auto block" />
                <CropCanvasOverlay
                  mediaWidth={dims.w}
                  mediaHeight={dims.h}
                  crop={crop}
                  minSize={20}
                  disabled={isProcessing}
                  onChange={(next) => {
                    history.commitGestureOnce();
                    setPreset('free');
                    setClampNote('');
                    setCrop(next);
                  }}
                />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {ASPECT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={preset === p.id}
                  onClick={() => applyPreset(p.id, dims.w, dims.h)}
                  className={`min-h-[44px] px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                    preset === p.id
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-border/60">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-mono text-muted-foreground">
                  Passport, Form Photo &amp; Signature presets
                </span>
                <HelpTooltip
                  label="About form photo and signature presets"
                  text="Applies standard dimensions and target KB size limits for exam and ID portals. Always verify your portal's latest official size rules before uploading."
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {FORM_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={preset === p.id}
                    onClick={() => applyPreset(p.id, dims.w, dims.h)}
                    className={`min-h-[44px] px-3 py-1.5 text-xs font-mono rounded-md border transition-colors ${
                      preset === p.id
                        ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {presetTarget && (
            <div className="pt-3 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
              <span className="text-muted-foreground">
                {presetTarget.note}. Check official portal rules before uploading.
              </span>
              <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer text-foreground font-semibold shrink-0">
                <input
                  type="checkbox"
                  checked={resizeToPrintPx}
                  onChange={(e) => {
                    history.pushSnapshot();
                    setResizeToPrintPx(e.target.checked);
                  }}
                  className="w-4 h-4 accent-lime-600"
                />
                <span>Exact size ({presetTarget.w}×{presetTarget.h} px)</span>
              </label>
            </div>
          )}

          <div className="pt-3 border-t border-border/60 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="crop-max-kb" className="text-xs font-mono text-muted-foreground">
                  Max file size in KB (optional)
                </label>
                <HelpTooltip
                  label="How max KB limit works"
                  text="Automatically adjusts JPG or WebP compression so the cropped photo or signature fits under the target file size. Does not apply to PNG."
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={!maxKbDraft.trim()}
                  onClick={() => {
                    if (maxKbDraft.trim()) {
                      history.pushSnapshot();
                      setMaxKbDraft('');
                    }
                  }}
                  className={`min-h-[44px] px-2.5 text-xs font-mono rounded border transition-colors ${
                    !maxKbDraft.trim()
                      ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  No limit
                </button>
                {KB_LIMIT_QUICK.map((kb) => (
                  <button
                    key={kb}
                    type="button"
                    aria-pressed={maxKbDraft.trim() === String(kb)}
                    onClick={() => {
                      if (maxKbDraft.trim() !== String(kb)) history.pushSnapshot();
                      setMaxKbDraft(String(kb));
                      if (outputMime === 'image/png') setOutputMime('image/jpeg');
                    }}
                    className={`min-h-[44px] px-2.5 text-xs font-mono rounded border transition-colors ${
                      maxKbDraft.trim() === String(kb)
                        ? 'bg-accent text-accent-foreground border-foreground/30 font-semibold'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {kb} KB
                  </button>
                ))}
                <input
                  id="crop-max-kb"
                  type="text"
                  inputMode="numeric"
                  aria-label="Custom max file size in KB"
                  value={maxKbDraft}
                  onFocus={history.beginGesture}
                  onBlur={history.endGesture}
                  onChange={(e) => {
                    const v = e.target.value;
                    history.commitGestureOnce();
                    setMaxKbDraft(v);
                    if (v.trim() && outputMime === 'image/png') {
                      setOutputMime('image/jpeg');
                    }
                  }}
                  placeholder="Custom"
                  className="w-24 h-11 px-2.5 text-xs font-mono bg-background border border-border rounded-md"
                />
              </div>
            </div>
            {parsedMaxKb.value && outputMime === 'image/png' && (
              <p className="text-xs font-mono text-amber-800 dark:text-amber-300">
                Switch format below from PNG to JPG or WebP to enforce the {parsedMaxKb.value} KB limit.
              </p>
            )}
            {parsedMaxKb.error && (
              <p className="text-xs font-medium text-destructive" role="alert">
                {parsedMaxKb.error}
              </p>
            )}
          </div>

          {clampNote && (
            <p className="text-xs font-mono text-amber-800 dark:text-amber-300">{clampNote}</p>
          )}

          {/* Unboxed Inline Summary */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-4 sm:gap-x-5 gap-y-1.5 py-2.5 border-y border-border-subtle text-xs font-mono text-muted-foreground tabular-nums">
            <span>
              Output: <strong className="text-foreground">{targetOutW}×{targetOutH}</strong>
            </span>
            <span>
              Source: <strong className="text-foreground">{dims.w}×{dims.h}</strong>
            </span>
            <span>
              Preset: <strong className="text-foreground">{activeMeta.label}</strong>
            </span>
            <span>
              Max KB:{' '}
              <strong className="text-foreground">
                {activeTargetBytes ? `Target ≤ ${parsedMaxKb.value} KB` : 'No limit'}
              </strong>
            </span>
          </div>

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
                  onClick={() => {
                    if (outputMime !== fmt.id) {
                      history.pushSnapshot();
                      setOutputMime(fmt.id);
                    }
                  }}
                  className={`min-h-[44px] px-3 text-xs font-mono rounded-sm transition-colors ${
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
              disabled={isProcessing || Boolean(parsedMaxKb.error)}
              onClick={handleCrop}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Crop className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Cropping...' : 'Crop Image'}
            </Button>
          </div>
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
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
          {activeTargetBytes && resultSnapshot.size > activeTargetBytes && (
            <p
              role="status"
              aria-live="polite"
              className="flex items-start gap-2 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Smallest {resultSnapshot.ext.toUpperCase()} at {resultSnapshot.width}×{resultSnapshot.height} is {formatBytes(resultSnapshot.size)} (above {parsedMaxKb.value} KB). Switch to WebP or choose smaller dimensions if needed.
              </span>
            </p>
          )}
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
