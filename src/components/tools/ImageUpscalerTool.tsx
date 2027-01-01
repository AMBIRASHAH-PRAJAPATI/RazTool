import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
  Scaling,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  MAX_EXPORT_SIDE,
  MAX_PREVIEW_SIDE,
  computeTargetDimensions,
  renderEnhancedImage,
  type EnhanceSettings,
  type UpscaleFactor,
} from '@/lib/imageEnhance';
import {
  downloadBlob,
  stripExtension,
  type ImageOutputMime,
} from '@/lib/imageUtils';
import { useIsMobile } from '@/lib/useIsMobile';
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { ImageCompareStage } from './ImageCompareStage';
import {
  ToolErrorBanner,
  formatBytes,
} from './ToolWorkspaceShell';

type UpscalePreset = 'original' | 'crisp' | 'portrait' | 'balanced' | 'custom';

const SCALE_OPTIONS: UpscaleFactor[] = [1, 1.5, 2, 3, 4];

const PRESETS: {
  id: Exclude<UpscalePreset, 'custom'>;
  label: string;
  hint: string;
  values: Omit<EnhanceSettings, 'upscale' | 'smoothSkinOnly'>;
}[] = [
  {
    id: 'original',
    label: 'Original Color',
    hint: 'True hues + clean crispness',
    values: { smoothness: 0, clarity: 15, sharpen: 32, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 10 },
  },
  {
    id: 'crisp',
    label: 'Ultra Crisp',
    hint: 'Sharp text, UI & edges',
    values: { smoothness: 0, clarity: 24, sharpen: 52, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'portrait',
    label: 'Smooth Portrait',
    hint: 'Clean skin + sharp eyes',
    values: { smoothness: 45, clarity: 10, sharpen: 24, autoContrast: 5, exposure: 2, vibrance: 5, denoise: 18 },
  },
  {
    id: 'balanced',
    label: 'Balanced Tone',
    hint: 'Clarity & gentle contrast',
    values: { smoothness: 0, clarity: 18, sharpen: 32, autoContrast: 18, exposure: 2, vibrance: 8, denoise: 10 },
  },
];

const DEFAULT_SETTINGS: EnhanceSettings = {
  ...PRESETS[0].values,
  smoothSkinOnly: true,
  upscale: 2,
};

const ImageUpscalerTool = () => {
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

  const [preset, setPreset] = useState<UpscalePreset>('original');
  const [settings, setSettings] = useState<EnhanceSettings>(DEFAULT_SETTINGS);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [quality, setQuality] = useState(0.92);
  const [comparePct, setComparePct] = useState(50);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${settings.upscale}:${settings.clarity}:${settings.sharpen}:${settings.smoothness}:${settings.smoothSkinOnly}:${settings.denoise}:${settings.autoContrast}:${settings.exposure}:${settings.vibrance}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`
    : '';

  useEffect(() => {
    syncSettingsKey(settingsKey);
  }, [settingsKey, syncSettingsKey]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !previewUrl) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        const target = computeTargetDimensions(img.naturalWidth, img.naturalHeight, settings.upscale);
        const previewScale = Math.min(1, MAX_PREVIEW_SIDE / Math.max(target.width, target.height));
        const pw = Math.max(1, Math.round(target.width * previewScale));
        const ph = Math.max(1, Math.round(target.height * previewScale));
        const upscaled = renderEnhancedImage(img, settings, pw, ph, outputMime === 'image/jpeg');
        canvas.width = pw;
        canvas.height = ph;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(upscaled, 0, 0);
      };
      img.src = previewUrl;
    }, 35);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [previewUrl, settings, outputMime]);

  const handleFileSelected = (file: File) =>
    selectFile(file, ({ file: loaded }) => {
      setOutputMime(loaded.type === 'image/jpeg' ? 'image/jpeg' : loaded.type === 'image/webp' ? 'image/webp' : 'image/png');
      setComparePct(50);
    });

  const handlePreset = (next: Exclude<UpscalePreset, 'custom'>) => {
    const found = PRESETS.find((p) => p.id === next);
    if (!found) return;
    setPreset(next);
    setSettings((prev) => ({ ...prev, ...found.values }));
  };

  const updateSlider = <K extends keyof Omit<EnhanceSettings, 'upscale' | 'smoothSkinOnly'>>(
    key: K,
    value: number
  ) => {
    setPreset('custom');
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetSettings = () => {
    setPreset('original');
    setSettings(DEFAULT_SETTINGS);
    setQuality(0.92);
    setComparePct(50);
  };

  const handleReset = () => reset(handleResetSettings);

  const handleUpscale = () =>
    exportImage(
      outputMime,
      quality,
      (img) => {
        const target = computeTargetDimensions(img.naturalWidth, img.naturalHeight, settings.upscale);
        return renderEnhancedImage(img, settings, target.width, target.height, outputMime === 'image/jpeg');
      },
      'Upscaling failed.',
      settingsKey
    );

  const target =
    dims.w > 0 && dims.h > 0
      ? computeTargetDimensions(dims.w, dims.h, settings.upscale)
      : { width: 0, height: 0, capped: false };
  const outputLabel = outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG';
  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (preset !== 'original' ? 1 : 0) +
    (settings.upscale !== 2 ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const customizeFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={preset === item.id}
            onClick={() => handlePreset(item.id)}
            className={`min-h-[44px] px-3 py-1.5 text-left rounded-md border transition-colors ${
              preset === item.id
                ? 'border-primary bg-primary-soft text-primary-ink'
                : 'border-border-control bg-card text-foreground hover:border-border-strong'
            }`}
          >
            <div className="text-xs font-semibold">{item.label}</div>
            <div className="text-[11px] text-muted-foreground">{item.hint}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { key: 'clarity' as const, label: 'Clarity', min: 0, max: 100, val: settings.clarity },
          { key: 'sharpen' as const, label: 'Sharpen', min: 0, max: 100, val: settings.sharpen },
          { key: 'smoothness' as const, label: 'Skin smooth', min: 0, max: 100, val: settings.smoothness },
          { key: 'denoise' as const, label: 'Denoise', min: 0, max: 100, val: settings.denoise },
        ].map((item) => (
          <SliderField
            key={item.key}
            label={item.label}
            value={item.val}
            unit="%"
            min={item.min}
            max={item.max}
            onValueChange={(v) => updateSlider(item.key, v)}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-border-subtle">
        <div className="flex flex-wrap items-center gap-4">
          <SegmentedControl
            value={outputMime}
            onValueChange={setOutputMime}
            ariaLabel="Output format"
            size="sm"
            options={[
              { value: 'image/png', label: 'PNG' },
              { value: 'image/jpeg', label: 'JPG' },
              { value: 'image/webp', label: 'WEBP' },
            ]}
          />
          {outputMime !== 'image/png' && (
            <div className="min-w-[160px]">
              <SliderField
                label="Quality"
                value={Math.round(quality * 100)}
                unit="%"
                min={60}
                max={100}
                step={2}
                onValueChange={(v) => setQuality(v / 100)}
              />
            </div>
          )}
        </div>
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
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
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
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            title="Drop an image to upscale 1.5×–4×"
            formatsHint="PNG, JPG, WebP, GIF, BMP · Lanczos-3 + sharpen"
            limitHint="Max 50 MB"
            onFiles={(files) => {
              if (files[0]) void handleFileSelected(files[0]);
            }}
          />
          {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}
        </div>
      )}

      {sourceFile && previewUrl && (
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
                  {formatBytes(sourceFile.size)} · {dims.w}×{dims.h}
                  {target.width > 0 ? ` → ${target.width}×${target.height}` : ''} · {outputLabel}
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
                  controlsId="img-upscale-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(
                        resultBlob,
                        `${stripExtension(sourceFile.name)}_${settings.upscale}x.${resultSnapshot.ext}`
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
                    loading={isProcessing}
                    disabled={isProcessing}
                    onClick={handleUpscale}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <Scaling className="size-4" />}
                    Upscale {settings.upscale}×
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-upscale-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize upscaler"
                description="Choose preset, detail sliders, and output format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-foreground">Scale factor</span>
                <SegmentedControl
                  value={String(settings.upscale)}
                  onValueChange={(v) => setSettings((prev) => ({ ...prev, upscale: Number(v) as UpscaleFactor }))}
                  ariaLabel="Scale factor"
                  size="sm"
                  options={SCALE_OPTIONS.map((factor) => ({
                    value: String(factor),
                    label: `${factor}×`,
                  }))}
                />
              </div>

              <ImageCompareStage
                beforeUrl={previewUrl}
                canvasRef={previewCanvasRef}
                beforeLabel="Original"
                afterLabel={`Upscaled ${settings.upscale}×`}
                caption={`Drag divider to compare Original vs ${settings.upscale}×`}
                comparePct={comparePct}
                onComparePctChange={setComparePct}
              />

              {target.capped && (
                <p className="inline-flex items-start gap-1.5 text-xs text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                  <span>Output is capped at {MAX_EXPORT_SIDE}px on the longest side to keep browser memory safe.</span>
                </p>
              )}

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Upscale settings changed. Run again to update the download.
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
                      {stripExtension(sourceFile.name)}_{settings.upscale}x.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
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
                        `${stripExtension(sourceFile.name)}_${settings.upscale}x.${resultSnapshot.ext}`
                      );
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Upscaled output preview" className="max-h-[280px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title={`Upscaling ${settings.upscale}×…`}
            progress={null}
            stage="process"
            detail="Running Lanczos-3 + detail sharpening locally"
          />
        </div>
      )}
    </div>
  );
};

export default ImageUpscalerTool;
