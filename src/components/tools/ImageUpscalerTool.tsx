import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Scaling } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { useImageWorkspace } from '@/lib/useImageWorkspace';
import { ImageCompareStage } from './ImageCompareStage';
import {
  EstimatePanel,
  ImageFileHeader,
  MediaDropzone,
  StaleResultNotice,
  ToolErrorBanner,
  ToolResultHeader,
  WarningBanner,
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
  const [controlsOpen, setControlsOpen] = useState(true);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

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
  const activePresetLabel =
    preset === 'custom' ? 'Custom' : (PRESETS.find((p) => p.id === preset)?.label ?? 'Original Color');
  const outputLabel = outputMime === 'image/png' ? 'PNG' : outputMime === 'image/webp' ? 'WEBP' : 'JPG';

  return (
    <div className="space-y-5">
      {!sourceFile && (
        <MediaDropzone
          kind="image"
          accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
          title="Drop an image to upscale 1.5×, 2×, 3×, or 4× with clean detail"
          formatsLabel="PNG, JPG, WebP, GIF, BMP"
          maxSizeLabel="Recommended max: 50 MB"
          onFileSelected={handleFileSelected}
        />
      )}

      {error && <ToolErrorBanner message={error} onRetry={() => setError('')} />}

      {sourceFile && previewUrl && (
        <div className="border border-border rounded-lg bg-card p-5 space-y-4">
          <ImageFileHeader
            fileName={sourceFile.name}
            metaText={`${formatBytes(sourceFile.size)} · ${dims.w}×${dims.h}${
              target.width > 0 ? ` → ${target.width}×${target.height} (${settings.upscale}×)` : ''
            }`}
            onReset={handleReset}
            onResetSettings={handleResetSettings}
            accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp"
            onFileSelected={handleFileSelected}
          />

          <ImageCompareStage
            beforeUrl={previewUrl}
            canvasRef={previewCanvasRef}
            beforeLabel="Original"
            afterLabel={`Upscaled ${settings.upscale}×`}
            caption={`Drag divider to compare Original vs ${settings.upscale}× (click 2× Inspect for edge detail)`}
            comparePct={comparePct}
            onComparePctChange={setComparePct}
          />

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-muted-foreground">Scale factor</span>
              <span className="font-semibold text-foreground">
                {target.width > 0 ? `${dims.w}×${dims.h} → ${target.width}×${target.height}` : `${settings.upscale}×`}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {SCALE_OPTIONS.map((factor) => (
                <button
                  key={factor}
                  type="button"
                  aria-pressed={settings.upscale === factor}
                  onClick={() => setSettings((prev) => ({ ...prev, upscale: factor }))}
                  className={`min-h-[42px] text-xs font-mono rounded-md border transition-colors ${
                    settings.upscale === factor
                      ? 'bg-primary text-primary-foreground border-foreground/20 font-semibold'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground hover:border-foreground/40'
                  }`}
                >
                  {factor}×
                </button>
              ))}
            </div>
          </div>

          {/* Preset & Sliders Accordion */}
          <div className="rounded-md border border-border bg-background/60 overflow-hidden">
            <button
              type="button"
              aria-expanded={controlsOpen}
              onClick={() => setControlsOpen((o) => !o)}
              className="w-full min-h-[42px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-secondary/40 transition-colors cursor-pointer"
            >
              <span className="flex flex-wrap items-center gap-2 text-xs font-mono min-w-0">
                <span className="text-muted-foreground">Preset</span>
                <span className="px-2 py-0.5 rounded bg-accent text-accent-foreground border border-foreground/15 font-semibold shrink-0">
                  {activePresetLabel}
                </span>
                <span className="text-[11px] text-muted-foreground truncate">
                  Clarity {settings.clarity}% · Sharpen {settings.sharpen}% · Clean {settings.denoise}%
                </span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${
                  controlsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {controlsOpen && (
              <div className="p-3 space-y-3 border-t border-border">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PRESETS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={preset === item.id}
                      onClick={() => handlePreset(item.id)}
                      className={`min-h-[48px] px-3 py-2 text-left rounded-md border transition-colors ${
                        preset === item.id
                          ? 'bg-primary text-primary-foreground border-foreground/20'
                          : 'bg-background text-foreground border-border hover:border-foreground/40'
                      }`}
                    >
                      <div className="text-xs font-mono font-semibold">{item.label}</div>
                      <div
                        className={`text-[11px] ${
                          preset === item.id ? 'text-primary-foreground/80' : 'text-muted-foreground'
                        }`}
                      >
                        {item.hint}
                      </div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { key: 'clarity' as const, label: 'HD Clarity', min: 0, max: 100, unit: '%', val: settings.clarity },
                    { key: 'sharpen' as const, label: 'Detail Sharpen', min: 0, max: 100, unit: '%', val: settings.sharpen },
                    { key: 'smoothness' as const, label: 'Skin Smoothness', min: 0, max: 100, unit: '%', val: settings.smoothness },
                    { key: 'denoise' as const, label: 'Compression Clean', min: 0, max: 100, unit: '%', val: settings.denoise },
                  ].map((item) => (
                    <div key={item.key} className="p-3 rounded-md bg-background border border-border space-y-1.5">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-muted-foreground">{item.label}</span>
                        <span className="font-semibold text-foreground">{item.val}{item.unit}</span>
                      </div>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        value={item.val}
                        aria-label={item.label}
                        onChange={(e) => updateSlider(item.key, parseInt(e.target.value, 10))}
                        className="w-full accent-lime-600 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>

                <EstimatePanel
                  items={[
                    { label: 'Original', value: dims.w > 0 ? `${dims.w}×${dims.h}` : '—' },
                    { label: `Upscaled (${settings.upscale}×)`, value: target.width > 0 ? `${target.width}×${target.height}` : '—' },
                    { label: 'Method', value: 'Lanczos-3 + Unsharp' },
                    { label: 'Format', value: outputLabel },
                  ]}
                />
              </div>
            )}
          </div>

          {target.capped && (
            <WarningBanner
              message={`Output dimensions are capped at ${MAX_EXPORT_SIDE}px on the longest side to keep browser memory safe.`}
            />
          )}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-border">
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1.5">
                <span className="text-xs font-mono text-muted-foreground block">Output format</span>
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
              </div>

              {outputMime !== 'image/png' && (
                <div className="space-y-1 min-w-[140px]">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Quality</span>
                    <span className="font-semibold text-foreground">{Math.round(quality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1}
                    step={0.02}
                    value={quality}
                    aria-label="Export quality"
                    onChange={(e) => setQuality(parseFloat(e.target.value))}
                    className="w-full accent-lime-600 cursor-pointer"
                  />
                </div>
              )}
            </div>

            <Button
              type="button"
              disabled={isProcessing}
              onClick={handleUpscale}
              className="w-full sm:w-auto min-h-[44px] bg-primary text-primary-foreground border border-foreground/20 hover:brightness-95"
            >
              <Scaling className="w-4 h-4 mr-1.5" />
              {isProcessing ? 'Upscaling...' : `Upscale ${settings.upscale}× & Export`}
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
            <img src={resultUrl} alt="Upscaled output preview" className="max-h-[320px] w-auto rounded border border-border" />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() =>
                downloadBlob(
                  resultBlob,
                  `${stripExtension(sourceFile.name)}_${settings.upscale}x.${resultSnapshot.ext}`
                )
              }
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

export default ImageUpscalerTool;
