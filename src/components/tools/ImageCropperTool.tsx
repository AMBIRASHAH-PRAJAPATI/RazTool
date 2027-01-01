import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  Download,
  FilePlus2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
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
import { useIsMobile } from '@/lib/useIsMobile';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { useSnapshotHistory } from '@/lib/useSnapshotHistory';
import {
  ToolErrorBanner,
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
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();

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

  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (preset !== 'free' ? 1 : 0) +
    (maxKbDraft.trim() ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="space-y-2">
        <span className="text-xs font-semibold text-foreground block">Exact crop region (px)</span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {([
            { key: 'x', label: 'X (px)' },
            { key: 'y', label: 'Y (px)' },
            { key: 'w', label: 'Width (px)' },
            { key: 'h', label: 'Height (px)' },
          ] as const).map((f) => (
            <div key={f.key} className="space-y-1">
              <label htmlFor={`crop-px-${f.key}`} className="text-[11px] font-mono text-muted-foreground block">
                {f.label}
              </label>
              <Input
                id={`crop-px-${f.key}`}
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
                className="font-mono"
              />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2 pt-3 border-t border-border-subtle">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">Passport &amp; exam form presets</span>
          <HelpTooltip
            label="About form photo and signature presets"
            text="Applies standard dimensions and target KB limits for exam and ID portals. Always verify official portal rules."
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FORM_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => applyPreset(p.id, dims.w, dims.h)}
              className={`min-h-[38px] px-2.5 text-xs font-medium rounded-md border transition-colors ${
                preset === p.id
                  ? 'border-primary bg-primary-soft text-primary-ink'
                  : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {presetTarget && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
            <span className="text-muted-foreground">{presetTarget.note}.</span>
            <label htmlFor="crop-exact-px" className="inline-flex items-center gap-2 cursor-pointer text-foreground font-medium">
              <Checkbox
                id="crop-exact-px"
                checked={resizeToPrintPx}
                onCheckedChange={(checked) => {
                  history.pushSnapshot();
                  setResizeToPrintPx(checked === true);
                }}
              />
              <span>Exact size ({presetTarget.w}×{presetTarget.h} px)</span>
            </label>
          </div>
        )}
      </div>

      <div className="space-y-2 pt-3 border-t border-border-subtle">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor="crop-max-kb" className="text-xs font-semibold text-foreground">
              Max KB (optional)
            </label>
            <HelpTooltip
              label="How max KB limit works"
              text="Automatically lowers JPG or WebP quality so the cropped output fits under your KB target."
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
              className={`min-h-[36px] px-2.5 text-xs font-mono rounded-md border transition-colors ${
                !maxKbDraft.trim()
                  ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                  : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              None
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
                className={`min-h-[36px] px-2.5 text-xs font-mono rounded-md border transition-colors ${
                  maxKbDraft.trim() === String(kb)
                    ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                    : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {kb} KB
              </button>
            ))}
            <Input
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
                if (v.trim() && outputMime === 'image/png') setOutputMime('image/jpeg');
              }}
              placeholder="Custom"
              className="w-24 font-mono"
            />
          </div>
        </div>
        {parsedMaxKb.value && outputMime === 'image/png' && (
          <p className="text-xs text-warning-ink">
            Switch format from PNG to JPG or WebP to enforce the {parsedMaxKb.value} KB limit.
          </p>
        )}
        {parsedMaxKb.error && (
          <p className="text-xs font-medium text-destructive-ink" role="alert">
            {parsedMaxKb.error}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={outputMime}
          onValueChange={(fmt) => {
            if (outputMime !== fmt) {
              history.pushSnapshot();
              setOutputMime(fmt);
            }
          }}
          ariaLabel="Output format"
          size="sm"
          options={[
            { value: 'image/png', label: 'PNG' },
            { value: 'image/jpeg', label: 'JPG' },
            { value: 'image/webp', label: 'WEBP' },
          ]}
        />
        {modifiedCount > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={handleResetSettings}>
            Reset defaults
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileSelected(f);
          e.target.value = '';
        }}
      />

      {!sourceFile && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
            title="Drop an image to crop locally"
            formatsHint="PNG, JPG, WebP, SVG, GIF, BMP · free & form presets"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl && dims.w > 0 && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={isProcessing || undefined}
            aria-hidden={isProcessing || undefined}
            className="divide-y divide-border-subtle"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
              <div className="min-w-0 flex-1 sm:flex-initial">
                <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                  {sourceFile.name}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatBytes(sourceFile.size)} · {targetOutW}×{targetOutH} px · {outputMime.split('/')[1]?.toUpperCase()}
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
                      onClick={() => replaceInputRef.current?.click()}
                    >
                      <FilePlus2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Undo">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Undo"
                      disabled={!history.canUndo || isProcessing}
                      onClick={history.undo}
                    >
                      <Undo2 className="size-4" />
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Start over">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="Start over"
                      disabled={isProcessing}
                      onClick={handleReset}
                      className="text-muted-foreground hover:text-destructive-ink"
                    >
                      <RotateCcw className="size-4" />
                    </Button>
                  </ActionTooltip>
                </div>

                <CustomizeToggle
                  open={customizeOpen}
                  onToggle={() => setCustomizeOpen((v) => !v)}
                  controlsId="img-crop-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_cropped.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    <CheckCircle2 className="size-4" />
                    Download {resultSnapshot.ext.toUpperCase()}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    loading={isProcessing}
                    disabled={isProcessing || Boolean(parsedMaxKb.error)}
                    onClick={handleCrop}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <Crop className="size-4" />}
                    Crop image
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-crop-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize crop"
                description="Set exact pixels, passport presets, max KB, and format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={preset === p.id}
                    onClick={() => applyPreset(p.id, dims.w, dims.h)}
                    className={`min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
                      preset === p.id
                        ? 'border-primary bg-primary-soft text-primary-ink'
                        : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex justify-center bg-surface-sunken rounded-lg p-4">
                <div
                  onPointerDownCapture={history.beginGesture}
                  onPointerUpCapture={history.endGesture}
                  onPointerCancelCapture={history.endGesture}
                  className="relative inline-block max-w-full overflow-hidden rounded border border-border-subtle"
                >
                  <img src={previewUrl} alt="Crop preview" className="max-h-[360px] max-w-full w-auto block" />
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

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-4 sm:gap-x-5 gap-y-1.5 pt-2 border-t border-border-subtle text-xs font-mono text-muted-foreground tabular-nums">
                <span>Output: <strong className="text-foreground">{targetOutW}×{targetOutH}</strong></span>
                <span>Source: <strong className="text-foreground">{dims.w}×{dims.h}</strong></span>
                <span>At: <strong className="text-foreground">({crop.x}, {crop.y})</strong></span>
                <span>{activeTargetBytes ? `≤ ${parsedMaxKb.value} KB` : activeMeta.label}</span>
              </div>

              {clampNote && <p className="text-xs text-warning-ink">{clampNote}</p>}
              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Crop changed. Run again to update the download.
                </p>
              )}
              {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
            </div>
          </div>

          {hasFreshResult && resultBlob && resultUrl && resultSnapshot && (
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
                      {stripExtension(sourceFile.name)}_cropped.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
                    </p>
                  </div>
                </div>
                <ActionTooltip label={`Download ${resultSnapshot.ext.toUpperCase()}`}>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={`Download ${resultSnapshot.ext.toUpperCase()}`}
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_cropped.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {activeTargetBytes && resultSnapshot.size > activeTargetBytes && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Smallest {resultSnapshot.ext.toUpperCase()} is {formatBytes(resultSnapshot.size)} (above {parsedMaxKb.value} KB). Switch to WebP or choose smaller dimensions.</span>
                </p>
              )}
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Cropped preview" className="max-h-[260px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Cropping image…"
            progress={null}
            stage="process"
            detail={`Exporting ${targetOutW}×${targetOutH} locally`}
          />
        </div>
      )}
    </div>
  );
};

export default ImageCropperTool;
