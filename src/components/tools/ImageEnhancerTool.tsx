import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FilePlus2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SliderField } from '@/components/ui/slider';
import { SegmentedControl } from '@/components/ui/segmented';
import { CollapsiblePanel, CustomizeToggle } from '@/components/ui/collapsible';
import { AppDrawer } from '@/components/ui/drawer';
import { FileDropzone } from '@/components/ui/dropzone';
import { ProcessingStageOverlay } from '@/components/ui/processing-overlay';
import { ActionTooltip, HelpTooltip } from '@/components/ui/tooltip';
import { toast } from '@/components/ui/toast';
import {
  MAX_PREVIEW_SIDE,
  renderEnhancedImage,
  type EnhanceSettings,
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

type EnhancePreset = 'original' | 'auto' | 'portrait' | 'sharp' | 'vivid' | 'lowlight' | 'custom';

const DEFAULT_SETTINGS: EnhanceSettings = {
  smoothness: 0,
  smoothSkinOnly: true,
  clarity: 14,
  sharpen: 28,
  autoContrast: 0,
  exposure: 0,
  vibrance: 0,
  denoise: 0,
  upscale: 1,
};

const PRESETS: {
  id: Exclude<EnhancePreset, 'custom'>;
  label: string;
  hint: string;
  values: Omit<EnhanceSettings, 'upscale' | 'smoothSkinOnly'>;
}[] = [
  {
    id: 'original',
    label: 'Original Color',
    hint: 'Natural crispness, true hues',
    values: { smoothness: 0, clarity: 14, sharpen: 28, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'portrait',
    label: 'Portrait Smooth',
    hint: 'Smooth skin, sharp eyes',
    values: { smoothness: 55, clarity: 8, sharpen: 22, autoContrast: 8, exposure: 2, vibrance: 5, denoise: 12 },
  },
  {
    id: 'auto',
    label: 'Auto Enhance',
    hint: 'Balanced tone & clarity',
    values: { smoothness: 0, clarity: 16, sharpen: 26, autoContrast: 22, exposure: 3, vibrance: 10, denoise: 0 },
  },
  {
    id: 'sharp',
    label: 'Crisp & Sharp',
    hint: 'Stronger edge detail',
    values: { smoothness: 0, clarity: 24, sharpen: 48, autoContrast: 0, exposure: 0, vibrance: 0, denoise: 0 },
  },
  {
    id: 'vivid',
    label: 'Bright & Vivid',
    hint: 'Lift light & color',
    values: { smoothness: 0, clarity: 14, sharpen: 24, autoContrast: 28, exposure: 9, vibrance: 30, denoise: 0 },
  },
  {
    id: 'lowlight',
    label: 'Low-Light Clean',
    hint: 'Reduce grain & lift',
    values: { smoothness: 18, clarity: 10, sharpen: 20, autoContrast: 35, exposure: 12, vibrance: 8, denoise: 55 },
  },
];

const ImageEnhancerTool = () => {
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

  const [preset, setPreset] = useState<EnhancePreset>('original');
  const [settings, setSettings] = useState<EnhanceSettings>(DEFAULT_SETTINGS);
  const [outputMime, setOutputMime] = useState<ImageOutputMime>('image/png');
  const [quality, setQuality] = useState(0.92);
  const [comparePct, setComparePct] = useState(50);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const isMobile = useIsMobile();

  const settingsKey = sourceFile
    ? `${sourceFile.name}:${sourceFile.size}:${settings.smoothness}:${settings.smoothSkinOnly}:${settings.clarity}:${settings.sharpen}:${settings.autoContrast}:${settings.exposure}:${settings.vibrance}:${settings.denoise}:${outputMime}:${outputMime === 'image/png' ? 'lossless' : quality.toFixed(2)}`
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
        const scale = Math.min(1, MAX_PREVIEW_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        const pw = Math.max(1, Math.round(img.naturalWidth * scale));
        const ph = Math.max(1, Math.round(img.naturalHeight * scale));
        const enhanced = renderEnhancedImage(img, settings, pw, ph, outputMime === 'image/jpeg');
        canvas.width = pw;
        canvas.height = ph;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(enhanced, 0, 0);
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

  const handlePreset = (next: Exclude<EnhancePreset, 'custom'>) => {
    const found = PRESETS.find((p) => p.id === next);
    if (!found) return;
    setPreset(next);
    setSettings((prev) => ({ ...prev, ...found.values, upscale: 1 }));
  };

  const updateSlider = <K extends keyof Omit<EnhanceSettings, 'upscale' | 'smoothSkinOnly'>>(
    key: K,
    value: number
  ) => {
    setPreset('custom');
    setSettings((prev) => ({ ...prev, [key]: value, upscale: 1 }));
  };

  const handleResetSettings = () => {
    setPreset('original');
    setSettings(DEFAULT_SETTINGS);
    setQuality(0.92);
    setComparePct(50);
  };

  const handleReset = () => reset(handleResetSettings);

  const handleEnhance = () =>
    exportImage(
      outputMime,
      quality,
      (img) => renderEnhancedImage(img, settings, img.naturalWidth, img.naturalHeight, outputMime === 'image/jpeg'),
      'Enhancement failed.',
      settingsKey
    );

  const outputLabel = outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG';
  const hasFreshResult = Boolean(resultBlob && resultUrl && resultSnapshot && !isResultStale);
  const modifiedCount =
    (preset !== 'original' ? 1 : 0) +
    (!settings.smoothSkinOnly ? 1 : 0) +
    (outputMime !== 'image/png' ? 1 : 0);

  const presetButtons = (
    <div className="flex flex-wrap gap-1.5">
      {PRESETS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={preset === item.id}
          onClick={() => handlePreset(item.id)}
          className={`min-h-[38px] px-3 text-xs font-medium rounded-md border transition-colors ${
            preset === item.id
              ? 'border-primary bg-primary-soft text-primary-ink'
              : 'border-border-control bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  const customizeFields = (
    <div className="space-y-4">
      {isMobile && (
        <div className="space-y-1.5 pb-3 border-b border-border-subtle">
          <span className="text-xs font-semibold text-foreground block">Presets</span>
          {presetButtons}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <span>Smoothing area</span>
          <HelpTooltip
            label="Skin vs Full smoothing"
            text="Skin mode softens spots on skin tones while keeping hair, eyes, and clothes sharp. Switch to Full to smooth the entire photo."
          />
        </div>
        <SegmentedControl
          value={settings.smoothSkinOnly ? 'skin' : 'full'}
          onValueChange={(v) => setSettings((prev) => ({ ...prev, smoothSkinOnly: v === 'skin' }))}
          ariaLabel="Smoothing area"
          size="sm"
          options={[
            { value: 'skin', label: 'Skin only' },
            { value: 'full', label: 'Full image' },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <SliderField
          label="Skin smoothness"
          value={settings.smoothness}
          unit="%"
          min={0}
          max={100}
          onValueChange={(v) => updateSlider('smoothness', v)}
        />
        {[
          { key: 'clarity' as const, label: 'Clarity', min: 0, max: 100, val: settings.clarity },
          { key: 'sharpen' as const, label: 'Sharpen', min: 0, max: 100, val: settings.sharpen },
          { key: 'autoContrast' as const, label: 'Auto contrast', min: 0, max: 100, val: settings.autoContrast },
          { key: 'exposure' as const, label: 'Exposure', min: -30, max: 30, val: settings.exposure },
          { key: 'vibrance' as const, label: 'Vibrance', min: -40, max: 60, val: settings.vibrance },
          { key: 'denoise' as const, label: 'Noise reduction', min: 0, max: 100, val: settings.denoise },
        ].map((item) => (
          <SliderField
            key={item.key}
            label={item.label}
            value={item.val}
            formatValue={(v) => `${v > 0 && (item.key === 'exposure' || item.key === 'vibrance') ? '+' : ''}${v}%`}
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
            title="Drop a photo to enhance clarity & tone"
            formatsHint="PNG, JPG, WebP, GIF, BMP"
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
                  {formatBytes(sourceFile.size)} · {dims.w}×{dims.h} · {outputLabel}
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
                  controlsId="img-enhance-customize"
                  modifiedCount={modifiedCount}
                  className="ml-auto sm:ml-0"
                />

                {hasFreshResult && resultBlob && resultSnapshot ? (
                  <Button
                    type="button"
                    onClick={() => {
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_enhanced.${resultSnapshot.ext}`);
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
                    onClick={handleEnhance}
                    className="w-full sm:w-auto sm:min-w-[144px]"
                  >
                    {!isProcessing && <Sparkles className="size-4" />}
                    Enhance photo
                  </Button>
                )}
              </div>
            </div>

            {!isMobile && (
              <CollapsiblePanel open={customizeOpen} id="img-enhance-customize">
                <div className="bg-surface-subtle/40 px-5 py-4 border-b border-border-subtle">
                  {customizeFields}
                </div>
              </CollapsiblePanel>
            )}
            {isMobile && (
              <AppDrawer
                open={customizeOpen}
                onOpenChange={setCustomizeOpen}
                title="Customize enhancement"
                description="Fine-tune skin smoothing, tone sliders, and format."
              >
                {customizeFields}
              </AppDrawer>
            )}

            <div className="p-4 sm:p-5 space-y-4">
              {!isMobile && presetButtons}

              <ImageCompareStage
                beforeUrl={previewUrl}
                canvasRef={previewCanvasRef}
                beforeLabel="Original"
                afterLabel="Enhanced"
                caption="Drag divider to compare Original vs Enhanced"
                comparePct={comparePct}
                onComparePctChange={setComparePct}
              />

              {isResultStale && (
                <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-warning-ink">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  Enhancement settings changed. Enhance again to update the download.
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
                      {stripExtension(sourceFile.name)}_enhanced.{resultSnapshot.ext} · {formatBytes(resultSnapshot.size)} · {resultSnapshot.width}×{resultSnapshot.height}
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
                      downloadBlob(resultBlob, `${stripExtension(sourceFile.name)}_enhanced.${resultSnapshot.ext}`);
                      toast.success('Download started');
                    }}
                    className="shrink-0"
                  >
                    <Download className="size-4" />
                  </Button>
                </ActionTooltip>
              </div>
              <div className="flex justify-center bg-surface-sunken rounded-lg p-3">
                <img src={resultUrl} alt="Enhanced output preview" className="max-h-[280px] w-auto rounded border border-border-subtle object-contain" />
              </div>
            </div>
          )}

          <ProcessingStageOverlay
            open={isProcessing}
            title="Enhancing photo…"
            progress={null}
            stage="process"
            detail="Balancing tone, clarity, and edge sharpness locally"
          />
        </div>
      )}
    </div>
  );
};

export default ImageEnhancerTool;
