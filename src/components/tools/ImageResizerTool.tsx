import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  Lock,
  Maximize2,
  RotateCcw,
  Unlock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { NumberField } from '@/components/ui/number-field';
import { SegmentedControl } from '@/components/ui/segmented';
import { ColorPicker } from '@/components/ui/color-picker';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  computeImageResizePlacement,
  IMAGE_RESIZE_PRESETS,
  type ImageResizeFitMode,
  type ImageResizePreset,
} from '@/lib/imageEnhance';
import {
  downloadBlob,
  formatExtForMime,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useIsMobile } from '@/lib/useIsMobile';
import { useImageBatch } from '@/lib/useImageBatch';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { BatchImagePanel } from './BatchImagePanel';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

const MAX_DIM = 8192;
const PERCENT_PRESETS = [25, 50, 75, 150, 200];

const ImageResizerTool = () => {
  const {
    sourceFile,
    previewUrl,
    dims: origDims,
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

  const [mode, setMode] = useState<'pixels' | 'percent'>('pixels');
  const [width, setWidth] = useState(800);
  const [height, setHeight] = useState(600);
  const [percent, setPercent] = useState(50);
  const [lockAspect, setLockAspect] = useState(true);
  const [fitMode, setFitMode] = useState<ImageResizeFitMode>('cover');
  const [fitBackdrop, setFitBackdrop] = useState<'transparent' | string>('#ffffff');
  const [presetGroup, setPresetGroup] = useState<'social' | 'print'>('social');
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isMobile = useIsMobile();

  const isBatch = batch.items.length > 0;
  const targetW =
    mode === 'percent' ? Math.max(1, Math.round((origDims.w * percent) / 100)) : width;
  const targetH =
    mode === 'percent' ? Math.max(1, Math.round((origDims.h * percent) / 100)) : height;
  const effectiveFitBackdrop =
    outputMime === 'image/jpeg' && fitBackdrop === 'transparent' ? '#ffffff' : fitBackdrop;
  const aspectDiffers =
    !isBatch &&
    origDims.w > 0 &&
    origDims.h > 0 &&
    Math.abs(origDims.w / origDims.h - targetW / targetH) > 0.01;
  const activeFitMode: ImageResizeFitMode =
    mode === 'percent' || lockAspect ? 'contain' : fitMode;

  const modeKey =
    mode === 'percent'
      ? `pct:${percent}`
      : `px:${width}x${height}:lock${lockAspect}:${activeFitMode}:${effectiveFitBackdrop}`;
  const settingsKey = isBatch
    ? `batch:${batch.items.map((i) => `${i.id}:${i.file.size}`).join('|')}:${modeKey}:${outputMime}`
    : sourceFile
      ? `${sourceFile.name}:${sourceFile.size}:${targetW}x${targetH}:${activeFitMode}:${effectiveFitBackdrop}:${outputMime}`
      : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
    batch.syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey, batch.syncSettingsKey]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded, width: w, height: h }) => {
      setWidth(w);
      setHeight(h);
      if (loaded.type === 'image/jpeg') setOutputMime('image/jpeg');
      else if (loaded.type === 'image/webp') setOutputMime('image/webp');
      else setOutputMime('image/png');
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

  const setDimension = (axis: 'w' | 'h', value: number) => {
    const clean = Math.max(1, Math.min(MAX_DIM, Math.round(value)));
    if (axis === 'w') {
      setWidth(clean);
      if (!isBatch && lockAspect && origDims.w > 0) {
        setHeight(Math.max(1, Math.min(MAX_DIM, Math.round((clean * origDims.h) / origDims.w))));
      }
    } else {
      setHeight(clean);
      if (!isBatch && lockAspect && origDims.h > 0) {
        setWidth(Math.max(1, Math.min(MAX_DIM, Math.round((clean * origDims.w) / origDims.h))));
      }
    }
  };

  const resizeDraw = (
    img: HTMLImageElement,
    { createCanvas }: { createCanvas: (w: number, h: number) => { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } }
  ) => {
    const iw = img.naturalWidth || origDims.w || 1;
    const ih = img.naturalHeight || origDims.h || 1;
    let outW: number;
    let outH: number;
    if (mode === 'percent') {
      outW = Math.max(1, Math.min(MAX_DIM, Math.round((iw * percent) / 100)));
      outH = Math.max(1, Math.min(MAX_DIM, Math.round((ih * percent) / 100)));
    } else if (isBatch && lockAspect) {
      outW = Math.max(1, Math.min(MAX_DIM, width));
      outH = Math.max(1, Math.min(MAX_DIM, Math.round((outW * ih) / iw)));
    } else {
      outW = targetW;
      outH = targetH;
    }
    const { canvas, ctx } = createCanvas(outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const placement = computeImageResizePlacement(iw, ih, outW, outH, activeFitMode);
    if (activeFitMode === 'contain' && effectiveFitBackdrop !== 'transparent') {
      ctx.fillStyle = effectiveFitBackdrop;
      ctx.fillRect(0, 0, placement.outW, placement.outH);
    }
    ctx.drawImage(img, placement.drawX, placement.drawY, placement.drawW, placement.drawH);
    return canvas;
  };

  const applyPreset = (preset: ImageResizePreset) => {
    setMode('pixels');
    setWidth(preset.w);
    setHeight(preset.h);
    if (isBatch || !origDims.w || Math.abs(origDims.w / origDims.h - preset.w / preset.h) > 0.01) {
      setLockAspect(false);
    }
  };

  const toggleAspectLock = () => {
    setLockAspect((prev) => {
      const next = !prev;
      if (next && !isBatch && origDims.w > 0 && origDims.h > 0) {
        setHeight(Math.max(1, Math.min(MAX_DIM, Math.round((width * origDims.h) / origDims.w))));
      }
      return next;
    });
  };

  const handleResize = () => {
    if (!isBatch && (targetW > MAX_DIM || targetH > MAX_DIM)) {
      setError(`Maximum supported dimension is ${MAX_DIM} px.`);
      return;
    }
    if (isBatch) {
      const ext = formatExtForMime(outputMime);
      return batch.runBatch({
        settingsKey,
        outputMime,
        quality: 0.92,
        zipName: `razwebtools_resized_${batch.items.length}.zip`,
        filenameFor: (file) => `${stripExtension(file.name)}_resized.${ext}`,
        draw: resizeDraw,
      });
    }
    return exportImage(outputMime, 0.92, resizeDraw, 'Resize failed.', settingsKey);
  };

  const handleReset = () => {
    batch.clearAll();
    reset();
  };

  const handleResetSettings = () => {
    setMode('pixels');
    setWidth(origDims.w || 800);
    setHeight(origDims.h || 600);
    setPercent(50);
    setLockAspect(true);
    setFitMode('cover');
    setFitBackdrop('#ffffff');
  };

  const isUpscaling =
    !isBatch && origDims.w > 0 && origDims.h > 0 && (targetW > origDims.w || targetH > origDims.h);
  const outputIsLarger = Boolean(
    sourceFile && resultSnapshot && resultSnapshot.size > sourceFile.size * 1.1
  );
  const activeError = isBatch ? batch.error : error;
  const busy = isBatch ? batch.processing : isProcessing;
  const hasFreshResult = Boolean(!isBatch && resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (mode !== 'pixels' ? 1 : 0) +
    (!lockAspect ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Social &amp; print presets</span>
          <SegmentedControl
            value={presetGroup}
            onValueChange={setPresetGroup}
            ariaLabel="Preset group"
            size="sm"
            options={[
              { value: 'social', label: 'Social', disabled: busy },
              { value: 'print', label: 'Print 300 DPI', disabled: busy },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {IMAGE_RESIZE_PRESETS.filter((p) => p.group === presetGroup).map((preset) => {
            const active = width === preset.w && height === preset.h;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => applyPreset(preset)}
                className={`min-h-[42px] px-2.5 py-1 text-left text-xs rounded-md border transition-colors ${
                  active
                    ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                    : 'border-border-control bg-card text-foreground hover:border-border-strong'
                }`}
              >
                <span className="block leading-tight">{preset.label}</span>
                <span className="block font-mono text-[10px] text-muted-foreground leading-tight mt-0.5 tabular-nums">
                  {preset.w}×{preset.h}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {!lockAspect && mode === 'pixels' && (
        <div className="space-y-2.5 pt-3 border-t border-border-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <span>Aspect fit</span>
              <HelpTooltip
                label="About Fit, Fill, and Stretch"
                text="Fill crops edges evenly to fill the frame. Fit keeps the whole image inside padding. Stretch scales width and height independently."
              />
            </span>
            <SegmentedControl
              value={fitMode}
              onValueChange={setFitMode}
              ariaLabel="Aspect fit mode"
              size="sm"
              options={[
                { value: 'cover', label: 'Fill', disabled: busy },
                { value: 'contain', label: 'Fit', disabled: busy },
                { value: 'stretch', label: 'Stretch', disabled: busy },
              ]}
            />
          </div>

          {fitMode === 'contain' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Backdrop</span>
              {([
                { label: 'Transparent', val: 'transparent', locked: outputMime === 'image/jpeg' },
                { label: 'White', val: '#ffffff', locked: false },
                { label: 'Black', val: '#141413', locked: false },
              ] as const).map((bg) => (
                <button
                  key={bg.val}
                  type="button"
                  disabled={busy || bg.locked}
                  aria-pressed={effectiveFitBackdrop === bg.val}
                  onClick={() => setFitBackdrop(bg.val)}
                  className={`min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors disabled:opacity-40 ${
                    effectiveFitBackdrop === bg.val
                      ? 'border-primary bg-primary-soft text-primary-ink'
                      : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {bg.label}
                </button>
              ))}
              <ColorPicker
                value={effectiveFitBackdrop === 'transparent' ? '#ffffff' : effectiveFitBackdrop}
                ariaLabel="Custom fit backdrop color"
                disabled={busy}
                onValueChange={setFitBackdrop}
              />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border-subtle">
        <SegmentedControl
          value={outputMime}
          onValueChange={setOutputMime}
          ariaLabel="Output format"
          size="sm"
          options={[
            { value: 'image/png', label: 'PNG', disabled: busy },
            { value: 'image/jpeg', label: 'JPG', disabled: busy },
            { value: 'image/webp', label: 'WEBP', disabled: busy },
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
        ref={promoteInputRef}
        type="file"
        multiple
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
        className="hidden"
        onChange={(e) => {
          promoteToBatch(e.target.files);
          e.target.value = '';
        }}
      />

      {!sourceFile && !isBatch && (
        <div className="space-y-3">
          <FileDropzone
            kind="image"
            multiple
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
            title="Drop 1 or multiple images to resize"
            formatsHint="PNG, JPG, WebP, SVG, GIF, BMP · px or %"
            limitHint="Max 50 MB each · up to 30 batch"
            onFiles={(files) => {
              if (files.length === 1) void handleFileSelected(files[0]);
              else if (files.length > 1) handleFilesSelected(files);
            }}
          />
          {activeError && (
            <ToolErrorBanner
              message={activeError}
              onRetry={() => (isBatch ? batch.setError('') : setError(''))}
            />
          )}
        </div>
      )}

      {(isBatch || (sourceFile && previewUrl)) && (
        <div className="relative rounded-xl border border-border-subtle bg-card shadow-[var(--shadow-bench)] overflow-hidden">
          <div
            inert={busy || undefined}
            aria-hidden={busy || undefined}
            className="divide-y divide-border-subtle"
          >
            {isBatch ? (
              <div className="p-4 sm:p-5">
                <BatchImagePanel
                  items={batch.items}
                  results={batch.results}
                  zipBlob={batch.zipBlob}
                  zipFilename={batch.zipFilename}
                  processing={batch.processing}
                  progress={batch.progress}
                  isStale={batch.isStale}
                  accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.bmp"
                  onAddFiles={batch.addFiles}
                  onRemoveItem={batch.removeItem}
                  onReorderItem={batch.reorderItem}
                  onClearAll={handleReset}
                />
              </div>
            ) : (
              sourceFile && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1 sm:flex-initial">
                    <p className="truncate font-mono text-xs sm:text-sm font-semibold text-foreground" title={sourceFile.name}>
                      {sourceFile.name}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {formatBytes(sourceFile.size)} · {origDims.w}×{origDims.h} → {targetW}×{targetH}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:justify-end">
                    <div className="flex items-center gap-1">
                      <ActionTooltip label="Add images for batch">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Add images for batch ZIP"
                          disabled={busy}
                          onClick={() => promoteInputRef.current?.click()}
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
                          disabled={busy}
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
                      controlsId="img-resize-customize"
                      modifiedCount={modifiedCount}
                      className="ml-auto sm:ml-0"
                    />

                    {hasFreshResult && resultBlob && resultSnapshot ? (
                      <Button
                        type="button"
                        onClick={() => {
                          downloadBlob(
                            resultBlob,
                            `${stripExtension(sourceFile.name)}_${resultSnapshot.width}x${resultSnapshot.height}.${resultSnapshot.ext}`
                          );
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
                        loading={busy}
                        disabled={busy}
                        onClick={handleResize}
                        className="w-full sm:w-auto sm:min-w-[144px]"
                      >
                        {!busy && <Maximize2 className="size-4" />}
                        Resize image
                      </Button>
                    )}
                  </div>
                </div>
              )
            )}

            {!isBatch && !isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-resize-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {!isBatch && isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize resize"
                description="Choose social/print presets, aspect fit, and format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            {!isBatch && previewUrl && origDims.w > 0 && (() => {
              const previewPlacement = computeImageResizePlacement(
                origDims.w,
                origDims.h,
                targetW,
                targetH,
                activeFitMode
              );
              const scale = 220 / Math.max(previewPlacement.outW, previewPlacement.outH);
              const frameW = Math.max(48, Math.round(previewPlacement.outW * scale));
              const frameH = Math.max(48, Math.round(previewPlacement.outH * scale));
              const drawW = Math.round(previewPlacement.drawW * scale);
              const drawH = Math.round(previewPlacement.drawH * scale);
              const drawX = Math.round(previewPlacement.drawX * scale);
              const drawY = Math.round(previewPlacement.drawY * scale);
              const showCoverOverhang =
                aspectDiffers &&
                activeFitMode === 'cover' &&
                (previewPlacement.croppedPxX > 0 || previewPlacement.croppedPxY > 0);
              const showFitPad =
                aspectDiffers &&
                activeFitMode === 'contain' &&
                (previewPlacement.padPxX > 0 || previewPlacement.padPxY > 0);

              return (
                <div className="p-4 sm:p-5 bg-surface-sunken/55 flex flex-col items-center gap-2 overflow-hidden">
                  <div className="relative" style={{ width: `${frameW}px`, height: `${frameH}px` }}>
                    {showCoverOverhang && (
                      <img
                        src={previewUrl}
                        alt=""
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: `${drawX}px`,
                          top: `${drawY}px`,
                          width: `${drawW}px`,
                          height: `${drawH}px`,
                          maxWidth: 'none',
                        }}
                        className="opacity-25 pointer-events-none select-none"
                      />
                    )}
                    <div
                      style={{
                        width: `${frameW}px`,
                        height: `${frameH}px`,
                        ...(effectiveFitBackdrop === 'transparent'
                          ? {
                              backgroundImage:
                                'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                              backgroundSize: '14px 14px',
                              backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                              backgroundColor: '#ffffff',
                            }
                          : { backgroundColor: effectiveFitBackdrop }),
                      }}
                      className={`relative rounded overflow-hidden shadow-sm ${
                        showCoverOverhang
                          ? 'border-2 border-dashed border-warning-ink/80'
                          : 'border border-border-subtle'
                      }`}
                    >
                      <img
                        src={previewUrl}
                        alt={`Target ${targetW}×${targetH} resize preview`}
                        style={{
                          position: 'absolute',
                          left: `${drawX}px`,
                          top: `${drawY}px`,
                          width: `${drawW}px`,
                          height: `${drawH}px`,
                          maxWidth: 'none',
                        }}
                      />
                      {showFitPad && (
                        <div
                          aria-hidden="true"
                          style={{
                            left: `${drawX}px`,
                            top: `${drawY}px`,
                            width: `${drawW}px`,
                            height: `${drawH}px`,
                          }}
                          className="pointer-events-none absolute border border-dashed border-primary/70"
                        />
                      )}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {targetW}×{targetH} px
                    {showCoverOverhang
                      ? ' · Fill crops edges'
                      : showFitPad
                        ? ' · Fit adds padding'
                        : aspectDiffers && activeFitMode === 'stretch'
                          ? ' · Stretched'
                          : ''}
                  </span>
                </div>
              );
            })()}

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                  value={mode}
                  onValueChange={setMode}
                  ariaLabel="Resize mode"
                  size="sm"
                  options={[
                    { value: 'pixels', label: 'Pixels', disabled: busy },
                    { value: 'percent', label: 'Percent', disabled: busy },
                  ]}
                />

                {mode === 'pixels' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={toggleAspectLock}
                  >
                    {lockAspect ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                    {lockAspect ? 'Aspect locked' : 'Free aspect'}
                  </Button>
                )}
              </div>

              {mode === 'pixels' ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="resize-w" className="text-xs font-medium text-muted-foreground block">
                      Width
                    </label>
                    <NumberField
                      id="resize-w"
                      value={width}
                      onValueChange={(v) => setDimension('w', v)}
                      min={1}
                      max={MAX_DIM}
                      step={10}
                      unit="px"
                      ariaLabel="Width in pixels"
                      disabled={busy}
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="resize-h" className="text-xs font-medium text-muted-foreground block">
                      Height {isBatch && lockAspect ? '(auto)' : ''}
                    </label>
                    <NumberField
                      id="resize-h"
                      value={height}
                      onValueChange={(v) => setDimension('h', v)}
                      min={1}
                      max={MAX_DIM}
                      step={10}
                      unit="px"
                      ariaLabel="Height in pixels"
                      disabled={busy || (isBatch && lockAspect)}
                      className="w-full"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {PERCENT_PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={percent === p}
                        disabled={busy}
                        onClick={() => setPercent(p)}
                        className={`min-h-[36px] px-3 text-xs font-mono rounded-md border transition-colors ${
                          percent === p
                            ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                            : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {p}%
                      </button>
                    ))}
                  </div>
                  <SliderField
                    label="Scale"
                    value={percent}
                    unit="%"
                    min={10}
                    max={300}
                    step={5}
                    disabled={busy}
                    onValueChange={setPercent}
                  />
                </div>
              )}

              {isBatch && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle">
                  <CustomizeToggle
                    open={customizeOpen}
                    onToggle={() => setCustomizeOpen((v) => !v)}
                    controlsId="img-resize-batch-customize"
                    modifiedCount={modifiedCount}
                  />
                  <Button
                    type="button"
                    loading={busy}
                    disabled={busy}
                    onClick={handleResize}
                    className="w-full sm:w-auto sm:min-w-[180px]"
                  >
                    {!busy && <Maximize2 className="size-4" />}
                    Resize {batch.items.length} (ZIP)
                  </Button>
                </div>
              )}

              {isBatch && !isMobile && (
                <CollapsiblePanel open={customizeOpen} id="img-resize-batch-customize">
                  <div className="pt-3 border-t border-border-subtle">{customizeFields}</div>
                </CollapsiblePanel>
              )}
              {isBatch && isMobile && (
                <AppDrawer
                  open={customizeOpen}
                  onOpenChange={setCustomizeOpen}
                  title="Customize resize"
                  description="Choose social/print presets, aspect fit, and format."
                >
                  {customizeFields}
                </AppDrawer>
              )}

              {isUpscaling && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Upscaling above {origDims.w}×{origDims.h} increases file size without adding real detail.</span>
                </p>
              )}

              {((!isBatch && isResultStale) || (isBatch && batch.isStale)) && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Resize settings changed. Run again to update the download.
                </p>
              )}
              {activeError && (
                <ToolErrorBanner
                  message={activeError}
                  onRetry={() => (isBatch ? batch.setError('') : setError(''))}
                />
              )}
            </div>
          </div>

          {hasFreshResult && resultBlob && resultUrl && resultSnapshot && sourceFile && (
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
                      {resultSnapshot.width}×{resultSnapshot.height} · {formatBytes(resultSnapshot.size)}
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
                      downloadBlob(
                        resultBlob,
                        `${stripExtension(sourceFile.name)}_${resultSnapshot.width}x${resultSnapshot.height}.${resultSnapshot.ext}`
                      );
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              {outputIsLarger && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Output ({formatBytes(resultSnapshot.size)}) is larger than original. Try WebP or JPG for a smaller file.</span>
                </p>
              )}
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Resized preview" className="max-h-[260px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={busy}
            title={isBatch ? 'Resizing images…' : 'Resizing image…'}
            progress={isBatch && batch.progress.total > 0 ? Math.round((batch.progress.done / batch.progress.total) * 100) : null}
            stage="process"
            detail={isBatch ? `${batch.progress.done} of ${batch.progress.total} done` : `Exporting ${targetW}×${targetH} locally`}
          />
        </div>
      )}
    </div>
  );
};

export default ImageResizerTool;
